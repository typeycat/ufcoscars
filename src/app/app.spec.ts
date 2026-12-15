import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import { App } from './app';
import { BallotEditor } from './ballot-editor';
import { BallotStore } from './json-ballot-store';
import { makeDraft, parsePhoto } from './ballot';
import { PhotoReader } from './photo-reader';
import { LocalBallotStorage } from './local-ballot-storage';

const id = 'a'.repeat(64);
let staff: boolean;
let testLoginFails: boolean;
let secondRemoved: boolean;
let mine: Record<string, unknown> | null;
let redemption: Record<string, unknown>;
let config: { winners: Record<string, string>; locked: boolean; show: string };

describe('Angular ballot UI', () => {
  beforeEach(() => {
    staff = false;
    testLoginFails = false;
    secondRemoved = false;
    window.history.replaceState(null, '', '/');
    localStorage.removeItem('ceremonyId');
    mine = null;
    redemption = {};
    config = { winners: {}, locked: false, show: 'Test' };
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, options?: RequestInit) => {
        const body = typeof options?.body === 'string' ? JSON.parse(options.body) : undefined;
        if (url === '/api/staff/test-login') {
          if (testLoginFails)
            return new Response(JSON.stringify({ error: 'Unavailable.' }), { status: 503 });
          staff = body?.ufc === 'mrb';
        } else if (url === '/api/staff/logout') staff = false;
        else if (url === '/api/ballot') mine = { ...body, code: '123456', at: '2026-01-01' };
        else if (url === '/api/config') config = { ...config, ...body };
        else if (url === '/api/winner')
          config = { ...config, winners: { ...config.winners, [body.category]: body.winner } };
        else if (url.endsWith('/tickets'))
          redemption = redemption['at']
            ? { ...redemption, at: undefined, tickets: undefined }
            : { ...redemption, at: '2026-01-01', tickets: 4 };
        else if (url.endsWith('/donation'))
          redemption = redemption['paid']
            ? { ...redemption, paid: false, paidAmount: 0 }
            : { ...redemption, paid: true, paidAmount: 10 };
        const data =
          url === '/api/session'
            ? {
                eventId:
                  !secondRemoved &&
                  (options?.headers as Record<string, string>)?.['X-Event-Id'] === 'second'
                    ? 'second'
                    : 'default',
                events: [
                  { id: 'default', name: config.show },
                  { id: 'second', name: 'Second' },
                ],
                config,
                mine,
                mineRedemption: redemption,
                staff,
                ...(staff
                  ? { ballots: mine ? [{ ...mine, id }] : [], redeemed: { [id]: redemption } }
                  : {}),
              }
            : url === '/api/ballot'
              ? mine
              : url === '/api/config' || url === '/api/winner'
                ? config
                : url.includes('/redemptions/')
                  ? redemption
                  : { ok: true };
        return new Response(JSON.stringify(data), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }),
    );
    TestBed.configureTestingModule({
      providers: [
        {
          provide: LocalBallotStorage,
          useValue: {
            async request(url: string, method: string, data: unknown, eventId: string) {
              const response = await fetch(`/api/${url}`, {
                method,
                headers: { 'X-Event-Id': eventId },
                body: data === undefined ? undefined : JSON.stringify(data),
              });
              const result = await response.json();
              if (!response.ok) throw new Error(result.error);
              return result;
            },
          },
        },
      ],
    });
  });
  afterEach(() => {
    TestBed.resetTestingModule();
    window.history.replaceState(null, '', '/');
    vi.unstubAllGlobals();
  });

  it('signs in from the test link and removes it so sign-out remains effective', async () => {
    window.history.replaceState(null, '', '/?ufc=mrb&keep=yes');
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const app = fixture.componentInstance;
    expect(app.store.staff()).toBe(true);
    expect(window.location.search).toBe('?keep=yes');
    expect((fixture.nativeElement as HTMLElement).textContent).toContain('Exit staff demo mode');
    await app.signOut();
    expect(app.store.staff()).toBe(false);
  });

  it('shows an error and loads the public page when the test login fails', async () => {
    testLoginFails = true;
    window.history.replaceState(null, '', '/?ufc=mrb');
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    expect(fixture.componentInstance.store.ready()).toBe(true);
    expect(fixture.componentInstance.store.staff()).toBe(false);
    expect(fixture.componentInstance.store.error()).toContain(
      'Could not sign in with the temporary test link',
    );
  });

  it('does not use the test login for a different URL value', async () => {
    window.history.replaceState(null, '', '/?ufc=other');
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    expect(fixture.componentInstance.store.staff()).toBe(false);
    expect(fetch).not.toHaveBeenCalledWith('/api/staff/test-login', expect.anything());
  });

  it('leads with camera, upload and manual entry and renders category-specific dropdowns', async () => {
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const root: HTMLElement = fixture.nativeElement;
    const options = root.querySelectorAll('.d-grid button');
    expect(Array.from(options, (button) => button.textContent)).toEqual([
      expect.stringContaining('Take a photo'),
      expect.stringContaining('Upload a file'),
      expect.stringContaining('Enter by hand'),
    ]);
    expect(root.querySelector('input[capture]')?.getAttribute('capture')).toBe('environment');
    fixture.componentInstance.startManual();
    await fixture.whenStable();
    expect(root.querySelectorAll('[id^="pick-"]')).toHaveLength(24);
    expect(root.querySelectorAll('#pick-0 option')).toHaveLength(11);
    expect(root.querySelector('#pick-2')?.textContent).toContain('Michael B. Jordan, Sinners');
    expect(root.querySelector('#pick-2')?.textContent).not.toContain('Jessie Buckley');
  });

  it('selects and clears winners using the category nominees', async () => {
    window.history.replaceState(null, '', '/?ufc=mrb');
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    fixture.componentInstance.tab.set('results');
    await fixture.whenStable();
    const root: HTMLElement = fixture.nativeElement;
    const actor = root.querySelector<HTMLSelectElement>('#winner-2')!;
    expect(actor.value).toBe('');
    expect(Array.from(actor.options, (option) => option.value)).toContain('Ethan Hawke, Blue Moon');
    expect(Array.from(actor.options, (option) => option.value)).not.toContain('Hamnet');
    actor.value = 'Ethan Hawke, Blue Moon';
    actor.dispatchEvent(new Event('change'));
    await fixture.whenStable();
    expect(fixture.componentInstance.store.config().winners.Actor).toBe('Ethan Hawke, Blue Moon');
    expect(actor.value).toBe('Ethan Hawke, Blue Moon');
    const tie = root.querySelector<HTMLSelectElement>('#tie-2')!;
    expect(Array.from(tie.options, (option) => option.value)).not.toContain(
      'Ethan Hawke, Blue Moon',
    );
    tie.value = 'Michael B. Jordan, Sinners';
    tie.dispatchEvent(new Event('change'));
    await fixture.whenStable();
    expect(fixture.componentInstance.store.config().winners.Actor).toBe(
      'Ethan Hawke, Blue Moon / Michael B. Jordan, Sinners',
    );
    expect(actor.value).toBe('Ethan Hawke, Blue Moon / Michael B. Jordan, Sinners');
    actor.value = '';
    actor.dispatchEvent(new Event('change'));
    await fixture.whenStable();
    expect(fixture.componentInstance.store.config().winners.Actor).toBe('');
    expect(actor.value).toBe('');
  });

  it('displays saved legacy and tied winners without changing them', async () => {
    config.winners = {
      Actor: 'Michael B. Jordan',
      'Live Action Short': 'The Singers / Two People Exchanging Saliva',
    };
    window.history.replaceState(null, '', '/?ufc=mrb');
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    fixture.componentInstance.tab.set('results');
    await fixture.whenStable();
    const root: HTMLElement = fixture.nativeElement;
    const actor = root.querySelector<HTMLSelectElement>('#winner-2')!;
    const tied = root.querySelector<HTMLSelectElement>('#winner-12')!;
    expect(actor.value).toBe('Michael B. Jordan');
    expect(tied.value).toBe('The Singers / Two People Exchanging Saliva');
    expect(tied.selectedOptions[0].textContent).toContain('Previously saved:');
    expect(fixture.componentInstance.store.config().winners['Live Action Short']).toBe(tied.value);
  });

  it('clears rows and all draft picks without changing identity and respects locks', async () => {
    const fixture = TestBed.createComponent(BallotEditor);
    fixture.componentRef.setInput('draft', makeDraft());
    await fixture.whenStable();
    const editor = fixture.componentInstance;
    editor.form.patchValue({ name: 'Cat', email: 'cat@example.org' });
    const row = editor.form.controls.picks.at(0);
    row.patchValue({ pick: 'Sinners', bet: 20, note: 'Review' });
    row.controls.pick.setValue('');
    editor.pickChanged(0);
    expect(row.getRawValue()).toMatchObject({ pick: '', bet: null, note: '' });
    row.patchValue({ pick: 'Sinners', bet: 20, note: 'Review' });
    fixture.componentRef.setInput('locked', true);
    await fixture.whenStable();
    editor.clearPicks();
    expect(row.controls.pick.value).toBe('Sinners');
    fixture.componentRef.setInput('locked', false);
    await fixture.whenStable();
    editor.clearPicks();
    expect(row.getRawValue()).toMatchObject({ pick: '', bet: null, note: '' });
    expect(editor.form.controls.name.value).toBe('Cat');
    expect(editor.form.controls.email.value).toBe('cat@example.org');
    expect(editor.form.controls.picks.hasError('noPicks')).toBe(true);
  });

  it('confirms before discarding a draft when switching ceremonies', async () => {
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const app = fixture.componentInstance;
    app.startManual();
    await fixture.whenStable();
    const select = (fixture.nativeElement as HTMLElement).querySelector<HTMLSelectElement>(
      '#ceremony-select',
    )!;
    const confirm = vi
      .spyOn(window, 'confirm')
      .mockReturnValueOnce(false)
      .mockReturnValueOnce(true);
    select.value = 'second';
    await app.changeEvent(select);
    expect(app.store.eventId()).toBe('default');
    expect(app.draft()).not.toBeNull();
    select.value = 'second';
    await app.changeEvent(select);
    expect(app.store.eventId()).toBe('second');
    expect(app.draft()).toBeNull();
    confirm.mockRestore();
  });

  it('keeps the draft if a ceremony disappears while switching', async () => {
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const app = fixture.componentInstance;
    app.startManual();
    await fixture.whenStable();
    const select = (fixture.nativeElement as HTMLElement).querySelector<HTMLSelectElement>(
      '#ceremony-select',
    )!;
    vi.spyOn(window, 'confirm').mockReturnValueOnce(true);
    secondRemoved = true;
    select.value = 'second';
    await app.changeEvent(select);
    expect(app.store.eventId()).toBe('default');
    expect(app.draft()).not.toBeNull();
    expect(app.store.error()).toContain('ceremony was removed');
    vi.restoreAllMocks();
  });

  it('rejects missing nominees and non-positive or fractional bets', async () => {
    const fixture = TestBed.createComponent(BallotEditor);
    fixture.componentRef.setInput('draft', makeDraft());
    await fixture.whenStable();
    const editor = fixture.componentInstance;
    editor.form.patchValue({ name: 'Test Cat', email: 'cat@example.org' });
    const row = editor.form.controls.picks.at(0);
    row.patchValue({ pick: 'Sinners', bet: 2.5 });
    expect(editor.form.invalid).toBe(true);
    row.patchValue({ bet: 0 });
    expect(editor.form.invalid).toBe(true);
    row.patchValue({ bet: 5 });
    expect(editor.form.valid).toBe(true);
    row.patchValue({ pick: '' });
    expect(editor.form.invalid).toBe(true);
  });

  it('keeps code search and donation receipt visible across live state changes and tabs', async () => {
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const app = fixture.componentInstance,
      store = TestBed.inject(BallotStore);
    const draft = makeDraft();
    draft.name = 'Test Cat';
    draft.email = 'cat@example.org';
    draft.picks[2] = { cat: 'Actor', pick: 'Michael B. Jordan, Sinners', bet: 20, note: '' };
    draft.picks[16] = { cat: 'Sound', pick: 'Frankenstein', bet: 10, note: '' };
    app.startManual();
    await app.submit(draft);
    await fixture.whenStable();
    expect((fixture.nativeElement as HTMLElement).textContent).toContain(store.mine()!.code);
    expect((fixture.nativeElement as HTMLElement).textContent).not.toContain('Ticket pickup');
    staff = true;
    await store.refresh();
    await fixture.whenStable();
    expect((fixture.nativeElement as HTMLElement).textContent).toContain('Ticket pickup');
    await store.fillTestWinners();
    app.tab.set('pickup');
    app.query.set(store.mine()!.code.toLowerCase());
    await fixture.whenStable();
    const root: HTMLElement = fixture.nativeElement;
    expect(root.textContent).toContain('$10 not yet received');
    await store.toggleDonation(id);
    await store.markTickets(id);
    app.tab.set('all');
    await fixture.whenStable();
    app.tab.set('pickup');
    await fixture.whenStable();
    expect(app.hits()).toHaveLength(1);
    expect(root.textContent).toContain('Received ($10)');
    expect(root.textContent).toContain('Given (4)');
    expect(root.querySelector<HTMLInputElement>('#pickup-search')?.value).toBe(
      store.mine()!.code.toLowerCase(),
    );
    await store.toggleDonation(id);
    await fixture.whenStable();
    expect(root.textContent).toContain('$10 not yet received');
    expect(root.textContent).toContain('Given (4)');
  });

  it('opens the manual review form without inventing photo picks', async () => {
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    vi.spyOn(TestBed.inject(PhotoReader), 'read').mockResolvedValue({
      implemented: false,
      data: {
        ballotNumber: null,
        voterName: null,
        voterEmail: null,
        pageWarnings: [],
        categories: [],
      },
    });
    const input = document.createElement('input');
    Object.defineProperty(input, 'files', {
      value: [new File(['image'], 'ballot.jpg', { type: 'image/jpeg' })],
    });
    const event = new Event('change');
    Object.defineProperty(event, 'target', { value: input });
    await fixture.componentInstance.readPhoto(event);
    await fixture.whenStable();
    const root: HTMLElement = fixture.nativeElement;
    expect(root.textContent).toContain('No votes were extracted');
    expect(root.querySelectorAll('[id^="pick-"]')).toHaveLength(24);
    expect(root.querySelector<HTMLSelectElement>('#pick-0')?.value).toBe('');
  });

  it('handles camera and upload identically and retains saved identity when a read omits it', async () => {
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const app = fixture.componentInstance;
    app.store.mine.set({
      name: 'Saved Cat',
      email: 'saved@example.org',
      code: '123456',
      at: '',
      picks: [],
    });
    const reader = vi.spyOn(TestBed.inject(PhotoReader), 'read');
    for (const identity of [
      { voterName: 'Read Cat', voterEmail: 'read@example.org' },
      { voterName: null, voterEmail: null },
    ]) {
      reader.mockResolvedValue({
        implemented: true,
        data: { ballotNumber: null, ...identity, pageWarnings: [], categories: [] },
      });
      for (const selector of ['input[capture]', 'input[type="file"]:not([capture])']) {
        const input = (fixture.nativeElement as HTMLElement).querySelector<HTMLInputElement>(
          selector,
        )!;
        Object.defineProperty(input, 'files', {
          configurable: true,
          value: [new File(['image'], 'ballot.jpg', { type: 'image/jpeg' })],
        });
        input.dispatchEvent(new Event('change'));
        await fixture.whenStable();
        expect(app.draft()?.name).toBe(identity.voterName ?? 'Saved Cat');
        expect(app.draft()?.email).toBe(identity.voterEmail ?? 'saved@example.org');
        app.draft.set(null);
        await fixture.whenStable();
      }
    }
    expect(reader).toHaveBeenCalledTimes(4);
  });

  it('populates identity for camera and upload with either simulated ballot', async () => {
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const app = fixture.componentInstance;
    const root: HTMLElement = fixture.nativeElement;
    const random = vi.spyOn(Math, 'random');
    try {
      for (const value of [0, 0.5]) {
        random.mockReturnValue(value);
        for (const selector of ['input[capture]', 'input[type="file"]:not([capture])']) {
          const input = root.querySelector<HTMLInputElement>(selector)!;
          Object.defineProperty(input, 'files', {
            configurable: true,
            value: [new File(['image'], 'ballot.jpg', { type: 'image/jpeg' })],
          });
          input.dispatchEvent(new Event('change'));
          await fixture.whenStable();
          expect(root.querySelector<HTMLInputElement>('#guest-name')?.value).toBeTruthy();
          expect(root.querySelector<HTMLInputElement>('#guest-email')?.value).toMatch(
            /^\S+@\S+\.\S+$/,
          );
          expect(root.textContent).toContain('simulated test details');
          app.draft.set(null);
          await fixture.whenStable();
        }
      }
    } finally {
      random.mockRestore();
    }
  });

  it('placeholder photo reader output always parses into a 24-line draft', async () => {
    const reader = TestBed.inject(PhotoReader);
    for (let i = 0; i < 50; i++) {
      const result = await reader.read(new File(['image'], 'ballot.jpg', { type: 'image/jpeg' }));
      expect(parsePhoto(result.data).picks).toHaveLength(24);
    }
  });

  it('prepopulates the review form when a photo reader returns recognized picks', async () => {
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    vi.spyOn(TestBed.inject(PhotoReader), 'read').mockResolvedValue({
      implemented: true,
      data: {
        ballotNumber: '17',
        voterName: 'Cat',
        voterEmail: 'cat@example.org',
        pageWarnings: ['Bottom edge cut off'],
        categories: [
          {
            categoryId: 'actor-leading',
            markStatus: 'single',
            selectedNomineeId: 'actor-leading-michael-b-jordan',
            candidateNomineeIds: ['actor-leading-michael-b-jordan'],
            amountStatus: 'circled',
            amountChoice: 20,
            otherAmount: null,
            confidence: 'high',
            notes: null,
          },
        ],
      },
    });
    const input = document.createElement('input');
    Object.defineProperty(input, 'files', {
      value: [new File(['image'], 'ballot.jpg', { type: 'image/jpeg' })],
    });
    const event = new Event('change');
    Object.defineProperty(event, 'target', { value: input });
    await fixture.componentInstance.readPhoto(event);
    await fixture.whenStable();
    const root: HTMLElement = fixture.nativeElement;
    expect(root.querySelector<HTMLSelectElement>('#pick-2')?.value).toBe(
      'Michael B. Jordan, Sinners',
    );
    expect(root.querySelector<HTMLInputElement>('#bet-2')?.value).toBe('20');
    expect(root.querySelector<HTMLInputElement>('#guest-name')?.value).toBe('Cat');
    expect(root.querySelector<HTMLInputElement>('#guest-email')?.value).toBe('cat@example.org');
    expect(root.textContent).toContain('Bottom edge cut off');
    expect(root.textContent).toContain('Ballot number read from photo: 17');
    expect(root.textContent).toContain('Check every line');
  });
});
