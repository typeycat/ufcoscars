import { makeDraft, matchNominee, parsePhoto, score } from './ballot';
import { CATEGORIES, NOMINEES, TEST_WINNERS } from './ballot-data';
import { categoryFromId, categoryId, nomineeFromId, nomineeId } from './ballot-ids';

describe('ballot rules preserved by migration', () => {
  it('scores ties, pending bets and whole raffle tickets', () => {
    const result = score(
      {
        name: 'Cat',
        email: 'cat@example.org',
        code: 'ABC123',
        at: '',
        picks: [
          { cat: 'Live Action Short', pick: 'Two People Exchanging Saliva', bet: 7 },
          { cat: 'Actor', pick: 'Ethan Hawke, Blue Moon', bet: 10 },
          { cat: 'Sound', pick: 'F1', bet: 5 },
        ],
      },
      {
        'Live Action Short': 'The Singers / Two People Exchanging Saliva',
        Actor: 'Michael B. Jordan',
      },
    );
    expect(result).toMatchObject({ donate: 10, won: 7, pending: 5, tickets: 1 });
    expect(result.lines.map((line) => line.status)).toEqual(['won', 'lost', 'pending']);
  });
  it('matches nominees by text and builds blank drafts', () => {
    expect(matchNominee('Actor', 'Ethan Hawke')).toBe('Ethan Hawke, Blue Moon');
    expect(matchNominee('Supporting Actor', 'One Battle after Another')).toBe('');
    expect(makeDraft().picks).toHaveLength(24);
  });
  it('maps the photo reader sample output to a reviewable draft', () => {
    const draft = parsePhoto({
      ballotNumber: null,
      voterName: null,
      voterEmail: 'cat@example.org',
      pageWarnings: [],
      categories: [
        {
          categoryId: 'actor-leading',
          markStatus: 'single',
          selectedNomineeId: 'actor-leading-ethan-hawke',
          candidateNomineeIds: ['actor-leading-ethan-hawke'],
          amountStatus: 'circled',
          amountChoice: 20,
          otherAmount: null,
          confidence: 'high',
          notes: null,
        },
        {
          categoryId: 'documentary-short',
          markStatus: 'single',
          selectedNomineeId: 'doc-short-children-no-more',
          candidateNomineeIds: ['doc-short-children-no-more'],
          amountStatus: 'circled',
          amountChoice: 'other',
          otherAmount: 25,
          confidence: 'medium',
          notes: 'Handwritten $25 next to OTHER',
        },
        {
          categoryId: 'casting',
          markStatus: 'single',
          selectedNomineeId: 'casting-hamnet',
          candidateNomineeIds: ['casting-hamnet'],
          amountStatus: 'none',
          amountChoice: null,
          otherAmount: null,
          confidence: 'high',
          notes: 'Nominee marked but no amount circled',
        },
      ],
    });
    const line = (cat: string) => draft.picks.find((p) => p.cat === cat);
    expect(draft.email).toBe('cat@example.org');
    expect(draft.name).toBe('');
    expect(line('Actor')).toMatchObject({ pick: 'Ethan Hawke, Blue Moon', bet: 20, note: '' });
    expect(line('Documentary Short')).toMatchObject({
      pick: 'Children No More: “Were and Are Gone”',
      bet: 25,
    });
    expect(line('Documentary Short')?.note).toContain('Medium confidence');
    expect(line('Documentary Short')?.note).toContain('Handwritten $25');
    expect(line('Casting')).toMatchObject({ pick: 'Hamnet', bet: null });
    expect(line('Casting')?.note).toContain('no amount circled');
    expect(line('Sound')).toMatchObject({ pick: '', bet: null, note: '' });
  });
  it('never guesses from ambiguous or invalid photo reads', () => {
    const base = {
      amountStatus: 'none',
      amountChoice: null,
      otherAmount: null,
      confidence: 'high',
    };
    const draft = parsePhoto({
      ballotNumber: 42,
      pageWarnings: ['Bottom edge cut off', 3],
      categories: [
        {
          ...base,
          categoryId: 'actor-leading',
          markStatus: 'multiple',
          selectedNomineeId: null,
          candidateNomineeIds: ['actor-leading-ethan-hawke', 'actor-leading-wagner-moura'],
        },
        {
          ...base,
          categoryId: 'actress-leading',
          markStatus: 'single',
          selectedNomineeId: 'actor-leading-ethan-hawke',
        },
        {
          ...base,
          categoryId: 'sound',
          markStatus: 'single',
          selectedNomineeId: 'sound-f1',
          amountStatus: 'circled',
          amountChoice: 'other',
        },
        {
          ...base,
          categoryId: 'casting',
          markStatus: 'single',
          selectedNomineeId: 'casting-hamnet',
        },
        {
          ...base,
          categoryId: 'casting',
          markStatus: 'single',
          selectedNomineeId: 'casting-sinners',
        },
        { ...base, categoryId: 'not-a-category', markStatus: 'none' },
      ],
    });
    const line = (cat: string) => draft.picks.find((p) => p.cat === cat);
    expect(draft.ballotNumber).toBe('42');
    expect(draft.warnings).toEqual([
      'Bottom edge cut off',
      'Ignored unrecognized category "not-a-category".',
    ]);
    expect(line('Actor')?.pick).toBe('');
    expect(line('Actor')?.note).toContain('Multiple nominees marked');
    expect(line('Actress')?.pick).toBe('');
    expect(line('Actress')?.note).toContain('Could not match');
    expect(line('Sound')).toMatchObject({ pick: 'F1', bet: null });
    expect(line('Sound')?.note).toContain('Could not read the bet');
    expect(line('Casting')).toMatchObject({ pick: '', bet: null });
    expect(line('Casting')?.note).toContain('Multiple picks');
    expect(() => parsePhoto({})).toThrow('no categories');
  });
  it('has unique stable ids that resolve to every category and nominee', () => {
    const seen = new Set<string>();
    for (const cat of CATEGORIES) {
      expect(categoryFromId(categoryId(cat))).toBe(cat);
      for (const nominee of NOMINEES[cat]) {
        const id = nomineeId(cat, nominee);
        expect(id).toBeTruthy();
        expect(seen.has(id!)).toBe(false);
        seen.add(id!);
        expect(nomineeFromId(cat, id!)).toBe(nominee);
      }
    }
    expect(categoryId('Actor')).toBe('actor-leading');
    expect(nomineeId('Casting', 'Hamnet')).toBe('casting-hamnet');
  });
  it('can score every supplied test winner against its nominees', () => {
    for (const cat of CATEGORIES)
      expect(
        NOMINEES[cat].some(
          (pick) =>
            score(
              { name: '', email: '', code: '', at: '', picks: [{ cat, pick, bet: 5 }] },
              TEST_WINNERS,
            ).tickets === 1,
        ),
        cat,
      ).toBe(true);
  });
});
