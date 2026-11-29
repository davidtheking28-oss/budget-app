import { describe, it, expect } from 'vitest';
import { mergeFixedRows } from './mergeFixed.js';

describe('saving the wizard keeps what the form does not edit', () => {
  const fund = { id: 'השתלמות', amount: 0, savings: true, kind: 'study', opening: 5000, fromSalary: true, since: '2026-01' };

  it('keeps the savings fund details', () => {
    expect(mergeFixedRows([fund], [{ id: 'השתלמות', amount: 0, savings: true }], {}, new Set(['השתלמות']))).toEqual([fund]);
  });

  it('carries the details across a rename', () => {
    const [row] = mergeFixedRows([fund], [{ id: 'קרן', amount: 100, savings: true }], { 'השתלמות': 'קרן' }, new Set(['השתלמות']));
    expect(row).toEqual({ ...fund, id: 'קרן', amount: 100 });
  });

  it('keeps a row the client added after the wizard opened, and still drops a deleted one', () => {
    const current = [{ id: 'דיור', amount: 4000 }, { id: 'חדש', amount: 50 }];
    expect(mergeFixedRows(current, [], {}, new Set(['דיור']))).toEqual([{ id: 'חדש', amount: 50 }]);
  });
});

describe('rows the advisor did not touch follow the client', () => {
  const known = new Set(['דיור', 'ארנונה', 'מים']);

  it('keeps the amount the client changed meanwhile', () => {
    expect(mergeFixedRows([{ id: 'דיור', amount: 4500 }], [{ id: 'דיור', amount: 4000 }], {}, known, new Set(['דיור']))).toEqual([{ id: 'דיור', amount: 4500 }]);
  });

  it('keeps a row the client filled and drops one the client removed', () => {
    expect(mergeFixedRows([{ id: 'מים', amount: 80 }], [{ id: 'ארנונה', amount: 600 }], {}, known, new Set(['ארנונה', 'מים']))).toEqual([{ id: 'מים', amount: 80 }]);
  });
});
