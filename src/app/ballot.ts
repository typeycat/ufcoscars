import { CATEGORIES, Category, NOMINEES, Winners } from './ballot-data';
import { categoryFromId, nomineeFromId } from './ballot-ids';

export interface Pick {
  cat: Category;
  pick: string;
  bet: number;
}
export interface Ballot {
  name: string;
  email: string;
  code: string;
  at: string;
  picks: Pick[];
}
export interface StoredBallot extends Ballot {
  id: string;
}
export interface Redemption {
  at?: string;
  tickets?: number;
  paid?: boolean;
  paidAmount?: number;
  paidAt?: string;
}
export interface EventConfig {
  winners: Winners;
  locked: boolean;
  show: string;
}
export interface DraftPick {
  cat: Category;
  pick: string;
  bet: number | null;
  note: string;
}
export interface BallotDraft {
  name: string;
  email: string;
  picks: DraftPick[];
  ballotNumber?: string;
  warnings?: string[];
}
export interface ScoredPick extends Pick {
  status: 'pending' | 'won' | 'lost';
  winner?: string;
}
export interface BallotScore {
  lines: ScoredPick[];
  donate: number;
  won: number;
  pending: number;
  tickets: number;
}

export const DEFAULT_CONFIG: EventConfig = {
  winners: {},
  locked: false,
  show: '99th Academy Awards (2027)',
};
const normalize = (value: string) =>
  ` ${value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()} `;

export function score(ballot: Ballot, winners: Winners): BallotScore {
  const result: BallotScore = { lines: [], donate: 0, won: 0, pending: 0, tickets: 0 };
  for (const pick of ballot.picks.filter((p) => p.pick)) {
    const winner = winners[pick.cat];
    const status = !winner
      ? 'pending'
      : winner
            .split('/')
            .some(
              (part) => normalize(part).trim() && normalize(pick.pick).includes(normalize(part)),
            )
        ? 'won'
        : 'lost';
    result.lines.push({ ...pick, winner, status });
    if (status === 'won') result.won += pick.bet;
    else if (status === 'lost') result.donate += pick.bet;
    else result.pending += pick.bet;
  }
  result.tickets = Math.floor(result.won / 5);
  return result;
}

export function matchNominee(category: Category, text: string): string {
  if (!text.trim()) return '';
  const key = normalize(text);
  const nominees: readonly string[] = NOMINEES[category];
  const exact = nominees.find((n) => normalize(n) === key);
  if (exact) return exact;
  const matches = nominees.filter(
    (n) => key.length > 4 && (normalize(n).includes(key) || key.includes(normalize(n))),
  );
  return matches.length === 1 ? matches[0] : '';
}

export function makeDraft(ballot?: Ballot): BallotDraft {
  return {
    name: ballot?.name ?? '',
    email: ballot?.email ?? '',
    picks: CATEGORIES.map((cat) => {
      const existing = ballot?.picks.find((p) => p.cat === cat);
      const pick = matchNominee(cat, existing?.pick ?? '');
      return {
        cat,
        pick,
        bet: existing?.bet ?? null,
        note:
          existing && !pick ? `Could not match "${existing.pick}". Please choose a nominee.` : '',
      };
    }),
  };
}

export function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error('Invalid data: expected an object.');
  return value as Record<string, unknown>;
}
function text(value: unknown): string {
  return typeof value === 'string' ? value : '';
}
export function parseWinners(value: unknown): Winners {
  const source = record(value);
  const winners: Winners = {};
  for (const cat of CATEGORIES) {
    if (source[cat] !== undefined && typeof source[cat] !== 'string')
      throw new Error(`Invalid winner for ${cat}.`);
    if (typeof source[cat] === 'string') winners[cat] = source[cat];
  }
  return winners;
}
export function parseConfig(value: unknown): EventConfig {
  const source = record(value);
  if (source['locked'] !== undefined && typeof source['locked'] !== 'boolean')
    throw new Error('Invalid ballot lock setting.');
  return {
    winners: parseWinners(source['winners'] ?? {}),
    locked: source['locked'] === true,
    show: text(source['show']) || DEFAULT_CONFIG.show,
  };
}
export function parseBallot(value: unknown): Ballot {
  const source = record(value);
  if (!Array.isArray(source['picks']) || !text(source['code']) || !text(source['name']))
    throw new Error('Invalid saved ballot.');
  const picks = source['picks'].map((value: unknown): Pick => {
    const p = record(value);
    const cat = CATEGORIES.find((cat) => cat === p['cat']);
    if (
      !cat ||
      typeof p['pick'] !== 'string' ||
      typeof p['bet'] !== 'number' ||
      !Number.isSafeInteger(p['bet']) ||
      p['bet'] <= 0
    )
      throw new Error('Invalid saved pick or bet.');
    return { cat, pick: p['pick'], bet: p['bet'] };
  });
  return {
    name: text(source['name']),
    email: text(source['email']),
    code: text(source['code']),
    at: text(source['at']),
    picks,
  };
}
export function parseRedemption(value: unknown): Redemption {
  const source = record(value),
    result: Redemption = {};
  for (const key of ['at', 'paidAt'] as const) {
    const value = source[key];
    if (value !== undefined) {
      if (typeof value !== 'string') throw new Error('Invalid pickup timestamp.');
      result[key] = value;
    }
  }
  for (const key of ['tickets', 'paidAmount'] as const) {
    const value = source[key];
    if (value !== undefined) {
      if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0)
        throw new Error('Invalid pickup amount.');
      result[key] = value;
    }
  }
  const paid = source['paid'];
  if (paid !== undefined) {
    if (typeof paid !== 'boolean') throw new Error('Invalid donation status.');
    result.paid = paid;
  }
  return result;
}
const MARKS = ['single', 'multiple', 'none', 'unclear'];
const AMOUNTS = ['circled', 'none', 'multiple', 'unclear'];
const wholeDollars = (value: unknown): number | null =>
  typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : null;

