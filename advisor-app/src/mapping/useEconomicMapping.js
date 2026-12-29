import { useCallback, useEffect, useReducer } from 'react';
import { supabase } from '../supabaseClient.js';
import { toast } from '../toast.js';

const STALE_MS = 30000;

const cache = new Map();
const listeners = new Map();
const inflight = new Map();
const generation = new Map();
const channels = new Map();
const saveQueue = new Map();
const pendingSaves = new Map();
const missedReads = new Set();

function emit(clientUserId) {
  const set = listeners.get(clientUserId);
  if (set) for (const fn of set) fn();
}

function setEntry(clientUserId, entry) {
  cache.set(clientUserId, entry);
  emit(clientUserId);
}

function subscribe(clientUserId, fn) {
  let set = listeners.get(clientUserId);
  if (!set) { set = new Set(); listeners.set(clientUserId, set); }
  set.add(fn);
  return () => {
    set.delete(fn);
    if (set.size === 0) listeners.delete(clientUserId);
  };
}

// any local write invalidates in-flight reads so they can't overwrite it with stale data
function invalidate(clientUserId) {
  generation.set(clientUserId, (generation.get(clientUserId) || 0) + 1);
  inflight.delete(clientUserId);
}

function fetchEntry(clientUserId) {
  const pending = inflight.get(clientUserId);
  if (pending) return pending;
  const gen = generation.get(clientUserId) || 0;
  const promise = supabase
    .from('economic_mappings')
    .select('*')
    .eq('client_id', clientUserId)
    .maybeSingle()
    .then(({ data: row, error }) => {
      if (inflight.get(clientUserId) === promise) inflight.delete(clientUserId);
      if (pendingSaves.get(clientUserId)) { missedReads.add(clientUserId); return; }
      if ((generation.get(clientUserId) || 0) !== gen) return;
      if (error) { setEntry(clientUserId, { data: null, error, ts: Date.now() }); return; }
      setEntry(clientUserId, { data: row || null, error: null, ts: Date.now() });
    }, error => {
      if (inflight.get(clientUserId) === promise) inflight.delete(clientUserId);
      if ((generation.get(clientUserId) || 0) !== gen) return;
      setEntry(clientUserId, { data: null, error, ts: Date.now() });
    });
  inflight.set(clientUserId, promise);
  return promise;
}

