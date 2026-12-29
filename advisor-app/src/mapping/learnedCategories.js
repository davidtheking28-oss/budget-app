const STORAGE_KEY = 'advisor_learned_categories';
const MAX_ENTRIES = 400;
const NEUTRAL = ['שונות', 'אחר'];

export function normalizeDescription(desc) {
  return String(desc || '').toLowerCase().replace(/[\d.,!?"'()[\]{}:;₪$%*+#@/\\-]/g, ' ').replace(/\s+/g, ' ').trim();
}

function storageKey(store) {
  let owner;
  try { owner = JSON.parse(store?.getItem('sb-advisor-auth-token') || 'null')?.user?.id; } catch { /* no session */ }
  if (!owner) return STORAGE_KEY;
  const key = STORAGE_KEY + ':' + owner;
  const old = store.getItem(STORAGE_KEY);
  if (old) {
    if (!store.getItem(key)) store.setItem(key, old);
    store.removeItem(STORAGE_KEY);
  }
  return key;
}

function read(store) {
  try { return JSON.parse(store?.getItem(storageKey(store)) || '{}'); } catch { return {}; }
}

const scoped = (scope, key) => (scope ? scope + '|' + key : key);

export function learnCategory(desc, category, store = globalThis.localStorage, scope = '') {
  const name = normalizeDescription(desc);
  const key = scoped(scope, name);
  if (name.length < 2 || !category || NEUTRAL.includes(category)) return;
  const learned = read(store);
  delete learned[key];
  learned[key] = category;
  const keys = Object.keys(learned);
  if (keys.length > MAX_ENTRIES) keys.slice(0, keys.length - MAX_ENTRIES).forEach(k => delete learned[k]);
  try { store?.setItem(storageKey(store), JSON.stringify(learned)); } catch { /* storage unavailable */ }
}

export function lookupLearnedCategory(desc, store = globalThis.localStorage, scope = '') {
  const key = normalizeDescription(desc);
  if (!key) return null;
  const learned = read(store);
  if (Object.hasOwn(learned, scoped(scope, key))) return learned[scoped(scope, key)];
  let best = null;
  let bestLen = 0;
  for (const [stored, cat] of Object.entries(learned)) {
    const at = stored.indexOf('|');
    if ((at < 0 ? '' : stored.slice(0, at)) !== scope) continue;
    const k = stored.slice(at + 1);
    if (k.length > bestLen && k.length >= 3 && key.includes(k)) { best = cat; bestLen = k.length; }
  }
  return best;
}

export function mergeLearned(entries, store = globalThis.localStorage) {
  const learned = read(store);
  for (const { merchant, category } of entries) {
    if (merchant && category && !Object.hasOwn(learned, merchant)) learned[merchant] = category;
  }
  try { store?.setItem(storageKey(store), JSON.stringify(learned)); } catch { /* storage unavailable */ }
}

export function localLearnedEntries(store = globalThis.localStorage) {
  return Object.entries(read(store)).map(([merchant, category]) => ({ merchant, category }));
}

export async function syncLearnedFromAccount(client, store = globalThis.localStorage) {
  const { data, error } = await client.from('advisor_merchant_rules').select('merchant, category');
  if (error) return false;
  const remote = new Set((data || []).map(r => r.merchant));
  mergeLearned(data || [], store);
  const missing = localLearnedEntries(store).filter(e => !remote.has(e.merchant) && e.merchant.length >= 2 && e.merchant.length <= 120);
  if (missing.length) await client.from('advisor_merchant_rules').upsert(missing, { onConflict: 'advisor_id,merchant' });
  return true;
}
