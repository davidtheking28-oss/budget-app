import { describe, it, expect } from 'vitest';
import { stampSync, mergeSyncMeta, mergeBudgetPatch, writeBudgetVersion, linkedFixedBudgetPatch } from './useClientBudget.js';

// Faithful copies of the client app's merge logic (index.html _mergeArrays / _mergeBudgets),
// so these tests fail if the advisor ever stops speaking the same sync protocol.
function clientMergeArrays(local, cloud, del) {
  const m = new Map();
  (cloud || []).forEach(it => { if (it && it.id != null) m.set(String(it.id), it); });
  (local || []).forEach(it => {
    if (!it || it.id == null) return;
    const id = String(it.id), ex = m.get(id);
    if (!ex || (it.u || 0) >= (ex.u || 0)) m.set(id, it);
  });
  del && Object.entries(del).forEach(([id, ts]) => {
    const it = m.get(id);
    if (it && (it.u || 0) <= ts) m.delete(id);
  });
  return [...m.values()];
}

function clientMergeBudgets(local, cloud, localBu, cloudBu, delMeta, mergedBu) {
  const cats = new Set([...Object.keys(local || {}), ...Object.keys(cloud || {})]);
  const out = {};
  cats.forEach(c => {
    const lt = (localBu && localBu[c]) || 0, ct = (cloudBu && cloudBu[c]) || 0;
    if (local && local[c] != null && (lt >= ct || cloud == null || cloud[c] == null)) out[c] = local[c];
    else if (cloud && cloud[c] != null) out[c] = cloud[c];
  });
  delMeta && Object.entries(delMeta).forEach(([c, ts]) => {
    if ((mergedBu[c] || 0) <= ts) delete out[c];
  });
  return out;
}

describe('advisor edits survive the client merge', () => {
  it('an edited subscription is not reverted by the client local copy', () => {
    const clientTs = 1000;
    const prev = { subscriptions: [{ id: 1, name: 'Netflix', amount: 55, u: clientTs }] };
    const patch = { subscriptions: [{ id: 1, name: 'Netflix', amount: 70, u: clientTs }] };

    const stamped = stampSync(prev, patch, 2000);
    expect(stamped.subscriptions[0].u).toBe(2000);

    const clientLocal = prev.subscriptions;
    const merged = clientMergeArrays(clientLocal, stamped.subscriptions, stamped.sync_meta.del.subs);
    expect(merged).toHaveLength(1);
    expect(merged[0].amount).toBe(70);
  });

  it('an untouched item keeps its timestamp so concurrent client edits are not clobbered', () => {
    const prev = { subscriptions: [{ id: 1, name: 'A', amount: 10, u: 1000 }, { id: 2, name: 'B', amount: 20, u: 1000 }] };
    const patch = { subscriptions: [{ id: 1, name: 'A', amount: 99, u: 1000 }, { id: 2, name: 'B', amount: 20, u: 1000 }] };

    const stamped = stampSync(prev, patch, 2000);
    expect(stamped.subscriptions[0].u).toBe(2000);
    expect(stamped.subscriptions[1].u).toBe(1000);

    // client edited item 2 meanwhile; its newer local copy must win
    const clientLocal = [{ id: 1, name: 'A', amount: 10, u: 1000 }, { id: 2, name: 'B', amount: 55, u: 3000 }];
    const merged = clientMergeArrays(clientLocal, stamped.subscriptions, stamped.sync_meta.del.subs);
    expect(merged.find(x => x.id === 1).amount).toBe(99);
    expect(merged.find(x => x.id === 2).amount).toBe(55);
  });

  it('a deleted transaction stays deleted instead of resurrecting', () => {
    const prev = { transactions: [{ id: 'a', amount: 10, u: 1000 }, { id: 'b', amount: 20, u: 1000 }] };
    const patch = { transactions: [{ id: 'a', amount: 10, u: 1000 }] };

    const stamped = stampSync(prev, patch, 2000);
    expect(stamped.sync_meta.del.tx.b).toBe(2000);

    const clientLocal = prev.transactions;
    const merged = clientMergeArrays(clientLocal, stamped.transactions, stamped.sync_meta.del.tx);
    expect(merged.map(t => t.id)).toEqual(['a']);
  });

  it('a budget change wins and a removed category stays removed', () => {
    const prev = { budgets: { 'מזון לבית': 500, 'פארם': 200 } };
    const patch = { budgets: { 'מזון לבית': 800 } };

    const stamped = stampSync(prev, patch, 2000);
    expect(stamped.sync_meta.bu['מזון לבית']).toBe(2000);
    expect(stamped.sync_meta.del.budgets['פארם']).toBe(2000);

    const merged = clientMergeBudgets(
      prev.budgets, stamped.budgets,
      { 'מזון לבית': 1000, 'פארם': 1000 }, stamped.sync_meta.bu,
      stamped.sync_meta.del.budgets, stamped.sync_meta.bu,
    );
    expect(merged['מזון לבית']).toBe(800);
    expect(merged['פארם']).toBeUndefined();
  });

  it('leaves patches that touch no synced collection alone', () => {
    const out = stampSync({}, { assets: [{ id: 1 }] });
    expect(out.sync_meta).toBeUndefined();
  });
});

