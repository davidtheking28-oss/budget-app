export function mergeFixedRows(current, rows, renames = {}, knownNames = new Set(), untouched = new Set()) {
  const previous = new Map((current || []).map(row => [row.id, row]));
  const from = new Map(Object.entries(renames).map(([before, after]) => [after, before]));
  const names = new Set(rows.map(row => row.id));
  const addedMeanwhile = (current || []).filter(row => !names.has(row.id) && (!knownNames.has(row.id) || untouched.has(row.id)));
  const kept = rows.filter(row => !untouched.has(row.id) || previous.has(row.id) || !knownNames.has(row.id)).map(row => {
    const prior = previous.get(from.get(row.id) ?? row.id);
    return { ...prior, ...row, ...(untouched.has(row.id) && prior ? { amount: prior.amount } : {}) };
  });
  return [...kept, ...addedMeanwhile];
}
