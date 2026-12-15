import { computed, DestroyRef, inject, Injectable, signal } from '@angular/core';
import { Category, NOMINEES, TEST_WINNERS } from './ballot-data';
import {
  Ballot,
  BallotDraft,
  DEFAULT_CONFIG,
  EventConfig,
  parseBallot,
  parseConfig,
  parsePhoto,
  parseRedemption,
  record,
  Redemption,
  score,
  StoredBallot,
} from './ballot';
import { PhotoReader } from './photo-reader';
import { LOCAL_STATE_KEY, LocalBallotStorage } from './local-ballot-storage';

interface Ceremony {
  id: string;
  name: string;
}

@Injectable({ providedIn: 'root' })
export class BallotStore {
  readonly config = signal<EventConfig>({ ...DEFAULT_CONFIG, winners: {} });
  readonly events = signal<Ceremony[]>([]);
  readonly eventId = signal('');
  readonly mine = signal<Ballot | null>(null);
  readonly ballots = signal<StoredBallot[]>([]);
  readonly redeemed = signal<Record<string, Redemption>>({});
  readonly staff = signal(false);
  readonly ready = signal(false);
  readonly busy = signal(false);
  readonly message = signal('Loading...');
  readonly error = signal('');
  readonly suggestions = signal<Partial<Record<Category, string>>>({});
  readonly mineRedemption = signal<Redemption>({});
  readonly rows = computed(() =>
    this.ballots().map((ballot) => ({
      ballot,
      score: score(ballot, this.config().winners),
      redemption: this.redeemed()[ballot.id] ?? {},
    })),
  );
  readonly mineScore = computed(() => {
    const mine = this.mine();
    return mine ? score(mine, this.config().winners) : null;
  });
  readonly totals = computed(() =>
    this.rows().reduce(
      (sum, row) => ({
        donate: sum.donate + row.score.donate,
        tickets: sum.tickets + row.score.tickets,
      }),
      { donate: 0, tickets: 0 },
    ),
  );
  private readonly destroyRef = inject(DestroyRef);
  private readonly photoReader = inject(PhotoReader);
  private readonly storage = inject(LocalBallotStorage);
  private initialization?: Promise<void>;
  private pendingRefresh?: Promise<void>;

