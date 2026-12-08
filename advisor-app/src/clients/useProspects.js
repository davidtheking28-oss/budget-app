import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from '../supabaseClient.js';
import { toast } from '../toast.js';
import { screenCache } from '../screenCache.js';

export function useProspects(advisorId) {
  const key = 'prospects|' + advisorId;
  const [prospects, setProspects] = useState(screenCache.get(key) || []);
  const [loading, setLoading] = useState(!screenCache.has(key));
  const loadedKey = useRef(screenCache.has(key) ? key : null);
  const edits = useRef(0);
  const [error, setError] = useState(null);

  const reload = useCallback(async () => {
    if (!advisorId) return;
    const hit = screenCache.has(key);
    setLoading(!hit);
    const seen = edits.current;
    const all = [];
    for (let from = 0; ; from += 1000) {
      const { data, error } = await supabase.from('advisor_prospects').select('*').eq('advisor_id', advisorId).order('contacted_at', { ascending: false }).order('id').range(from, from + 999);
      if (error) { setError(error); setLoading(false); return; }
      all.push(...(data || []));
      if ((data || []).length < 1000) break;
    }
    setError(null);
    if (hit && seen !== edits.current) return;
    loadedKey.current = key;
    setProspects(all);
    setLoading(false);
  }, [advisorId, key]);

  useEffect(() => { reload(); }, [reload]);
  useEffect(() => { if (loadedKey.current === key) screenCache.set(key, prospects); }, [key, prospects]);

  async function addProspect(row) {
    if (!row.name?.trim()) return false;
    const { data, error } = await supabase.from('advisor_prospects').insert({ advisor_id: advisorId, ...row, name: row.name.trim() }).select().single();
    if (error) { toast('שגיאה בהוספת המתעניין', 'error'); return false; }
    toast('המתעניין נוסף', 'success');
    edits.current++;
    setProspects(prev => [data, ...prev]);
    return true;
  }

  async function updateProspect(id, patch) {
    edits.current++;
    const before = prospects;
    setProspects(prev => prev.map(p => p.id === id ? { ...p, ...patch } : p));
    const { error } = await supabase.from('advisor_prospects').update(patch).eq('id', id).eq('advisor_id', advisorId);
    if (error) { toast('שגיאה בשמירה', 'error'); setProspects(before); return false; }
    return true;
  }

  async function deleteProspect(id) {
    const removed = prospects.find(p => p.id === id);
    const { error } = await supabase.from('advisor_prospects').delete().eq('id', id).eq('advisor_id', advisorId);
    if (error) { toast('שגיאה במחיקה', 'error'); return; }
    edits.current++;
    setProspects(prev => prev.filter(p => p.id !== id));
    toast('המתעניין נמחק', 'success', removed ? {
      label: 'בטל',
      onClick: async () => {
        const { id: _oldId, created_at: _createdAt, ...rest } = removed;
        const { data, error: reErr } = await supabase.from('advisor_prospects').insert({ advisor_id: advisorId, ...rest }).select().single();
        if (reErr) { toast('שגיאה בשחזור', 'error'); return; }
        setProspects(prev => [data, ...prev]);
      }
    } : undefined);
  }

  return { prospects, loading, error, reload, addProspect, updateProspect, deleteProspect };
}
