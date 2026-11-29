export function mergeFixedRows(current, rows, renames = {}, knownNames = new Set()) {
  const previous = new Map((current || []).map(row => [row.id, row]));
  const from = new Map(Object.entries(renames).map(([before, after]) => [after, before]));
  const names = new Set(rows.map(row => row.id));
  const addedMeanwhile = (current || []).filter(row => !names.has(row.id) && !knownNames.has(row.id));
  return [...rows.map(row => ({ ...previous.get(from.get(row.id) ?? row.id), ...row })), ...addedMeanwhile];
}