function readCategory(cat: Category, entry: Record<string, unknown>): DraftPick {
  const markStatus = MARKS.includes(text(entry['markStatus']))
    ? text(entry['markStatus'])
    : 'unclear';
  const amountStatus = AMOUNTS.includes(text(entry['amountStatus']))
    ? text(entry['amountStatus'])
    : 'unclear';
  const issues: string[] = [];
  let pick = '';
  if (markStatus === 'single') {
    pick = nomineeFromId(cat, text(entry['selectedNomineeId'])) ?? '';
    if (!pick) issues.push('Could not match the marked nominee. Please choose one.');
  } else if (markStatus === 'multiple') {
    const candidates = Array.isArray(entry['candidateNomineeIds'])
      ? entry['candidateNomineeIds']
          .map((id: unknown) => nomineeFromId(cat, text(id)))
          .filter((name): name is string => !!name)
      : [];
    issues.push(
      `Multiple nominees marked${candidates.length ? ` (${candidates.join('; ')})` : ''}. Please choose one.`,
    );
  } else if (markStatus === 'unclear')
    issues.push('The mark was unclear. Please choose a nominee.');

  let bet: number | null = null;
  if (amountStatus === 'circled') {
    const choice = entry['amountChoice'];
    bet = choice === 'other' ? wholeDollars(entry['otherAmount']) : wholeDollars(choice);
    if (bet === null) issues.push('Could not read the bet amount. Please enter it.');
  } else if (amountStatus !== 'none') issues.push('The bet amount was unclear. Please enter it.');
  if (!pick && bet !== null && markStatus === 'none')
    issues.push('An amount was circled but no nominee was marked.');

  const confidence = text(entry['confidence']);
  if (pick && confidence !== 'high')
    issues.push(
      confidence === 'medium'
        ? 'Medium confidence in this read. Please verify.'
        : 'Low confidence in this read. Please verify.',
    );
  const notes = text(entry['notes']).trim();
  if (notes && (pick || bet !== null || issues.length)) issues.push(notes);
  return { cat, pick, bet, note: issues.join(' ') };
}

export function parsePhoto(value: unknown): BallotDraft {
  const source = record(value);
  if (!Array.isArray(source['categories']))
    throw new Error('Photo reader returned no categories. Try another photo or enter by hand.');
  const warnings = Array.isArray(source['pageWarnings'])
    ? source['pageWarnings'].filter(
        (w: unknown): w is string => typeof w === 'string' && !!w.trim(),
      )
    : [];
  const entries = new Map<Category, Record<string, unknown>[]>();
  for (const raw of source['categories']) {
    const entry = record(raw);
    const cat = categoryFromId(text(entry['categoryId']));
    if (!cat) {
      warnings.push(`Ignored unrecognized category "${text(entry['categoryId'])}".`);
      continue;
    }
    entries.set(cat, [...(entries.get(cat) ?? []), entry]);
  }
  const ballotNumber = source['ballotNumber'];
  const draft = makeDraft();
  draft.name = text(source['voterName']).trim();
  draft.email = text(source['voterEmail']).trim();
  if (typeof ballotNumber === 'string' || typeof ballotNumber === 'number')
    draft.ballotNumber = String(ballotNumber);
  draft.warnings = warnings;
  draft.picks = CATEGORIES.map((cat) => {
    const found = entries.get(cat) ?? [];
    if (found.length > 1)
      return {
        cat,
        pick: '',
        bet: null,
        note: 'Multiple picks read for this category. Please choose one.',
      };
    return found.length ? readCategory(cat, found[0]) : { cat, pick: '', bet: null, note: '' };
  });
  return draft;
}
