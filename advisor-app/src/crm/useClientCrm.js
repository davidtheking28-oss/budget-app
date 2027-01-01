import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase, SUPA_URL } from '../supabaseClient.js';
import { toast } from '../toast.js';
import { screenCache } from '../screenCache.js';

// Fire-and-forget: tells the client right away instead of waiting for the daily
// push cron to pick the meeting up (up to 24h later). A network hiccup here is
// normal, not worth surfacing — but a client with no active push subscription
// (never granted permission, or on desktop) is worth telling the advisor about,
// so the result is returned instead of swallowed.
export async function notifyMeetingInstant(meetingId, event) {
  try {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) return null;
    const res = await fetch(SUPA_URL + '/functions/v1/budget-push?action=notify-meeting', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + session.access_token },
      body: JSON.stringify({ meetingId, event })
    });
    const body = await res.json().catch(() => null);
    return body?.sent ?? null;
  } catch { return null; }
}

export async function notifyTasksInstant(taskIds) {
  try {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) return null;
    const res = await fetch(SUPA_URL + '/functions/v1/budget-push?action=notify-task', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + session.access_token },
      body: JSON.stringify({ taskIds })
    });
    const body = await res.json().catch(() => null);
    return body?.sent ?? null;
  } catch { return null; }
}

// Best-effort: turns a saved meeting summary into suggested client tasks via the
// summarize-meeting edge function. Never throws — callers treat null as "no suggestion".
export async function suggestTasksFromSummary(summary) {
  try {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) return null;
    const res = await fetch(SUPA_URL + '/functions/v1/summarize-meeting', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + session.access_token },
      body: JSON.stringify({ summary })
    });
    if (!res.ok) return null;
    const body = await res.json().catch(() => null);
    const tasks = body?.tasks;
    if (!Array.isArray(tasks) || !tasks.length) return null;
    return tasks;
  } catch { return null; }
}

