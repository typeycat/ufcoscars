import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { CurrencyPipe } from '@angular/common';
import { BallotStore } from './json-ballot-store';
import { BallotDraft, makeDraft, matchNominee } from './ballot';
import { CATEGORIES, Category, NOMINEES } from './ballot-data';
import { BallotEditor } from './ballot-editor';
import { BallotSummary } from './ballot-summary';

type Tab = 'me' | 'results' | 'pickup' | 'all';

@Component({
  imports: [CurrencyPipe, BallotEditor, BallotSummary],
  selector: 'app-root',
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './app.view.html',
})
export class App {
  readonly store = inject(BallotStore);
  readonly categories = CATEGORIES;
  readonly nominees: Record<Category, readonly string[]> = NOMINEES;
  readonly tab = signal<Tab>('me');
  readonly draft = signal<BallotDraft | null>(null);
  readonly draftEventId = signal('');
  readonly query = signal('');
  readonly tabs: { id: Tab; label: string }[] = [
    { id: 'me', label: 'My ballot' },
    { id: 'results', label: 'Results' },
    { id: 'pickup', label: 'Ticket pickup' },
    { id: 'all', label: 'All ballots' },
  ];
  readonly hits = computed(() => {
    const query = this.query().trim().toLowerCase();
    return query
      ? this.store
          .rows()
          .filter((row) => `${row.ballot.code} ${row.ballot.name}`.toLowerCase().includes(query))
      : [];
  });
  constructor() {
    void this.store.initialize();
  }
  async signOut(): Promise<void> {
    await this.store.logout();
    if (!this.store.staff()) this.tab.set('me');
  }
  remainingNominees(category: Category, winner: string): readonly string[] {
    const selected = winner.split('/').map((part) => matchNominee(category, part));
    return this.nominees[category].filter((nominee) => !selected.includes(nominee));
  }
  addTiedWinner(category: Category, select: HTMLSelectElement): void {
    const current = this.store.config().winners[category];
    const nominee = select.value;
    select.value = '';
    if (current && this.remainingNominees(category, current).includes(nominee))
      void this.store.updateWinner(category, `${current} / ${nominee}`);
  }
  async changeEvent(select: HTMLSelectElement): Promise<void> {
    const next = select.value;
    select.value = this.store.eventId();
    if (next === this.store.eventId()) return;
    if (this.draft() && !window.confirm('Discard your unsaved ballot draft and switch ceremonies?'))
      return;
    if (await this.store.selectEvent(next)) {
      this.draft.set(null);
      this.query.set('');
    }
  }
  async createEvent(name: HTMLInputElement): Promise<void> {
    await this.store.createEvent(name.value);
    if (!this.store.error()) name.value = '';
  }
  async removeEvent(): Promise<void> {
    if (
      this.draft() &&
      !window.confirm('Discard your unsaved ballot draft and remove this ceremony?')
    )
      return;
    if (!window.confirm('Remove this empty ceremony? This cannot be undone.')) return;
    const before = this.store.eventId();
    await this.store.removeEvent();
    if (this.store.eventId() !== before) {
      this.draft.set(null);
      this.query.set('');
    }
  }
  startManual(): void {
    this.draftEventId.set(this.store.eventId());
    this.draft.set(makeDraft(this.store.mine() ?? undefined));
  }
  async submit(draft: BallotDraft): Promise<void> {
    if (await this.store.submit(draft, this.draftEventId())) this.draft.set(null);
  }
  async readPhoto(event: Event): Promise<void> {
    const input = event.target;
    if (!(input instanceof HTMLInputElement)) return;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    const eventId = this.store.eventId();
    const draft = await this.store.readPhoto(file);
    if (draft) {
      this.draftEventId.set(eventId);
      this.draft.set(draft);
      this.tab.set('me');
    }
  }
}
