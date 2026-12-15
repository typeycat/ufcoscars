import { Injectable } from '@angular/core';
import { CATEGORIES, NOMINEES } from './ballot-data';
import { categoryId, nomineeId } from './ballot-ids';

export type MarkStatus = 'single' | 'multiple' | 'none' | 'unclear';
export type AmountStatus = 'circled' | 'none' | 'multiple' | 'unclear';
export type Confidence = 'high' | 'medium' | 'low';

export interface PhotoCategoryRead {
  categoryId: string;
  markStatus: MarkStatus;
  selectedNomineeId: string | null;
  candidateNomineeIds: string[];
  amountStatus: AmountStatus;
  amountChoice: number | 'other' | null;
  otherAmount: number | null;
  confidence: Confidence;
  notes: string | null;
}

export interface PhotoReadData {
  ballotNumber: string | number | null;
  voterName: string | null;
  voterEmail: string | null;
  pageWarnings: string[];
  categories: PhotoCategoryRead[];
}

export interface PhotoReadResult {
  implemented: boolean;
  simulated?: boolean;
  data: PhotoReadData;
}

const SAMPLE: PhotoReadData = {
  ballotNumber: null,
  voterName: null,
  voterEmail: null,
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
};

const NAMES = ['Sam Rivera', 'Alex Kim', 'Jordan Lee', 'Casey Morgan', 'Taylor Brooks', 'Barry Cuda', 'Anita Bath', 'Hugh Jass', 'Ima Pigg', 'Al Beback', 'Justin Case', 'Dee Nial', 'Phil Mycup', 'Rick O\'Shea', 'Sue Flay', 'Ben Dover', 'Paige Turner', 'Chris P. Bacon', 'Penny Tration', 'Walter Melon', 'Dwayne Pipe', 'Marsha Mellow', 'Gene Poole', 'Stu Pidd', 'Ella Vator', 'Doug Graves', 'Sal Monella', 'Iona Ford', 'Terry Aki', 'Sandy Beach', 'Ray Gunn', 'Lou Natic', 'Bill Board', 'Mike Rophone', 'Cliff Hanger', 'Rhoda Dendron', 'Pat Pending', 'Rob Banks', 'Anna Conda', 'Warren Peace', 'Lance Boyle', 'Candace Spencer', 'Skye Walker-Jones', 'Dustin Wind', 'Heidi Seek', 'Ken Tuckey', 'Jim Shorts', 'Moe Lester', 'Ty Pist', 'Sheila Wheels', 'Frank N. Stein', 'Holly Wood', 'Max Power', 'Tom Morrow', 'Misty Waters', 'Ned Flanders-Smith', 'Olive Yew', 'Pearl Divers', 'Randy Savage-Lee', 'Sonny Day', 'Tim Burr', 'Una Mission', 'Vic Tory', 'Wendy Windows', 'Xavier Money', 'Yuri Nator', 'Zack Attack', 'Abe Normal', 'Bea Mine', 'Cole Slaw', 'Drew Peacock', 'Earl E. Bird', 'Fay Ded', 'Gail Force', 'Hank Ering', 'Ivy League', 'Jack Pot', 'Kay Oss', 'Lee Ward', 'Mary Gold', 'Nick Knack', 'Opal Fruit', 'Peg Leg', 'Quinn Tuplet', 'Rusty Nail', 'Seymour Butts-Jr', 'Tex Mex', 'Uma Thurmond', 'Val Entine', 'Will Power', 'Xena Princess', 'Yolanda Lott', 'Zed Dead', 'Art Major', 'Beth Lehem', 'Carrie Oakey', 'Dan Druff', 'Ed Itor', 'Flo Rida-Smith', 'Gus Tavo'];
const oneOf = <T>(items: readonly T[]): T => items[Math.floor(Math.random() * items.length)];

function randomData(): PhotoReadData {
  const name = oneOf(NAMES);
  const categories: PhotoCategoryRead[] = [];
  for (const cat of CATEGORIES) {
    if (Math.random() < 0.25) continue;
    const nominees = NOMINEES[cat] as readonly string[];
    const first = nomineeId(cat, oneOf(nominees))!;
    const second = nomineeId(cat, oneOf(nominees))!;
    const roll = Math.random();
    const marked = roll < 0.85;
    const doubled = !marked && roll < 0.93 && first !== second;
    const amountRoll = Math.random();
    const circled = marked && amountRoll < 0.85;
    const other = circled && amountRoll < 0.15;
    categories.push({
      categoryId: categoryId(cat),
      markStatus: marked ? 'single' : doubled ? 'multiple' : 'unclear',
      selectedNomineeId: marked ? first : null,
      candidateNomineeIds: marked ? [first] : doubled ? [first, second] : [],
      amountStatus: circled ? 'circled' : 'none',
      amountChoice: !circled ? null : other ? 'other' : oneOf([5, 10, 20]),
      otherAmount: other ? oneOf([15, 25, 50]) : null,
      confidence: oneOf(['high', 'high', 'medium', 'low'] as const),
      notes: marked && !circled ? 'Nominee marked but no amount circled' : null,
    });
  }
  return {
    ballotNumber: String(Math.floor(Math.random() * 500) + 1),
    voterName: name,
    voterEmail: `${name.toLowerCase().replace(/\s+/g, '.')}@example.org`,
    pageWarnings: Math.random() < 0.3 ? ['Bottom edge of the ballot is cut off'] : [],
    categories,
  };
}

// TEMPORARY: returns the sample ballot or a random one until a real AI reader is connected.
@Injectable({ providedIn: 'root' })
export class PhotoReader {
  async read(_file: File): Promise<PhotoReadResult> {
    return {
      implemented: true,
      simulated: true,
      data: Math.random() < 0.5 ? structuredClone(SAMPLE) : randomData(),
    };
  }
}