function retainChannel(clientUserId) {
  let entry = channels.get(clientUserId);
  if (!entry) {
    const channel = supabase
      .channel(`economic_mappings:${clientUserId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'economic_mappings', filter: `client_id=eq.${clientUserId}` }, () => {
        invalidate(clientUserId);
        fetchEntry(clientUserId);
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'advisor_clients', filter: `client_id=eq.${clientUserId}` }, payload => {
        if (payload.eventType === 'DELETE' || (payload.new?.status && payload.new.status !== 'active')) {
          invalidate(clientUserId);
          setEntry(clientUserId, { data: null, error: { message: 'access_revoked' }, ts: Date.now() });
        }
      })
      .subscribe();
    entry = { channel, count: 0 };
    channels.set(clientUserId, entry);
  }
  entry.count++;
  return () => {
    entry.count--;
    if (entry.count === 0 && channels.get(clientUserId) === entry) {
      channels.delete(clientUserId);
      supabase.removeChannel(entry.channel);
    }
  };
}

export function useEconomicMapping(clientUserId, advisorId, mode = 'personal') {
  const [, rerender] = useReducer(n => n + 1, 0);
  const entry = clientUserId ? cache.get(clientUserId) : null;

  useEffect(() => {
    if (!clientUserId) return;
    const unsubscribe = subscribe(clientUserId, rerender);
    const releaseChannel = retainChannel(clientUserId);
    const cached = cache.get(clientUserId);
    if (!cached || Date.now() - cached.ts > STALE_MS) fetchEntry(clientUserId);
    const refresh = () => { invalidate(clientUserId); fetchEntry(clientUserId); };
    window.addEventListener('focus', refresh);
    window.addEventListener('online', refresh);
    return () => {
      unsubscribe(); releaseChannel();
      window.removeEventListener('focus', refresh);
      window.removeEventListener('online', refresh);
    };
  }, [clientUserId]);

  const reload = useCallback(() => {
    if (!clientUserId) return;
    invalidate(clientUserId);
    cache.delete(clientUserId);
    emit(clientUserId);
    return fetchEntry(clientUserId);
  }, [clientUserId]);

  const fetchLatest = useCallback(async () => {
    invalidate(clientUserId);
    await fetchEntry(clientUserId);
    const latest = cache.get(clientUserId);
    if (!latest || latest.error) return { ok: false };
    return { ok: true, row: (mode === 'business' ? latest.data?.business : latest.data) ?? null };
  }, [clientUserId, mode]);

  const save = useCallback(async (row) => {
    if (!clientUserId) return;
    if (cache.get(clientUserId)?.error?.message === 'access_revoked') return false;
    const prev = cache.get(clientUserId)?.data || null;
    let next, payload;
    if (mode === 'business') {
      const today = new Date().toISOString().slice(0, 10);
      const business = { ...prev?.business, ...row, updated_at: new Date().toISOString() };
      payload = { advisor_id: advisorId, client_id: clientUserId, period_start: prev?.period_start || row.period_start || today, period_end: prev?.period_end || row.period_end || today, business };
      next = { ...prev, ...payload };
    } else {
      const { business: _other, ...own } = { hidden_categories: prev?.hidden_categories, extra_categories: prev?.extra_categories, category_labels: prev?.category_labels, skip_auto: prev?.skip_auto, auto_frozen: prev?.auto_frozen, dismissed_recurring: prev?.dismissed_recurring, ...row, advisor_id: advisorId, client_id: clientUserId };
      payload = own;
      next = prev?.business ? { ...own, business: prev.business } : own;
    }
    invalidate(clientUserId);
    setEntry(clientUserId, { data: next, error: null, ts: Date.now() });
    const write = async () => {
      try {
        return (await supabase.from('economic_mappings').upsert(payload, { onConflict: 'advisor_id,client_id' })).error;
      } catch (err) { return err; }
    };
    pendingSaves.set(clientUserId, (pendingSaves.get(clientUserId) || 0) + 1);
    const queued = saveQueue.has(clientUserId) ? saveQueue.get(clientUserId).then(write) : write();
    saveQueue.set(clientUserId, queued);
    const error = await queued;
    pendingSaves.set(clientUserId, pendingSaves.get(clientUserId) - 1);
    if (saveQueue.get(clientUserId) === queued) saveQueue.delete(clientUserId);
    if (!pendingSaves.get(clientUserId) && missedReads.delete(clientUserId)) { invalidate(clientUserId); fetchEntry(clientUserId); }
    if (error) {
      // Roll back but leave `error` null: the cache is shared across tabs, and a failed
      // write must not replace every screen's valid data with a full-page error. The
      // toast carries the failure; `error` stays reserved for a failed read.
      if (cache.get(clientUserId)?.data === next) setEntry(clientUserId, { data: prev, error: null, ts: Date.now() });
      toast('שגיאה בשמירה, נסה שוב', 'error');
      return false;
    }
    return true;
  }, [clientUserId, advisorId, mode]);

  // A plain column update, not an upsert: a failed batch shouldn't need to satisfy
  // the table's NOT NULL period_start/period_end — and if no mapping row exists yet
  // for this client, the update is a harmless no-op.
  const markUploadFailure = useCallback(async (failedNames) => {
    if (!clientUserId) return;
    const last_upload_error = failedNames.length ? failedNames.join(', ') : null;
    const last_upload_at = failedNames.length ? new Date().toISOString() : null;
    const prev = cache.get(clientUserId)?.data;
    if (mode === 'business' && !prev) return;
    const failure = { last_upload_error, last_upload_at };
    const change = mode === 'business' ? { business: { ...prev?.business, ...failure } } : failure;
    if (prev) setEntry(clientUserId, { data: { ...prev, ...change }, error: null, ts: Date.now() });
    await supabase
      .from('economic_mappings')
      .update(change)
      .eq('advisor_id', advisorId)
      .eq('client_id', clientUserId);
  }, [clientUserId, advisorId, mode]);

  return {
    data: (mode === 'business' ? entry?.data?.business : entry?.data) ?? null,
    loading: !!clientUserId && !entry,
    error: entry?.error ?? null,
    save,
    reload,
    fetchLatest,
    markUploadFailure
  };
}