export function useClientCrm(advisorId, clientId, onRestore) {
  const key = 'crm|' + advisorId + '|' + clientId;
  const hit = screenCache.get(key);
  const [tasks, setTasks] = useState(hit?.tasks || []);
  const [meetings, setMeetings] = useState(hit?.meetings || []);
  const [loading, setLoading] = useState(!hit);
  const loadedKey = useRef(hit ? key : null);
  const [error, setError] = useState(null);
  const requestIdRef = useRef(0);
  const activeRef = useRef(false);
  useEffect(() => { activeRef.current = true; return () => { activeRef.current = false; }; }, []);

  const reload = useCallback(async (background = false) => {
    if (!advisorId || !clientId) return;
    const requestId = ++requestIdRef.current;
    if (!background) setLoading(!screenCache.has(key));
    try {
      const [tasksRes, meetingsRes] = await Promise.all([
        supabase.from('advisor_tasks').select('*').eq('advisor_id', advisorId).eq('client_id', clientId).order('created_at', { ascending: false }),
        supabase.from('advisor_meetings').select('*').eq('advisor_id', advisorId).eq('client_id', clientId).order('scheduled_at', { ascending: true })
      ]);
      if (requestId !== requestIdRef.current) return;
      const firstError = tasksRes.error || meetingsRes.error;
      if (firstError) throw firstError;
      setError(null);
      loadedKey.current = key;
      setTasks((tasksRes.data || []).sort((a, b) => (a.done === b.done ? 0 : a.done ? 1 : -1)));
      setMeetings(meetingsRes.data || []);
    } catch (err) {
      if (requestId === requestIdRef.current && !background) setError(err);
    } finally {
      if (requestId === requestIdRef.current) setLoading(false);
    }
  }, [advisorId, clientId, key]);

  useEffect(() => { if (loadedKey.current === key) screenCache.set(key, { tasks, meetings }); }, [key, tasks, meetings]);
  useEffect(() => { const requests = requestIdRef; reload(); return () => { requests.current++; }; }, [reload]);
  useEffect(() => {
    const refresh = () => { if (!document.hidden) reload(true); };
    const timer = window.setInterval(refresh, 15000);
    window.addEventListener('focus', refresh);
    window.addEventListener('online', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', refresh);
      window.removeEventListener('online', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [reload]);

  async function addTask(title, dueDate, details = {}) {
    if (!title.trim()) return false;
    let result;
    try { result = await supabase.from('advisor_tasks').insert({ advisor_id: advisorId, client_id: clientId, title: title.trim(), due_date: dueDate || null, for_client: true, responsible: details.responsible || 'client', task_kind: details.task_kind || 'action', meeting_id: details.meeting_id || null }).select().single(); } catch { toast('שגיאה בהוספת המשימות — נסה שוב', 'error'); return false; }
    const { data, error } = result;
    if (error) { toast('שגיאה בהוספת המשימה', 'error'); return false; }
    requestIdRef.current++;
    toast('משימה נוספה', 'success');
    setTasks(prev => [data, ...prev].sort((a, b) => (a.done === b.done ? 0 : a.done ? 1 : -1)));
    if (data.for_client) notifyTasksInstant([data.id]);
    return true;
  }

  // `titlesText` is the raw multi-line textarea value — one task per non-empty line,
  // so the advisor can paste/type a whole list at once instead of one field per task.
  async function addTasks(titlesText, dueDate, details = {}) {
    const titles = titlesText.split('\n').map(t => t.trim()).filter(Boolean);
    if (!titles.length) return false;
    const rows = titles.map(title => ({ advisor_id: advisorId, client_id: clientId, title, due_date: dueDate || null, for_client: true, responsible: details.responsible || 'client', task_kind: details.task_kind || 'action', meeting_id: details.meeting_id || null }));
    let result;
    try { result = await supabase.from('advisor_tasks').insert(rows).select(); } catch { toast('שגיאה בהוספת המשימות — נסה שוב', 'error'); return false; }
    const { data, error } = result;
    if (error) { toast('שגיאה בהוספת המשימות', 'error'); return false; }
    requestIdRef.current++;
    toast(titles.length > 1 ? `${titles.length} משימות נוספו` : 'משימה נוספה', 'success');
    setTasks(prev => [...data, ...prev].sort((a, b) => (a.done === b.done ? 0 : a.done ? 1 : -1)));
    const forClientIds = data.filter(t => t.for_client).map(t => t.id);
    if (forClientIds.length) notifyTasksInstant(forClientIds);
    return true;
  }

  async function toggleTask(id, done) {
    const before = tasks.find(t => t.id === id);
    requestIdRef.current++;
    const stamp = done ? { done_at: new Date().toISOString(), done_by: 'advisor' } : { done_at: null, done_by: null };
    setTasks(prev => prev.map(t => t.id === id ? { ...t, done, ...stamp } : t));
    let error;
    try { ({ error } = await supabase.from('advisor_tasks').update({ done, ...stamp }).eq('id', id).eq('advisor_id', advisorId)); } catch (err) { error = err; }
    requestIdRef.current++;
    if (error) { setTasks(prev => prev.map(t => t.id === id ? before : t)); toast('שגיאה בעדכון המשימה', 'error'); return; }
    toast(done ? 'משימה סומנה כהושלמה' : 'משימה סומנה כפתוחה', 'success');
  }

  async function editTask(id, title, dueDate, responsible, kind) {
    if (!title.trim()) return false;
    const before = tasks.find(t => t.id === id);
    requestIdRef.current++;
    setTasks(prev => prev.map(t => t.id === id ? { ...t, title: title.trim(), due_date: dueDate || null, for_client: true, responsible, task_kind: kind } : t));
    let error;
    try { ({ error } = await supabase.from('advisor_tasks').update({ title: title.trim(), due_date: dueDate || null, for_client: true, responsible, task_kind: kind }).eq('id', id).eq('advisor_id', advisorId)); } catch (err) { error = err; }
    requestIdRef.current++;
    if (error) { setTasks(prev => prev.map(t => t.id === id ? before : t)); toast('שגיאה בעדכון המשימה', 'error'); return false; }
    toast('המשימה עודכנה', 'success');
    if (!before?.for_client) notifyTasksInstant([id]);
    return true;
  }

  async function restoreTask(task) {
    let result;
    try { result = await supabase.from('advisor_tasks').insert(task).select().single(); } catch (err) { result = { error: err }; }
    if (result.error) { toast('שגיאה בשחזור המשימה', 'error'); return; }
    requestIdRef.current++;
    setTasks(prev => [result.data, ...prev].sort((a, b) => (a.done === b.done ? 0 : a.done ? 1 : -1)));
  }

  async function deleteTask(id) {
    const removed = tasks.find(t => t.id === id);
    let error;
    try { ({ error } = await supabase.from('advisor_tasks').delete().eq('id', id).eq('advisor_id', advisorId)); } catch (err) { error = err; }
    if (error) { toast('שגיאה במחיקה', 'error'); return false; }
    requestIdRef.current++;
    setTasks(prev => prev.filter(t => t.id !== id));
    toast('המשימה נמחקה', 'success', removed ? { label: 'בטל', onClick: () => restoreTask(removed) } : null);
    return true;
  }

  async function addMeeting(scheduledAt, notesText, forClient = true) {
    if (!scheduledAt) return false;
    const { data, error } = await supabase.from('advisor_meetings').insert({ advisor_id: advisorId, client_id: clientId, scheduled_at: scheduledAt, notes: notesText || null, for_client: !!forClient }).select().single();
    if (error) { toast(error.code === '23P01' ? 'כבר יש פגישה בשעה הזו' : 'שגיאה בקביעת הפגישה', 'error'); return false; }
    toast('פגישה נקבעה', 'success');
    setMeetings(prev => [...prev, data].sort((a, b) => new Date(a.scheduled_at) - new Date(b.scheduled_at)));
    if (forClient) {
      notifyMeetingInstant(data.id).then(sent => {
        if (sent === 0) toast('הפגישה נקבעה — ללקוח אין התראות פעילות כרגע, הוא יראה זאת בכניסה הבאה לאפליקציה', 'info');
      });
    }
    return true;
  }

  async function editMeeting(id, scheduledAt, notesText, forClient) {
    if (!scheduledAt) return false;
    const before = meetings.find(m => m.id === id);
    const needsConfirmation = !!forClient && (!before?.for_client || new Date(before.scheduled_at).getTime() !== new Date(scheduledAt).getTime());
    const patch = { scheduled_at: scheduledAt, notes: notesText || null, for_client: !!forClient, ...(needsConfirmation ? { status: 'pending', decline_note: null, requested_by_client: false } : {}) };
    requestIdRef.current++;
    setMeetings(prev => prev.map(m => m.id === id ? { ...m, ...patch } : m).sort((a, b) => new Date(a.scheduled_at) - new Date(b.scheduled_at)));
    let error;
    try { ({ error } = await supabase.from('advisor_meetings').update(patch).eq('id', id).eq('advisor_id', advisorId)); } catch (err) { error = err; }
    requestIdRef.current++;
    if (error) { setMeetings(prev => prev.map(m => m.id === id ? before : m)); toast(error.code === '23P01' ? 'כבר יש פגישה בשעה הזו' : 'שגיאה בעדכון הפגישה', 'error'); return false; }
    toast('הפגישה עודכנה', 'success');
    if (needsConfirmation) notifyMeetingInstant(id);
    return true;
  }

  // Lets the advisor mark a meeting confirmed/declined directly — e.g. the client
  // confirmed by phone/WhatsApp instead of tapping the in-app banner. Same RLS path
  // as a normal edit (advisor_id-scoped), no client action required.
  async function setMeetingSummary(id, summary, decisions) {
    const { error } = await supabase.from('advisor_meetings').update({ summary: summary || null, decisions: decisions || null }).eq('id', id).eq('advisor_id', advisorId);
    if (error) { toast('שגיאה בשמירת הסיכום', 'error'); return false; }
    setMeetings(prev => prev.map(m => m.id === id ? { ...m, summary: summary || null, decisions: decisions || null } : m));
    toast('סיכום הפגישה נשמר', 'success');
    return true;
  }

  async function respondMeeting(id, status) {
    const before = meetings.find(m => m.id === id);
    setMeetings(prev => prev.map(m => m.id === id ? { ...m, status } : m));
    const { error } = await supabase.from('advisor_meetings').update({ status }).eq('id', id).eq('advisor_id', advisorId);
    if (error) { setMeetings(prev => prev.map(m => m.id === id ? before : m)); toast('שגיאה בעדכון הפגישה', 'error'); return false; }
    toast(status === 'confirmed' ? 'הפגישה סומנה כמאושרת' : 'הפגישה סומנה כנדחתה', 'success');
    if (status === 'confirmed' && before?.requested_by_client) notifyMeetingInstant(id, 'confirmed');
    return true;
  }

  async function deleteMeeting(id) {
    const removed = meetings.find(m => m.id === id);
    if (!removed) return;
    const { data: linked, error: linkError } = await supabase.from('advisor_tasks').select('id').eq('advisor_id', advisorId).eq('client_id', clientId).eq('meeting_id', id);
    if (linkError) { toast('לא ניתן לבדוק את משימות הפגישה כרגע. הפגישה לא נמחקה.', 'error'); return; }
    const { error } = await supabase.from('advisor_meetings').delete().eq('id', id).eq('advisor_id', advisorId).eq('client_id', clientId);
    if (error) { toast('שגיאה במחיקה', 'error'); return; }
    setMeetings(prev => prev.filter(m => m.id !== id));
    setTasks(prev => prev.map(t => t.meeting_id === id ? { ...t, meeting_id: null } : t));
    async function restoreLinks() {
      if (!linked?.length) return;
      const { data, error } = await supabase.from('advisor_tasks').update({ meeting_id: id }).eq('advisor_id', advisorId).eq('client_id', clientId).in('id', linked.map(t => t.id)).is('meeting_id', null).select('id');
      if (error) { toast('הפגישה שוחזרה, אך שיוך משימות ההמשך נכשל', 'error', { label: 'נסה שוב', onClick: restoreLinks }); return; }
      const restored = new Set((data || []).map(t => t.id));
      setTasks(prev => prev.map(t => restored.has(t.id) ? { ...t, meeting_id: id } : t));
    }
    async function restore() {
      const { data, error } = await supabase.from('advisor_meetings').insert({ id: removed.id, advisor_id: advisorId, client_id: clientId, scheduled_at: removed.scheduled_at, notes: removed.notes, for_client: removed.for_client, status: removed.status || 'pending', requested_by_client: !!removed.requested_by_client, summary: removed.summary, decisions: removed.decisions, decline_note: removed.decline_note, created_at: removed.created_at }).select().single();
      if (error) { toast('לא ניתן לשחזר את הפגישה כרגע', 'error', { label: 'נסה שוב', onClick: restore }); return; }
      setMeetings(prev => [...prev.filter(m => m.id !== id), data].sort((a, b) => new Date(a.scheduled_at) - new Date(b.scheduled_at)));
      await restoreLinks();
      if (activeRef.current) onRestore?.();
    }
    toast('הפגישה נמחקה', 'success', { label: 'בטל', onClick: restore });
  }

  return { tasks, meetings, loading, error, reload, addTask, addTasks, editTask, toggleTask, deleteTask, addMeeting, editMeeting, deleteMeeting, respondMeeting, setMeetingSummary };
}