  initialize(): Promise<void> {
    return (this.initialization ??= this.connect());
  }
  private async connect(): Promise<void> {
    try {
      const url = new URL(window.location.href);
      let testLoginError: unknown;
      if (url.searchParams.get('ufc') === 'mrb') {
        url.searchParams.delete('ufc');
        window.history.replaceState(window.history.state, '', url);
        try {
          await this.request('staff/test-login', 'POST', { ufc: 'mrb' });
        } catch (error) {
          testLoginError = error;
        }
      }
      await this.refresh();
      this.ready.set(true);
      this.message.set('');
      if (testLoginError)
        this.report('Could not sign in with the temporary test link', testLoginError);
      const refreshFromStorage = (event: StorageEvent) => {
        if (
          event.storageArea === localStorage &&
          (event.key === LOCAL_STATE_KEY || event.key === null)
        )
          void this.refresh().catch((error) => this.report('Could not refresh data', error));
      };
      window.addEventListener('storage', refreshFromStorage);
      const timer = setInterval(() => {
        if (!this.busy() && !this.pendingRefresh)
          void this.refresh().catch((error) => this.report('Could not refresh data', error));
      }, 5000);
      this.destroyRef.onDestroy(() => {
        window.removeEventListener('storage', refreshFromStorage);
        clearInterval(timer);
      });
    } catch (error) {
      this.report('Could not initialize the application', error);
    }
  }
  private async request(
    url: string,
    method = 'GET',
    data?: unknown,
    eventId = this.eventId(),
  ): Promise<unknown> {
    return this.storage.request(url, method, data, eventId);
  }
  async refresh(): Promise<void> {
    if (this.pendingRefresh) await this.pendingRefresh;
    const pending = this.loadSnapshot();
    this.pendingRefresh = pending;
    try {
      await pending;
    } finally {
      if (this.pendingRefresh === pending) this.pendingRefresh = undefined;
    }
  }
  private async loadSnapshot(
    requestedId = this.eventId() || localStorage.getItem('ceremonyId') || '',
    requireRequested = false,
  ): Promise<void> {
    const data = record(await this.request('session', 'GET', undefined, requestedId));
    if (
      typeof data['staff'] !== 'boolean' ||
      typeof data['eventId'] !== 'string' ||
      !Array.isArray(data['events'])
    )
      throw new Error('Invalid session response.');
    const events = data['events'].map((value: unknown): Ceremony => {
      const event = record(value);
      if (typeof event['id'] !== 'string' || typeof event['name'] !== 'string')
        throw new Error('Invalid ceremony response.');
      return { id: event['id'], name: event['name'] };
    });
    if (!events.some((event) => event.id === data['eventId']))
      throw new Error('Selected ceremony is missing from the response.');
    if (requireRequested && data['eventId'] !== requestedId)
      throw new Error('That ceremony was removed. Please refresh and choose another.');
    const config = parseConfig(data['config']);
    const mine = data['mine'] === null ? null : parseBallot(data['mine']);
    const mineRedemption = parseRedemption(data['mineRedemption']);
    let ballots: StoredBallot[] = [],
      redeemed: Record<string, Redemption> = {};
    if (data['staff']) {
      if (!Array.isArray(data['ballots'])) throw new Error('Invalid ballots response.');
      ballots = data['ballots'].map((value: unknown) => {
        const item = record(value);
        if (typeof item['id'] !== 'string' || !/^[a-f0-9]{64}$/.test(item['id']))
          throw new Error('Invalid ballot ID.');
        return { ...parseBallot(item), id: item['id'] };
      });
      redeemed = Object.fromEntries(
        Object.entries(record(data['redeemed'])).map(([id, value]) => [id, parseRedemption(value)]),
      );
    }
    localStorage.setItem('ceremonyId', data['eventId']);
    this.eventId.set(data['eventId']);
    this.events.set(events);
    this.config.set(config);
    this.mine.set(mine);
    this.mineRedemption.set(mineRedemption);
    this.staff.set(data['staff']);
    this.ballots.set(ballots);
    this.redeemed.set(redeemed);
  }
  private report(context: string, error: unknown): void {
    this.message.set('');
    this.error.set(`${context}: ${error instanceof Error ? error.message : String(error)}`);
  }
  private async perform<T>(context: string, action: () => Promise<T>): Promise<T | undefined> {
    if (this.busy()) {
      this.error.set('Another operation is in progress. Please wait and try again.');
      return undefined;
    }
    this.busy.set(true);
    this.error.set('');
    try {
      if (this.pendingRefresh) await this.pendingRefresh;
      return await action();
    } catch (error) {
      this.report(context, error);
      return undefined;
    } finally {
      this.busy.set(false);
    }
  }
  private requireStaff(): void {
    if (!this.staff()) throw new Error('Staff demo mode is required.');
  }
  async enableStaffDemo(): Promise<void> {
    await this.perform('Could not enable staff demo mode', async () => {
      await this.request('staff/test-login', 'POST', { ufc: 'mrb' });
      await this.refresh();
      this.message.set('Staff demo mode enabled on this tab.');
    });
  }
  async logout(): Promise<void> {
    await this.perform('Could not sign out', async () => {
      await this.request('staff/logout', 'POST');
      await this.refresh();
      this.message.set('Staff signed out.');
    });
  }
  async submit(draft: BallotDraft, eventId = this.eventId()): Promise<boolean> {
    return (
      (await this.perform('Could not save ballot', async () => {
        if (eventId !== this.eventId())
          throw new Error('The ceremony changed. Reopen your ballot before submitting.');
        if (this.config().locked) throw new Error('Ballots are locked.');
        const name = draft.name.trim(),
          email = draft.email.trim();
        if (!name || !/^\S+@\S+\.\S+$/.test(email))
          throw new Error('Add your name and a valid email.');
        const picks = draft.picks
          .filter((p) => p.pick)
          .map((p) => {
            const nominees: readonly string[] = NOMINEES[p.cat];
            if (
              !nominees.includes(p.pick) ||
              p.bet === null ||
              !Number.isSafeInteger(p.bet) ||
              p.bet <= 0 ||
              p.bet > 100000
            )
              throw new Error(
                `${p.cat}: choose a nominee and a whole-dollar bet between $1 and $100,000.`,
              );
            return { cat: p.cat, pick: p.pick, bet: p.bet };
          });
        if (!picks.length || draft.picks.some((p) => !p.pick && (p.bet !== null || p.note)))
          throw new Error('Check every pick and bet; enter at least one pick.');
        const ballot = parseBallot(await this.request('ballot', 'PUT', { name, email, picks }));
        this.mine.set(ballot);
        if (this.staff()) await this.refresh();
        this.message.set('Ballot saved.');
        return true;
      })) ?? false
    );
  }
  async updateConfig(patch: Partial<EventConfig>): Promise<void> {
    await this.perform('Could not save results', async () => {
      this.requireStaff();
      this.config.set(parseConfig(await this.request('config', 'PUT', patch)));
      await this.refresh();
      this.message.set('Event settings saved.');
    });
  }
  async updateWinner(cat: Category, winner: string): Promise<void> {
    await this.perform('Could not save winner', async () => {
      this.requireStaff();
      this.config.set(
        parseConfig(await this.request('winner', 'PUT', { category: cat, winner: winner.trim() })),
      );
      this.message.set('Winner saved.');
    });
  }
  async selectEvent(id: string): Promise<boolean> {
    return (
      (await this.perform('Could not switch ceremony', async () => {
        if (!this.events().some((event) => event.id === id)) throw new Error('Ceremony not found.');
        await this.loadSnapshot(id, true);
        this.suggestions.set({});
        return true;
      })) ?? false
    );
  }
  async createEvent(name: string): Promise<void> {
    await this.perform('Could not create ceremony', async () => {
      this.requireStaff();
      await this.request('events', 'POST', { name });
      await this.refresh();
      this.message.set('Ceremony created.');
    });
  }
  async removeEvent(): Promise<void> {
    await this.perform('Could not remove ceremony', async () => {
      this.requireStaff();
      await this.request(`events/${this.eventId()}`, 'DELETE');
      await this.refresh();
      this.suggestions.set({});
      this.message.set('Ceremony removed.');
    });
  }
  async fillTestWinners(): Promise<void> {
    await this.updateConfig({ winners: { ...TEST_WINNERS } });
  }
  async markTickets(id: string): Promise<void> {
    await this.redemption(id, 'tickets');
  }
  async toggleDonation(id: string): Promise<void> {
    await this.redemption(id, 'donation');
  }
  private async redemption(id: string, action: 'tickets' | 'donation'): Promise<void> {
    await this.perform('Could not update pickup', async () => {
      this.requireStaff();
      if (!/^[a-f0-9]{64}$/.test(id)) throw new Error('Invalid ballot ID.');
      const value = parseRedemption(await this.request(`redemptions/${id}/${action}`, 'POST'));
      this.redeemed.update((all) => ({ ...all, [id]: value }));
      this.message.set(
        action === 'tickets'
          ? value.at
            ? 'Tickets marked as given.'
            : 'Ticket hand-out undone.'
          : value.paid
            ? 'Donation marked as received. Thank you!'
            : 'Donation receipt undone.',
      );
    });
  }
  async readPhoto(file: File): Promise<BallotDraft | undefined> {
    return this.perform('Could not read photo', async () => {
      if (this.config().locked) throw new Error('Ballots are locked.');
      if (!file.type.startsWith('image/')) throw new Error('Choose an image file.');
      const result = await this.photoReader.read(file);
      const draft = parsePhoto(result.data);
      draft.name ||= this.mine()?.name ?? '';
      draft.email ||= this.mine()?.email ?? '';
      this.message.set(
        result.simulated
          ? 'These are simulated test details, not read from your photo. Enter and confirm your actual information and picks.'
          : result.implemented
            ? 'Check every line against your paper ballot before submitting.'
            : 'Photo recognition is not implemented yet. No votes were extracted; enter and confirm your picks below.',
      );
      return draft;
    });
  }
  async suggest(): Promise<void> {
    await this.perform('Winner lookup unavailable', async () => {
      this.requireStaff();
      throw new Error('Live winner lookup is not configured. Enter winners manually.');
    });
  }
}
