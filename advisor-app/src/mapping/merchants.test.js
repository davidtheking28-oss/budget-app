import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { categorizeByDictionary } from './categorizeDict.js';
import { MERCHANTS_BUSINESS } from './merchants.js';
import { EXPENSE_CASES, BUSINESS_CASES } from './merchants.cases.js';
import { EXPENSE_CATS_BUSINESS, FIXED_CATS_BUSINESS } from '../categories.js';

const read = path => readFileSync(fileURLToPath(new URL(path, import.meta.url)), 'utf8').replace(/\r\n/g, '\n');
const misses = (cases, business) => cases
  .map(([desc, want]) => ({ desc, want, got: categorizeByDictionary(desc, 'expense', business) }))
  .filter(r => r.got !== r.want);

describe('merchant classification', () => {
  it('files known Israeli merchants correctly', () => {
    expect(misses(EXPENSE_CASES, false)).toEqual([]);
  });

  it('files business merchants into business categories', () => {
    expect(misses(BUSINESS_CASES, true)).toEqual([]);
    const known = [...EXPENSE_CATS_BUSINESS, ...FIXED_CATS_BUSINESS];
    expect(Object.keys(MERCHANTS_BUSINESS).filter(cat => !known.includes(cat))).toEqual([]);
  });

  it('is the same dictionary and matcher in the personal app', () => {
    const shared = read('./merchants.js').replace(/^export /gm, '').trim();
    expect(read('../../../index.html')).toContain(shared);
  });
});
