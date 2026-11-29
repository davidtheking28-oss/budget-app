const isObject = v => !!v && typeof v === 'object' && !Array.isArray(v);
const isList = v => Array.isArray(v) && v.every(x => isObject(x) && x.id != null);
const stable = v => JSON.stringify(v, (key, value) => isObject(value) ? Object.fromEntries(Object.keys(value).sort().map(k => [k, value[k]])) : value);
const same = (a, b) => stable(a) === stable(b);

export function mergeDoc(base, mine, theirs) {
  if (same(mine, base)) return theirs;
  if (same(theirs, base) || same(mine, theirs)) return mine;
  if ((mine === undefined && isList(theirs)) || (theirs === undefined && isList(mine))) {
    const merged = mergeDoc(base || [], mine || [], theirs || []);
    return merged.length ? merged : undefined;
  }
  if (isObject(mine) && isObject(theirs)) {
    const out = {};
    for (const key of new Set([...Object.keys(theirs), ...Object.keys(mine)])) {
      const value = mergeDoc(base?.[key], mine[key], theirs[key]);
      if (value !== undefined) out[key] = value;
    }
    return out;
  }
  if (isList(mine) && isList(theirs)) {
    const find = (list, id) => (list || []).find(x => x.id === id);
    return [...new Set([...theirs, ...mine].map(x => x.id))]
      .map(id => mergeDoc(find(base, id), find(mine, id), find(theirs, id)))
      .filter(x => x !== undefined);
  }
  return mine;
}

export async function saveDoc(db, table, advisorId, id, base, mine) {
  for (let attempt = 0; attempt < 4; attempt++) {
    const { data: fresh, error: readError } = await db.from(table).select('data,updated_at').eq('id', id).eq('advisor_id', advisorId).maybeSingle();
    if (readError || !fresh) return null;
    const data = mergeDoc(base, mine, fresh.data);
    const updated_at = new Date(Math.max(Date.now(), (Date.parse(fresh.updated_at) || 0) + 1)).toISOString();
    let query = db.from(table).update({ data, updated_at }).eq('id', id).eq('advisor_id', advisorId);
    query = fresh.updated_at == null ? query.is('updated_at', null) : query.eq('updated_at', fresh.updated_at);
    const { data: saved, error } = await query.select('id').maybeSingle();
    if (error) return null;
    if (saved) return data;
  }
  return null;
}
