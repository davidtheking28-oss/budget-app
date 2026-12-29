import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { categorizeByDictionary } from './categorizeDict.js';
import { MERCHANTS_BUSINESS } from './merchants.js';
import { EXPENSE_CASES, BUSINESS_CASES, BUSINESS_INCOME_CASES } from './merchants.cases.js';
import { EXPENSE_CATS_BUSINESS, FIXED_CATS_BUSINESS } from '../categories.js';
import { BUSINESS_VARIABLE_TEMPLATE } from './mappingTemplates.js';

const read = path => readFileSync(fileURLToPath(new URL(path, import.meta.url)), 'utf8').replace(/\r\n/g, '\n');
const misses = (cases, business, type = 'expense') => cases
  .map(([desc, want]) => ({ desc, want, got: categorizeByDictionary(desc, type, business) }))
  .filter(r => r.got !== r.want);

describe('merchant classification', () => {
  it('files known Israeli merchants correctly', () => {
    expect(misses(EXPENSE_CASES, false)).toEqual([]);
  });

  it('files business merchants into business categories', () => {
    expect(misses(BUSINESS_CASES, true)).toEqual([]);
    expect(misses(BUSINESS_INCOME_CASES, true, 'income')).toEqual([]);
    const known = [...EXPENSE_CATS_BUSINESS, ...FIXED_CATS_BUSINESS, ...BUSINESS_VARIABLE_TEMPLATE.map(t => t.key)];
    expect(Object.keys(MERCHANTS_BUSINESS).filter(cat => !known.includes(cat))).toEqual([]);
  });

  it('is the same dictionary and matcher in the personal app', () => {
    const shared = read('./merchants.js').replace(/^export /gm, '').trim();
    expect(read('../../../index.html')).toContain(shared);
  });
});

describe('merchant votes', () => {
  it('learns a merchant once two users agree and keeps personal names out', async () => {
    const { setCrowd, merchantVoteRows } = await import('./categorizeDict.js');
    const { merchantKey } = await import('./merchants.js');
    setCrowd([{ merchant: merchantKey('מסעדת הים'), business: false, category: 'תחביבים' }]);
    expect(categorizeByDictionary('מסעדת הים 12', 'expense', false)).toBe('תחביבים');
    expect(categorizeByDictionary('מסעדת הים 12', 'expense', true)).toBe('אירוח ופגישות');
    setCrowd([]);
    expect(categorizeByDictionary('מסעדת הים 12', 'expense', false)).toBe('אוכל בחוץ ובילויים');
    const rows = merchantVoteRows([{ desc: 'שופרסל דיל 123' }, { desc: 'שופרסל דיל 456' }, { desc: 'העברה ליוסי כהן' }, { desc: 'ביט לדנה' }], false, 'שונות');
    expect(rows.map(r => [r.merchant, r.category])).toEqual([['שופרסל דיל', null]]);
  });
});

describe('recurring charges', () => {
  it('finds a steady monthly charge and skips groceries, gaps, old and known ones', async () => {
    const { recurringCharges } = await import('./merchants.js');
    const tx = [
      { desc: 'NETFLIX.COM', amount: 54.9, month: '2026-09' }, { desc: 'NETFLIX.COM', amount: 54.9, month: '2026-10' }, { desc: 'NETFLIX.COM', amount: 59.9, month: '2026-11' },
      { desc: 'שופרסל דיל', amount: 300, month: '2026-10' }, { desc: 'שופרסל דיל', amount: 280, month: '2026-10' }, { desc: 'שופרסל דיל', amount: 310, month: '2026-11' },
      { desc: 'חדר כושר', amount: 199, month: '2026-08' }, { desc: 'חדר כושר', amount: 199, month: '2026-10' }, { desc: 'חדר כושר', amount: 199, month: '2026-11' },
      { desc: 'ספוטיפיי', amount: 19.9, month: '2026-07' }, { desc: 'ספוטיפיי', amount: 19.9, month: '2026-08' },
      { desc: 'מכון יופי', amount: 100, month: '2026-10' }, { desc: 'מכון יופי', amount: 250, month: '2026-11' },
      { desc: 'ICLOUD 12', amount: 10.9, month: '2026-10' }, { desc: 'ICLOUD 34', amount: 10.9, month: '2026-11' },
      { desc: 'העברה ליוסי', amount: 500, month: '2026-10' }, { desc: 'העברה ליוסי', amount: 500, month: '2026-11' }
    ];
    expect(() => recurringCharges([{ desc: 'constructor', amount: 5, month: '2026-10' }])).not.toThrow();
    const found = recurringCharges(tx, ['icloud']);
    expect(found.map(r => [r.desc, r.amount, r.months])).toEqual([['NETFLIX.COM', 56.57, 3]]);
  });
});