describe('mergeSyncMeta', () => {
  it('unions tombstones and keeps the newest timestamp', () => {
    const a = { del: { tx: { x: 100, y: 500 } }, bu: { cat: 10 } };
    const b = { del: { tx: { y: 200, z: 300 } }, bu: { cat: 50 } };
    const out = mergeSyncMeta(a, b);
    expect(out.del.tx).toEqual({ x: 100, y: 500, z: 300 });
    expect(out.bu.cat).toBe(50);
  });

  it('tolerates missing/!object inputs', () => {
    const out = mergeSyncMeta(null, undefined);
    expect(out.del.tx).toEqual({});
    expect(out.bu).toEqual({});
  });
});

describe('advisor merges fresh data before a versioned write', () => {
  it('preserves concurrent additions and edits to other items', () => {
    const prev = { transactions: [{ id: 'a', amount: 10, u: 1000 }, { id: 'b', amount: 20, u: 1000 }] };
    const patch = stampSync(prev, { transactions: [{ id: 'a', amount: 99, u: 1000 }, prev.transactions[1]] }, 2000);
    const fresh = { transactions: [{ id: 'a', amount: 10, u: 1000 }, { id: 'b', amount: 55, u: 3000 }, { id: 'c', amount: 7, u: 1500 }] };
    const merged = mergeBudgetPatch(fresh, patch);
    expect(merged.transactions.find(t => t.id === 'a').amount).toBe(99);
    expect(merged.transactions.find(t => t.id === 'b').amount).toBe(55);
    expect(merged.transactions.find(t => t.id === 'c').amount).toBe(7);
  });
  it('honors client deletions and does not resurrect removed budget categories', () => {
    const fresh = { transactions: [], budgets: { food: 10, insurance: 20 }, sync_meta: { del: { tx: { a: 3000 } }, bu: { food: 1000, insurance: 1000 } } };
    const prev = { transactions: [{ id: 'a', amount: 10, u: 1000 }], budgets: { food: 10, insurance: 20 } };
    const patch = stampSync(prev, { transactions: prev.transactions, budgets: { food: 15 } }, 2000);
    const merged = mergeBudgetPatch(fresh, patch);
    expect(merged.transactions).toEqual([]);
    expect(merged.budgets).toEqual({ food: 15 });
  });
  it('rejects stale versions instead of reporting success', async () => {
    const filters = [];
    const query = { eq: (...args) => { filters.push(args); return query; }, select: () => query, maybeSingle: async () => ({ data: null, error: null }) };
    const db = { from: () => ({ update: () => query }) };
    const result = await writeBudgetVersion(db, { user_id: 'client' }, { updated_at: 'old' });
    expect(result.conflict).toBe(true);
    expect(filters).toContainEqual(['updated_at', 'old']);
  });
});


describe('automatic linked fixed budget', () => {
  const data = {
    insurances: [{ id: 'a', monthly: 200 }, { id: 'b', monthly: 150 }, { id: 'c', monthly: 900, closed: true }],
    loans: [{ id: 'l', monthly: 800 }, { id: 'closed', monthly: 400, closed: true }, { id: 'hidden', monthly: 300, hidden: true }],
    fixed_expenses: [{ id: 'חשמל', amount: 220 }, { id: 'ביטוחים', amount: 50 }],
    budgets: { 'חשמל': 220, 'מזון לבית': 500 }
  };
  it('copies active insurance and loan totals without changing other categories or adding transactions', () => {
    const patch = linkedFixedBudgetPatch(data);
    expect(patch.budgets).toEqual({ 'חשמל': 220, 'מזון לבית': 500, 'ביטוחים': 350, 'החזר הלוואות + חיוב קבוע': 800 });
    expect(patch.fixed_expenses.filter(row => row.id === 'ביטוחים')).toHaveLength(1);
    expect(patch.transactions).toBeUndefined();
    expect(linkedFixedBudgetPatch({ ...data, ...patch })).toBeNull();
  });
  it('updates a changed source and clears the cost after the last source is deleted', () => {
    const linked = { ...data, ...linkedFixedBudgetPatch(data) };
    const changed = { ...linked, loans: [{ id: 'l', monthly: 950 }] };
    expect(linkedFixedBudgetPatch(changed).budgets['החזר הלוואות + חיוב קבוע']).toBe(950);
    const cleared = linkedFixedBudgetPatch({ ...linked, loans: [], insurances: [] });
    expect(cleared.budgets['ביטוחים']).toBe(0);
    expect(cleared.budgets['החזר הלוואות + חיוב קבוע']).toBe(0);
  });
  it('preserves manually entered categories when no linked sources exist', () => {
    expect(linkedFixedBudgetPatch({ fixed_expenses: [{ id: 'ביטוחים', amount: 300 }], budgets: { 'ביטוחים': 300 } })).toBeNull();
  });
});


