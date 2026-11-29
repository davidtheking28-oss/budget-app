import { describe, expect, it } from 'vitest';
import { mergeDoc } from './mergeDoc.js';

describe('mergeDoc', () => {
  const base = { events: { '2026-12-01': [{ id: 'a', title: 'x' }] }, notes: { w: 'old' } };

  it('keeps additions from both devices', () => {
    const mine = { events: { '2026-12-01': [{ id: 'a', title: 'x' }, { id: 'b', title: 'mine' }] }, notes: { w: 'old' } };
    const theirs = { events: { '2026-12-01': [{ title: 'x', id: 'a' }, { id: 'c', title: 'theirs' }] }, notes: { w: 'new' } };
    const out = mergeDoc(base, mine, theirs);
    expect(out.events['2026-12-01'].map(e => e.id)).toEqual(['a', 'c', 'b']);
    expect(out.notes.w).toBe('new');
  });

  it('merges by item when one side emptied the whole day', () => {
    const one = { events: { d: [{ id: 'a' }] } };
    expect(mergeDoc(one, { events: {} }, { events: { d: [{ id: 'a' }, { id: 'b' }] } })).toEqual({ events: { d: [{ id: 'b' }] } });
    expect(mergeDoc(one, { events: { d: [{ id: 'a' }, { id: 'c' }] } }, { events: {} })).toEqual({ events: { d: [{ id: 'c' }] } });
  });

  it('respects a deletion made on one side', () => {
    const mine = { events: { '2026-12-01': [] }, notes: { w: 'old' } };
    const theirs = { events: base.events, notes: {} };
    expect(mergeDoc(base, mine, theirs)).toEqual({ events: { '2026-12-01': [] }, notes: {} });
  });
});
