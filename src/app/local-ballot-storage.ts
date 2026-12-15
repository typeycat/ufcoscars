import { Injectable } from '@angular/core';
import { CATEGORIES, Category, NOMINEES } from './ballot-data';
import {
  Ballot,
  DEFAULT_CONFIG,
  EventConfig,
  parseBallot,
  parseConfig,
  parseRedemption,
  record,
  Redemption,
  score,
  StoredBallot,
} from './ballot';

export const LOCAL_STATE_KEY = 'ufc-oscar-local-v1';
const STAFF_KEY = 'ufc-oscar-staff-demo';

interface LocalEvent {
  config: EventConfig;
  ballot: StoredBallot | null;
  redemption: Redemption;
}
interface LocalState {
  version: 1;
  defaultEventId: string;
  events: Record<string, LocalEvent>;
}

const newEvent = (): LocalEvent => ({
  config: { ...DEFAULT_CONFIG, winners: {} },
  ballot: null,
  redemption: {},
});
const randomHex = (length: number): string =>
  Array.from(crypto.getRandomValues(new Uint8Array(length)), (byte) =>
    byte.toString(16).padStart(2, '0'),
  ).join('');

function checkConfig(value: unknown): EventConfig {
  const source = record(value);
  const winners = record(source['winners']);
  if (
    typeof source['locked'] !== 'boolean' ||
    typeof source['show'] !== 'string' ||
    !source['show'].trim() ||
    source['show'].trim().length > 200 ||
    Object.entries(winners).some(
      ([cat, winner]) =>
        !CATEGORIES.some((category) => category === cat) ||
        typeof winner !== 'string' ||
        winner.length > 300,
    )
  )
    throw new Error('Invalid event settings.');
  return parseConfig({ ...source, show: source['show'].trim() });
}

function readState(): LocalState | null {
  const raw = localStorage.getItem(LOCAL_STATE_KEY);
  if (raw === null) return null;
  const source = record(JSON.parse(raw));
  if (source['version'] !== 1 || typeof source['defaultEventId'] !== 'string')
    throw new Error('Invalid or unsupported local ballot storage.');
  const rawEvents = record(source['events']);
  const events: Record<string, LocalEvent> = {};
  for (const [id, value] of Object.entries(rawEvents)) {
    if (!/^(default|[a-f0-9]{32})$/.test(id)) throw new Error('Invalid stored ceremony ID.');
    const event = record(value);
    let ballot: StoredBallot | null = null;
    if (event['ballot'] !== null) {
      const stored = record(event['ballot']);
      if (typeof stored['id'] !== 'string' || !/^[a-f0-9]{64}$/.test(stored['id']))
        throw new Error('Invalid stored ballot ID.');
      ballot = { ...parseBallot(stored), id: stored['id'] };
    }
    events[id] = {
      config: checkConfig(event['config']),
      ballot,
      redemption: parseRedemption(event['redemption']),
    };
  }
  if (!Object.hasOwn(events, source['defaultEventId']))
    throw new Error('The default ceremony is missing from local storage.');
  return { version: 1, defaultEventId: source['defaultEventId'], events };
}

@Injectable({ providedIn: 'root' })
export class LocalBallotStorage {
  async request(path: string, method = 'GET', data?: unknown, eventId = ''): Promise<unknown> {
    const run = () => this.handle(path, method, data, eventId);
    if (navigator.locks) return navigator.locks.request(LOCAL_STATE_KEY, run);
    return run();
  }

