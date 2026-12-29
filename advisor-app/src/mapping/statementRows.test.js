import { describe, it, expect } from 'vitest';
import { rowsOfFile } from './statementRows.js';

const item = extra => ({ id: 'f', monthTag: 'auto', ...extra });
const line = (date, extra) => ({ date, desc: 'חנות', amount: 10, type: 'expense', category: null, balance: null, ...extra });
const read = (list, extra, saved) => rowsOfFile(item(extra), new Map(list.map((r, i) => [i, r])), false, {}, saved);

describe('rows of one uploaded file', () => {
  it('recognizes a bank page by its balances and then by the kind the client chose', () => {
    expect(read([{ document_type: null, transactions: [line('2026-11-01', { balance: 5 })] }], { docKind: 'credit' }).rows[0].doc).toBe('bank');
    expect(read([{ document_type: null, transactions: [line('2026-11-01')] }], { docKind: 'credit' }).rows[0].doc).toBe('card');
    expect(read([{ document_type: null, transactions: [line('2026-11-01')] }]).rows[0].doc).toBeUndefined();
  });

  it('never files a row under a month that does not exist', () => {
    const out = read([{ document_type: 'bank', transactions: [line('2026-13-01'), line('2026-11-01')] }]);
    expect(out.rows.map(t => t.source_month)).toEqual(['2026-11']);
    expect(out.undated).toBe(1);
  });

  it('gives only the pages that were not saved before', () => {
    const pages = [{ document_type: 'card', statement_month: '2026-12', transactions: [line('2026-11-01')] }, { transactions: [line('2026-11-02')] }];
    expect(read(pages, {}, new Set([0])).rows).toMatchObject([{ date: '2026-11-02', doc: 'card', source_month: '2026-12' }]);
  });

  it('counts bank rows outside the months of the documents', () => {
    expect(read([{ document_type: 'bank', transactions: [line('2026-08-01'), line('2026-11-01')] }], { months: ['2026-11'] })).toMatchObject({ outside: 1, rows: [{ source_month: '2026-11' }] });
  });
});
