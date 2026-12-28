import { useCallback, useEffect, useRef } from 'react';
import { supabase } from '../supabaseClient.js';
import { toast } from '../toast.js';
import { activityAnnouncements } from './activityAnnouncement.js';

export function useClientActivity(advisorId) {
  const busy = useRef(false);

  const load = useCallback(async () => {
    if (!advisorId || busy.current) return;
    busy.current = true;
    try {
      const key = 'advisor_activity_seen_' + advisorId;
      let since = '';
      try { since = localStorage.getItem(key) || ''; } catch { since = ''; }
      since = since || new Date(Date.now() - 86400000).toISOString();
      const { data: clients } = await supabase.from('advisor_clients').select('client_id,name,client_email').eq('advisor_id', advisorId);
      const names = new Map((clients || []).filter(c => c.client_id).map(c => [c.client_id, c.name || c.client_email]));
      if (!names.size) return;
      const [documents, tasks] = await Promise.all([
        supabase.from('client_documents').select('client_id,created_at').in('client_id', [...names.keys()]).is('removed_at', null).gt('created_at', since),
        supabase.from('advisor_tasks').select('client_id,title,done_at').eq('advisor_id', advisorId).eq('done_by', 'client').gt('done_at', since)
      ]);
      if (documents.error || tasks.error) return;
      const stamps = [...(documents.data || []).map(row => row.created_at), ...(tasks.data || []).map(row => row.done_at)].sort();
      if (!stamps.length) return;
      try { localStorage.setItem(key, stamps[stamps.length - 1]); } catch { /* storage unavailable */ }
      for (const item of activityAnnouncements(documents.data || [], tasks.data || [], names)) {
        let notified = false;
        try {
          if (!document.hasFocus() && typeof Notification !== 'undefined' && Notification.permission === 'granted') {
            new Notification(item.title, { body: item.body });
            notified = true;
          }
        } catch { /* notifications unsupported */ }
        if (!notified) toast(item.title + ' · ' + item.body, 'success');
      }
    } finally {
      busy.current = false;
    }
  }, [advisorId]);

  useEffect(() => {
    load();
    const timer = setInterval(load, 30000);
    window.addEventListener('focus', load);
    return () => { clearInterval(timer); window.removeEventListener('focus', load); };
  }, [load]);
}
