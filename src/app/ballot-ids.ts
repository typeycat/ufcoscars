import { CATEGORIES, Category, NOMINEES } from './ballot-data';

// Stable identifiers used by the photo reader. Slugs are listed in the same order as NOMINEES.
const REGISTRY: Record<Category, { id: string; prefix: string; slugs: readonly string[] }> = {
  'Best Picture': {
    id: 'best-picture',
    prefix: 'best-picture',
    slugs: [
      'bugonia',
      'f1',
      'frankenstein',
      'hamnet',
      'marty-supreme',
      'one-battle-after-another',
      'the-secret-agent',
      'sentimental-value',
      'sinners',
      'train-dreams',
    ],
  },
  Director: {
    id: 'director',
    prefix: 'director',
    slugs: ['hamnet', 'marty-supreme', 'one-battle-after-another', 'sentimental-value', 'sinners'],
  },
  Actor: {
    id: 'actor-leading',
    prefix: 'actor-leading',
    slugs: [
      'timothee-chalamet',
      'leonardo-dicaprio',
      'ethan-hawke',
      'michael-b-jordan',
      'wagner-moura',
    ],
  },
  Actress: {
    id: 'actress-leading',
    prefix: 'actress-leading',
    slugs: ['jessie-buckley', 'rose-byrne', 'kate-hudson', 'renate-reinsve', 'emma-stone'],
  },
  'Supporting Actor': {
    id: 'actor-supporting',
    prefix: 'actor-supporting',
    slugs: ['benicio-del-toro', 'jacob-elordi', 'delroy-lindo', 'sean-penn', 'stellan-skarsgard'],
  },
  'Supporting Actress': {
    id: 'actress-supporting',
    prefix: 'actress-supporting',
    slugs: [
      'elle-fanning',
      'inga-ibsdotter-lilleaas',
      'amy-madigan',
      'wunmi-mosaku',
      'teyana-taylor',
    ],
  },
  'Original Screenplay': {
    id: 'screenplay-original',
    prefix: 'screenplay-original',
    slugs: [
      'blue-moon',
      'it-was-just-an-accident',
      'marty-supreme',
      'sentimental-value',
      'sinners',
    ],
  },
  'Adapted Screenplay': {
    id: 'screenplay-adapted',
    prefix: 'screenplay-adapted',
    slugs: ['bugonia', 'frankenstein', 'hamnet', 'one-battle-after-another', 'train-dreams'],
  },
  'Animated Feature': {
    id: 'animated-feature',
    prefix: 'animated-feature',
    slugs: ['arco', 'elio', 'kpop-demon-hunters', 'little-amelie', 'zootopia-2'],
  },
  'International Feature': {
    id: 'international-feature',
    prefix: 'international-feature',
    slugs: [
      'the-secret-agent',
      'it-was-just-an-accident',
      'sentimental-value',
      'sirat',
      'the-voice-of-hind-rajab',
    ],
  },
  'Documentary Feature': {
    id: 'documentary-feature',
    prefix: 'doc-feature',
    slugs: [
      'the-alabama-solution',
      'come-see-me-in-the-good-light',
      'cutting-through-rocks',
      'mr-nobody-against-putin',
      'the-perfect-neighbor',
    ],
  },
  'Documentary Short': {
    id: 'documentary-short',
    prefix: 'doc-short',
    slugs: [
      'all-the-empty-rooms',
      'armed-only-with-a-camera',
      'children-no-more',
      'the-devil-is-busy',
      'perfectly-a-strangeness',
    ],
  },
  'Live Action Short': {
    id: 'live-action-short',
    prefix: 'live-short',
    slugs: [
      'butchers-stain',
      'a-friend-of-dorothy',
      'jane-austens-period-drama',
      'the-singers',
      'two-people-exchanging-saliva',
    ],
  },
  'Animated Short': {
    id: 'animated-short',
    prefix: 'animated-short',
    slugs: [
      'butterfly',
      'forevergreen',
      'the-girl-who-cried-pearls',
      'retirement-plan',
      'the-three-sisters',
    ],
  },
  'Original Score': {
    id: 'original-score',
    prefix: 'original-score',
    slugs: ['bugonia', 'frankenstein', 'hamnet', 'one-battle-after-another', 'sinners'],
  },
  'Original Song': {
    id: 'original-song',
    prefix: 'original-song',
    slugs: ['dear-me', 'golden', 'i-lied-to-you', 'sweet-dreams-of-joy', 'train-dreams'],
  },
  Sound: {
    id: 'sound',
    prefix: 'sound',
    slugs: ['f1', 'frankenstein', 'one-battle-after-another', 'sinners', 'sirat'],
  },
  'Production Design': {
    id: 'production-design',
    prefix: 'production-design',
    slugs: ['frankenstein', 'hamnet', 'marty-supreme', 'one-battle-after-another', 'sinners'],
  },
  Cinematography: {
    id: 'cinematography',
    prefix: 'cinematography',
    slugs: ['frankenstein', 'marty-supreme', 'one-battle-after-another', 'sinners', 'train-dreams'],
  },
  'Makeup and Hairstyling': {
    id: 'makeup-hairstyling',
    prefix: 'makeup',
    slugs: ['frankenstein', 'kokuho', 'sinners', 'the-smashing-machine', 'the-ugly-stepsister'],
  },
  'Costume Design': {
    id: 'costume-design',
    prefix: 'costume',
    slugs: ['avatar-fire-and-ash', 'frankenstein', 'hamnet', 'marty-supreme', 'sinners'],
  },
  'Film Editing': {
    id: 'film-editing',
    prefix: 'editing',
    slugs: ['f1', 'marty-supreme', 'one-battle-after-another', 'sentimental-value', 'sinners'],
  },
  'Visual Effects': {
    id: 'visual-effects',
    prefix: 'vfx',
    slugs: ['avatar-fire-and-ash', 'f1', 'jurassic-world-rebirth', 'the-lost-bus', 'sinners'],
  },
  Casting: {
    id: 'casting',
    prefix: 'casting',
    slugs: ['hamnet', 'marty-supreme', 'one-battle-after-another', 'the-secret-agent', 'sinners'],
  },
};

const categoryById = new Map<string, Category>();
const nomineeById = new Map<string, { cat: Category; nominee: string }>();
const nomineeIds = new Map<string, string>();

for (const cat of CATEGORIES) {
  const entry = REGISTRY[cat];
  const nominees: readonly string[] = NOMINEES[cat];
  if (entry.slugs.length !== nominees.length) throw new Error(`ID table mismatch for ${cat}.`);
  categoryById.set(entry.id, cat);
  nominees.forEach((nominee, i) => {
    const id = `${entry.prefix}-${entry.slugs[i]}`;
    if (nomineeById.has(id)) throw new Error(`Duplicate nominee ID ${id}.`);
    nomineeById.set(id, { cat, nominee });
    nomineeIds.set(`${cat}\u0000${nominee}`, id);
  });
}

export const categoryId = (cat: Category): string => REGISTRY[cat].id;
export const nomineeId = (cat: Category, nominee: string): string | undefined =>
  nomineeIds.get(`${cat}\u0000${nominee}`);
export const categoryFromId = (id: string): Category | undefined => categoryById.get(id);
export function nomineeFromId(cat: Category, id: string): string | undefined {
  const found = nomineeById.get(id);
  return found?.cat === cat ? found.nominee : undefined;
}