  private handle(path: string, method: string, data: unknown, eventId: string): unknown {
    if (path === 'staff/test-login' && method === 'POST') {
      if (record(data)['ufc'] !== 'mrb') throw new Error('Invalid demo link.');
      sessionStorage.setItem(STAFF_KEY, 'true');
      return { ok: true };
    }
    if (path === 'staff/logout' && method === 'POST') {
      sessionStorage.removeItem(STAFF_KEY);
      return { ok: true };
    }
    const staff = sessionStorage.getItem(STAFF_KEY) === 'true';
    const requireStaff = () => {
      if (!staff) throw new Error('Staff demo mode is required.');
    };
    let state = readState();
    if (!state) {
      state = { version: 1, defaultEventId: 'default', events: { default: newEvent() } };
      localStorage.setItem(LOCAL_STATE_KEY, JSON.stringify(state));
    }
    const save = () => localStorage.setItem(LOCAL_STATE_KEY, JSON.stringify(state));
    if (path === 'session' && method === 'GET') {
      const selectedId = Object.hasOwn(state.events, eventId) ? eventId : state.defaultEventId;
      const selected = state.events[selectedId];
      return {
        eventId: selectedId,
        events: Object.entries(state.events).map(([id, event]) => ({
          id,
          name: event.config.show,
        })),
        config: selected.config,
        mine: selected.ballot,
        mineRedemption: selected.redemption,
        staff,
        ...(staff
          ? {
              ballots: selected.ballot ? [selected.ballot] : [],
              redeemed: selected.ballot ? { [selected.ballot.id]: selected.redemption } : {},
            }
          : {}),
      };
    }
    if (path === 'events' && method === 'POST') {
      requireStaff();
      const name = record(data)['name'];
      if (typeof name !== 'string' || !name.trim() || name.trim().length > 200)
        throw new Error('Enter a ceremony name of up to 200 characters.');
      const id = randomHex(16);
      const event = newEvent();
      event.config.show = name.trim();
      state.events[id] = event;
      save();
      return { id, name: event.config.show };
    }
    if (path === `events/${eventId}` && method === 'DELETE') {
      requireStaff();
      const event = state.events[eventId];
      if (!event) throw new Error('Ceremony not found.');
      if (Object.keys(state.events).length === 1) throw new Error('Keep at least one ceremony.');
      if (event.ballot || Object.keys(event.redemption).length)
        throw new Error('Only ceremonies without ballots or pickup records can be removed.');
      delete state.events[eventId];
      if (state.defaultEventId === eventId) state.defaultEventId = Object.keys(state.events)[0];
      save();
      return { ok: true };
    }
    const event = state.events[eventId];
    if (!event) throw new Error('Ceremony not found.');
    if (path === 'ballot' && method === 'PUT') {
      if (event.config.locked) throw new Error('Ballots are locked.');
      const input = record(data);
      if (
        typeof input['name'] !== 'string' ||
        !input['name'].trim() ||
        input['name'].length > 200 ||
        typeof input['email'] !== 'string' ||
        input['email'].length > 254 ||
        !/^\S+@\S+\.\S+$/.test(input['email'].trim()) ||
        !Array.isArray(input['picks']) ||
        input['picks'].length < 1 ||
        input['picks'].length > CATEGORIES.length
      )
        throw new Error('Invalid name, email or picks.');
      const seen = new Set<Category>();
      const picks = input['picks'].map((value: unknown) => {
        const pick = record(value);
        const cat = CATEGORIES.find((category) => category === pick['cat']);
        const nominees: readonly string[] = cat ? NOMINEES[cat] : [];
        if (
          !cat ||
          seen.has(cat) ||
          typeof pick['pick'] !== 'string' ||
          !nominees.includes(pick['pick']) ||
          typeof pick['bet'] !== 'number' ||
          !Number.isSafeInteger(pick['bet']) ||
          pick['bet'] < 1 ||
          pick['bet'] > 100000
        )
          throw new Error('Invalid ballot pick or bet.');
        seen.add(cat);
        return { cat, pick: pick['pick'], bet: pick['bet'] };
      });
      const ballot: Ballot = {
        name: input['name'].trim(),
        email: input['email'].trim(),
        picks,
        code:
          event.ballot?.code ??
          String(100000 + (crypto.getRandomValues(new Uint32Array(1))[0] % 900000)),
        at: new Date().toISOString(),
      };
      event.ballot = { ...ballot, id: event.ballot?.id ?? randomHex(32) };
      save();
      return ballot;
    }
    if (path === 'config' && method === 'PUT') {
      requireStaff();
      const patch = record(data);
      if (Object.keys(patch).some((key) => !['show', 'locked', 'winners'].includes(key)))
        throw new Error('Invalid event settings.');
      event.config = checkConfig({ ...event.config, ...patch });
      save();
      return event.config;
    }
    if (path === 'winner' && method === 'PUT') {
      requireStaff();
      const input = record(data);
      const cat = CATEGORIES.find((category) => category === input['category']);
      if (!cat || typeof input['winner'] !== 'string' || input['winner'].length > 300)
        throw new Error('Invalid winner.');
      event.config.winners[cat] = input['winner'].trim();
      save();
      return event.config;
    }
    const match = /^redemptions\/([a-f0-9]{64})\/(tickets|donation)$/.exec(path);
    if (match && method === 'POST') {
      requireStaff();
      if (!event.ballot || event.ballot.id !== match[1]) throw new Error('Ballot not found.');
      const totals = score(event.ballot, event.config.winners);
      const redemption = event.redemption;
      if (match[2] === 'tickets') {
        if (redemption.at) {
          delete redemption.at;
          delete redemption.tickets;
        } else Object.assign(redemption, { at: new Date().toISOString(), tickets: totals.tickets });
      } else if (redemption.paid)
        Object.assign(redemption, { paid: false, paidAmount: 0, paidAt: '' });
      else {
        if (!totals.donate) throw new Error('No donation is currently owed.');
        Object.assign(redemption, {
          paid: true,
          paidAmount: totals.donate,
          paidAt: new Date().toISOString(),
        });
      }
      save();
      return redemption;
    }
    throw new Error('Unknown local operation.');
  }
}
