import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import { makeDraft } from './ballot';
import { BallotStore } from './json-ballot-store';
import { LOCAL_STATE_KEY, LocalBallotStorage } from './local-ballot-storage';

const draft = () => {
  const value = makeDraft();
  value.name = 'Demo Cat';
  value.email = 'cat@example.org';
  value.picks[2] = { cat: 'Actor', pick: 'Michael B. Jordan, Sinners', bet: 20, note: '' };
  value.picks[16] = { cat: 'Sound', pick: 'Frankenstein', bet: 10, note: '' };
  return value;
};

describe('browser-local ballot storage', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    window.history.replaceState(null, '', '/');
  });
  afterEach(() => {
    TestBed.resetTestingModule();
    vi.restoreAllMocks();
    localStorage.clear();
    sessionStorage.clear();
  });

  it('persists ballots, winners, and redemptions across store recreation without network requests', async () => {
    const fetch = vi.spyOn(window, 'fetch');
    let store = TestBed.inject(BallotStore);
    await store.initialize();
    expect(await store.submit(draft())).toBe(true);
    const code = store.mine()!.code;
    await store.enableStaffDemo();
    await store.fillTestWinners();
    const id = store.ballots()[0].id;
    await store.toggleDonation(id);
    await store.markTickets(id);
    TestBed.resetTestingModule();
    store = TestBed.inject(BallotStore);
    await store.initialize();
    expect(store.mine()?.code).toBe(code);
    expect(store.config().winners.Actor).toBeTruthy();
    expect(store.redeemed()[id]).toMatchObject({ paid: true, paidAmount: 10, tickets: 4 });
    expect(fetch).not.toHaveBeenCalled();
    await store.logout();
    expect(store.staff()).toBe(false);
  });

  it('keeps ceremonies separate and rejects removal of a ceremony with a ballot', async () => {
    const store = TestBed.inject(BallotStore);
    await store.initialize();
    await store.enableStaffDemo();
    await store.submit(draft());
    await store.createEvent('Second');
    const second = store.events().find((event) => event.name === 'Second')!.id;
    expect(await store.selectEvent(second)).toBe(true);
    expect(store.mine()).toBeNull();
    await store.updateConfig({ locked: true });
    expect(await store.submit(draft())).toBe(false);
    expect(await store.selectEvent('default')).toBe(true);
    expect(store.config().locked).toBe(false);
    expect(store.mine()?.name).toBe('Demo Cat');
    await store.removeEvent();
    expect(store.error()).toContain('Only ceremonies without ballots');
  });

  it('reports corrupt and unsupported storage without overwriting it', async () => {
    for (const raw of ['{broken', JSON.stringify({ version: 2 })]) {
      localStorage.setItem(LOCAL_STATE_KEY, raw);
      const store = TestBed.inject(BallotStore);
      await store.initialize();
      expect(store.ready()).toBe(false);
      expect(store.error()).toContain('Could not initialize');
      expect(localStorage.getItem(LOCAL_STATE_KEY)).toBe(raw);
      TestBed.resetTestingModule();
    }
  });

  it('reports failed writes and retains the previously saved ballot', async () => {
    const store = TestBed.inject(BallotStore);
    await store.initialize();
    expect(await store.submit(draft())).toBe(true);
    const before = localStorage.getItem(LOCAL_STATE_KEY);
    const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('Storage is full', 'QuotaExceededError');
    });
    const next = draft();
    next.name = 'Another Cat';
    expect(await store.submit(next)).toBe(false);
    expect(store.error()).toContain('Storage is full');
    expect(localStorage.getItem(LOCAL_STATE_KEY)).toBe(before);
    expect(store.mine()?.name).toBe('Demo Cat');
    setItem.mockRestore();
  });

  it('refreshes after another tab changes local data', async () => {
    const store = TestBed.inject(BallotStore);
    await store.initialize();
    await store.enableStaffDemo();
    await TestBed.inject(LocalBallotStorage).request(
      'config',
      'PUT',
      { show: 'Updated elsewhere' },
      'default',
    );
    window.dispatchEvent(
      new StorageEvent('storage', { key: LOCAL_STATE_KEY, storageArea: localStorage }),
    );
    await vi.waitFor(() => expect(store.config().show).toBe('Updated elsewhere'));
  });

  it('reports inaccessible storage during initialization', async () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new DOMException('Storage denied', 'SecurityError');
    });
    const store = TestBed.inject(BallotStore);
    await store.initialize();
    expect(store.ready()).toBe(false);
    expect(store.error()).toContain('Storage denied');
  });
});
