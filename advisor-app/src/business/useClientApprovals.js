import { useCallback, useEffect, useState } from 'react';
import { supabase } from '../supabaseClient.js';
import { screenCache } from '../screenCache.js';

const TRASH_DAYS = 30;

export function useClientApprovals(advisorId) {
  const key = 'approvals|' + advisorId;
  const [links, setLinks] = useState(screenCache.get(key)?.links || []);
  const [archive, setArchive] = useState(screenCache.get(key)?.archive || []);
  const [loading, setLoading] = useState(!screenCache.has(key));
  const [error, setError] = useState(null);

  const load = useCallback(async () => {
    if (!advisorId) return;
    setLoading(!screenCache.has(key));
    setError(null);
    try {
      const [{ data: baseRows, error: linkError }, { data: archiveRows, error: archiveError }, { data: noteRows, error: noteError }] = await Promise.all([
        supabase.from('advisor_clients').select('id, client_id, client_email, name, phone, invited_email, status, requested_by_client, docs_waived, created_at').eq('advisor_id', advisorId).order('created_at', { ascending: false }),
        supabase.from('advisor_client_archive').select('id, client_email, state, created_at').eq('advisor_id', advisorId).order('created_at', { ascending: false }),
        supabase.from('advisor_client_notes').select('id, background')
      ]);
      if (linkError || archiveError || noteError) { setError(linkError || archiveError || noteError); return; }
      const backgrounds = new Map((noteRows || []).map(n => [n.id, n.background]));
      const linkRows = (baseRows || []).map(l => ({ ...l, background: backgrounds.get(l.id) ?? null }));
      const cutoff = Date.now() - TRASH_DAYS * 86400000;
      const expired = (archiveRows || []).filter(r => r.state === 'trashed' && new Date(r.created_at).getTime() < cutoff);
      if (expired.length) await supabase.from('advisor_client_archive').delete().eq('advisor_id', advisorId).in('id', expired.map(r => r.id));
      const kept = (archiveRows || []).filter(r => !expired.includes(r));
      screenCache.set(key, { links: linkRows, archive: kept });
      setLinks(linkRows);
      setArchive(kept);
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  }, [advisorId, key]);

  useEffect(() => { load(); }, [load]);

  return { links, archive, loading, error, reload: load };
}

export { TRASH_DAYS };