describe('custom fixed expense added in the mapping', () => {
  const mapping = { transactions: [
    { id: 1, manual: true, monthly: true, type: 'expense', category: 'חשבונית ירוקה', amount: 145, fixedCustom: true },
    { id: 2, manual: true, monthly: true, type: 'expense', category: 'חשמל', amount: 200 },
    { id: 3, manual: true, type: 'expense', category: 'משקאות', amount: 90 }
  ] };
  it('reaches the budget under its own name, in both modes, and variable names stay out', () => {
    for (const businessMode of [true, false]) {
      const patch = linkedFixedBudgetPatch({ businessMode, budgets: {} }, mapping);
      expect(patch.budgets).toEqual({ 'חשבונית ירוקה': 145, 'חשמל': 200 });
      expect(patch.fixed_expenses.find(row => row.id === 'חשבונית ירוקה')).toMatchObject({ amount: 145, linkedSource: 'mapping' });
    }
  });
  it('zeroes the budget row when the mapping row is deleted', () => {
    const linked = { budgets: {}, ...linkedFixedBudgetPatch({ budgets: {} }, mapping) };
    const cleared = linkedFixedBudgetPatch(linked, { transactions: [] });
    expect(cleared.budgets['חשבונית ירוקה']).toBe(0);
  });
});

describe('all mapping fixed expenses sync automatically', () => {
  const mapping = { transactions: [
    { id: 1, manual: true, type: 'expense', category: 'חשמל', amount: 420 },
    { id: 2, manual: true, type: 'expense', category: 'משכנתא', amount: 3000 },
    { id: 3, manual: true, type: 'expense', category: 'הוצאות שנתיות (חלק חודשי)', amount: 120 },
    { id: 4, manual: true, type: 'expense', category: 'מזון לבית', amount: 900 }
  ] };
  it('includes every fixed category and excludes variable expenses', () => {
    const patch = linkedFixedBudgetPatch({ budgets: { 'מזון לבית': 500 } }, mapping);
    expect(patch.budgets).toMatchObject({ 'חשמל': 420, 'משכנתא': 3000, 'הוצאות שנתיות (חלק חודשי)': 120, 'מזון לבית': 500 });
    expect(patch.settings.mappingFixedExpenses).toEqual({ 'חשמל': 420, 'משכנתא': 3000, 'הוצאות שנתיות (חלק חודשי)': 120 });
    expect(patch.fixed_expenses.every(row => row.linkedSource === 'mapping')).toBe(true);
  });
  it('updates and removes mapped amounts while preserving unrelated budget rows', () => {
    const initial = linkedFixedBudgetPatch({ fixed_expenses: [{ id: 'ידני', amount: 80 }] }, mapping);
    const next = linkedFixedBudgetPatch(initial, { transactions: [] });
    expect(next.budgets['חשמל']).toBe(0);
    expect(next.fixed_expenses.find(row => row.id === 'ידני').amount).toBe(80);
  });
  it('uses mapped insurance instead of adding it again to the linked insurance total', () => {
    const patch = linkedFixedBudgetPatch({ insurances: [{ monthly: 300 }] }, { transactions: [{ manual: true, type: 'expense', category: 'ביטוחים', amount: 450 }] });
    expect(patch.budgets['ביטוחים']).toBe(450);
    expect(linkedFixedBudgetPatch({ ...patch, insurances: [{ monthly: 300 }] })).toBeNull();
  });
});


it('syncs all linked fixed sources with monthly equivalents and excludes finished installments', () => {
  const patch = linkedFixedBudgetPatch({
    mortgage_scenario: { monthly: 2000 },
    payments: [{ amount: 100, total: 10, current: 2 }, { amount: 900, total: 10, current: 10 }, { amount: 800, hidden: true }],
    subscriptions: [{ active: true, cycle: 'annual', amount: 120 }, { active: true, cycle: 'weekly', amount: 10 }, { active: false, amount: 900 }],
    education: [{ monthly: 150 }], annualExpenses: [{ annual: 1000 }]
  });
  expect(patch.budgets).toMatchObject({ 'משכנתא': 2000, 'עסקאות בתשלומים': 100, 'מנויים ושירותים': 53.33, 'חינוך, חוגים וקייטנות': 150, 'הוצאות שנתיות (חלק חודשי)': 83.33 });
});

it('does not bring back a mapped coaching row after its payments ended', () => {
  const name = 'ליווי פיננסי';
  const data = { budgets: {}, fixed_expenses: [], settings: { mappingFixedExpenses: { [name]: 800 }, paymentPlans: { [name]: { total: 1, start: '2020-01' } } } };
  expect(linkedFixedBudgetPatch(data)).toBeNull();
});
