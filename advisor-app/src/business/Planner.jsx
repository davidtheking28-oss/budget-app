import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { mergeDoc, saveDoc } from './mergeDoc.js';
import { supabase } from '../supabaseClient.js';
import Modal from './Modal.jsx';
import Skeleton from '../components/Skeleton.jsx';
import ErrorState from '../components/ErrorState.jsx';
import business from './Business.module.css';
import styles from './Planner.module.css';
import { meetingStatusLabel } from './journeyMath.js';
import { notifyMeetingInstant } from '../crm/useClientCrm.js';
import { meetingEvents } from './plannerMeetings.js';
import { respondToMeeting } from './meetingResponse.js';
import { toast } from '../toast.js';

const TABLE = 'advisor_biz_records';
const KIND = 'planner';
const HH = 48;
const BLOCK_NAME = 'חסום לפגישות';
const DAY_NAMES = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת'];
const CATS = [
  { key: 'biz', label: 'בניית העסק' },
  { key: 'client', label: 'לקוחות' },
  { key: 'mkt', label: 'שיווק' },
  { key: 'cap', label: 'שוק ההון' },
  { key: 'ev', label: 'אירוע / אישי' },
  { key: 'rest', label: 'מנוחה' }
];
const EMPTY = { events: {}, notes: {} };
const DEFAULT_AVAILABILITY = { auto: false, days: { 0: { on: true, s: '09:00', e: '18:00' }, 1: { on: true, s: '09:00', e: '18:00' }, 2: { on: true, s: '09:00', e: '18:00' }, 3: { on: true, s: '09:00', e: '18:00' }, 4: { on: true, s: '09:00', e: '18:00' }, 5: { on: true, s: '09:00', e: '15:00' }, 6: { on: false, s: '09:00', e: '18:00' } } };

const pad = n => String(n).padStart(2, '0');
const isoOf = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const fromIso = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const mins = t => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };
const hhmm = m => `${pad(Math.floor(m / 60))}:${pad(m % 60)}`;
const weekStartOf = d => { const x = new Date(d.getFullYear(), d.getMonth(), d.getDate()); x.setDate(x.getDate() - x.getDay()); return x; };
const addDays = (d, n) => { const x = new Date(d.getFullYear(), d.getMonth(), d.getDate()); x.setDate(x.getDate() + n); return x; };
const shortDate = d => `${d.getDate()}.${d.getMonth() + 1}`;
const longDate = d => d.toLocaleDateString('he-IL', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
const timeOptions = () => Array.from({ length: 49 }, (_, i) => hhmm(i * 30));

function layoutDay(items) {
  const sorted = [...items].sort((a, b) => a.s - b.s || b.e - a.e);
  const groups = [];
  let current = null;
  let end = -1;
  for (const it of sorted) {
    if (!current || it.s >= end) { current = []; groups.push(current); end = -1; }
    current.push(it);
    end = Math.max(end, it.e);
  }
  for (const group of groups) {
    const cols = [];
    for (const it of group) {
      let c = 0;
      while (cols[c] !== undefined && cols[c] > it.s) c++;
      cols[c] = it.e;
      it.col = c;
    }
    for (const it of group) it.cols = cols.length;
  }
  return sorted;
}

function EventModal({ draft, clients, onClose, onSave, onDelete }) {
  const [form, setForm] = useState(draft);
  const [error, setError] = useState('');
  const times = useMemo(timeOptions, []);
  const duration = mins(form.e) - mins(form.s);
  const set = key => e => setForm(prev => ({ ...prev, [key]: e.target.value }));
  const [saving, setSaving] = useState(false);

  async function submit(e) {
    e.preventDefault();
    if (!form.date) { setError('בחר תאריך.'); return; }
    if (form.client) {
      setSaving(true);
      await onSave(form);
      setSaving(false);
      return;
    }
    if (mins(form.e) <= mins(form.s)) { setError('שעת הסיום צריכה להיות אחרי שעת ההתחלה.'); return; }
    onSave({ ...form, n: form.n.trim() || CATS.find(c => c.key === form.t).label });
  }

  return (
    <Modal title={draft.id ? 'עריכת אירוע' : 'אירוע חדש'} onClose={onClose}>
      <form className={business.formGrid} onSubmit={submit}>
        {!draft.id && clients.length > 0 && <label className={business.fieldLabel}>פגישה עם לקוח<select className={business.select} value={form.client || ''} onChange={set('client')}><option value="">ללא לקוח (אירוע רגיל)</option>{clients.map(c => <option key={c.client_id} value={c.client_id}>{c.name || c.client_email}</option>)}</select></label>}
        {form.client ? <p className={business.note}>הפגישה תופיע אצל הלקוח לאישור ותיספר בתהליך שלו. משכה שעה.</p> : <>
        <label className={business.fieldLabel}>כותרת<input className={business.input} value={form.n} maxLength={60} onChange={set('n')} /></label>
        <div className={business.fieldLabel} role="group" aria-label="קטגוריה">קטגוריה
          <div className={business.pills + ' ' + styles.categories}>
            {CATS.map(c => <button key={c.key} type="button" className={(form.t === c.key ? business.pillOn + ' ' + styles.categorySelected : business.pill) + ' ' + styles['cat_' + c.key]} aria-pressed={form.t === c.key} onClick={() => setForm(prev => ({ ...prev, t: c.key }))}>{c.label}</button>)}
          </div>
        </div>
        </>}
        <label className={business.fieldLabel}>תאריך<input className={business.input} type="date" value={form.date} onChange={set('date')} /></label>
        <div className={business.formRow}>
          <label className={business.fieldLabel}>התחלה
            <select className={business.select + ' ' + styles.timeSelect} value={form.s} onChange={e => { const s = e.target.value; setForm(prev => { const dur = mins(prev.e) - mins(prev.s); return { ...prev, s, e: hhmm(Math.min(1440, mins(s) + (dur > 0 ? dur : 60))) }; }); }}>{times.slice(0, 48).map(t => <option key={t} value={t}>{t}</option>)}</select>
          </label>
          {!form.client && <label className={business.fieldLabel}>סיום
            <select className={business.select + ' ' + styles.timeSelect} value={form.e} onChange={set('e')}>{times.slice(1).map(t => <option key={t} value={t}>{t}</option>)}</select>
          </label>}
        </div>
        {!form.client && duration > 0 && <p className={styles.duration}>משך האירוע: {duration >= 60 ? `${duration < 120 ? 'שעה' : `${Math.floor(duration / 60)} שעות`}${duration % 60 ? ` ו־${duration % 60} דקות` : ''}` : `${duration} דקות`}</p>}
        {!form.client && <label className={business.fieldLabel}>הערה<textarea className={business.input + ' ' + styles.eventNote} rows={2} value={form.o} maxLength={120} onChange={set('o')} /></label>}
        {error && <p className={business.fieldError} role="alert">{error}</p>}
        <div className={business.formActions}>
          <button type="submit" className={business.btn} disabled={saving}>{saving ? 'שומר…' : 'שמירה'}</button>
          <button type="button" className={business.btnGhost} onClick={onClose}>ביטול</button>
          {draft.id && <button type="button" className={business.btnGhost + ' ' + styles.deleteEvent} onClick={() => onDelete(draft)}>מחיקה</button>}
        </div>
      </form>
    </Modal>
  );
}

function AvailabilityModal({ availability, initial, onChange, onBlock, onClose }) {
  const times = useMemo(timeOptions, []);
  const [block, setBlock] = useState(initial);
  const [error, setError] = useState('');
  function submitBlock(e) {
    e.preventDefault();
    if (!block.date) { setError('בחר תאריך.'); return; }
    if (mins(block.e) <= mins(block.s)) { setError('שעת הסיום צריכה להיות אחרי שעת ההתחלה.'); return; }
    onBlock(block);
  }
  const current = availability || DEFAULT_AVAILABILITY;
  const day = i => current.days?.[i] || DEFAULT_AVAILABILITY.days[i];
  const setDay = (i, patch) => onChange({ ...current, days: { ...DEFAULT_AVAILABILITY.days, ...current.days, [i]: { ...day(i), ...patch } } });
  return (
    <Modal title="זמינות ללקוחות" onClose={onClose}>
      <h4 className={styles.availabilityTitle}>שעות קבועות בכל שבוע</h4>
      <p className={business.note}>לקוחות יכולים לקבוע פגישה של שעה בשעות המסומנות כאן. כל אירוע ביומן חוסם את השעות שלו ללקוחות, וגם פגישה שכבר נקבעה.</p>
      <label className={styles.autoConfirm}>
        <input type="checkbox" checked={!!current.auto} onChange={e => { if (e.target.checked) { try { if (typeof Notification !== 'undefined' && Notification.permission === 'default') Notification.requestPermission(); } catch { /* notifications unsupported */ } } onChange({ ...current, days: { ...DEFAULT_AVAILABILITY.days, ...current.days }, auto: e.target.checked }); }} />
        <span>פגישה שלקוח קובע נקבעת מיד, בלי לחכות לאישור שלי (תקפוץ לי התראה)</span>
      </label>
      <div className={styles.availabilityDays}>
        {DAY_NAMES.map((name, i) => {
          const d = day(i);
          return (
            <div key={i} className={styles.availabilityRow}>
              <label className={styles.availabilityDay}><input type="checkbox" checked={!!d.on} onChange={e => setDay(i, { on: e.target.checked })} /><span>{name}</span></label>
              <select className={business.select + ' ' + styles.timeSelect} aria-label={`התחלה, יום ${name}`} disabled={!d.on} value={d.s} onChange={e => { const s = e.target.value; setDay(i, { s, e: mins(d.e) < mins(s) + 60 ? hhmm(Math.min(1440, mins(s) + 60)) : d.e }); }}>{times.slice(0, 47).map(t => <option key={t} value={t}>{t}</option>)}</select>
              <span aria-hidden="true">–</span>
              <select className={business.select + ' ' + styles.timeSelect} aria-label={`סיום, יום ${name}`} disabled={!d.on} value={d.e} onChange={e => setDay(i, { e: e.target.value })}>{times.slice(2).map(t => <option key={t} value={t}>{t}</option>)}</select>
            </div>
          );
        })}
      </div>
      <form className={business.formGrid + ' ' + styles.blockSection} onSubmit={submitBlock}>
        <h4 className={styles.availabilityTitle}>חסימה בתאריך מסוים</h4>
        <label className={business.fieldLabel}>תאריך<input className={business.input} type="date" value={block.date} onChange={e => setBlock({ ...block, date: e.target.value })} /></label>
        <div className={business.formRow}>
          <label className={business.fieldLabel}>משעה<select className={business.select + ' ' + styles.timeSelect} value={block.s} onChange={e => setBlock({ ...block, s: e.target.value })}>{times.slice(0, 48).map(t => <option key={t} value={t}>{t}</option>)}</select></label>
          <label className={business.fieldLabel}>עד שעה<select className={business.select + ' ' + styles.timeSelect} value={block.e} onChange={e => setBlock({ ...block, e: e.target.value })}>{times.slice(1).map(t => <option key={t} value={t}>{t}</option>)}</select></label>
        </div>
        {error && <p className={business.fieldError} role="alert">{error}</p>}
        <div><button type="submit" className={business.btn}>חסימה</button></div>
      </form>
    </Modal>
  );
}

export default function Planner({ advisorId }) {
  const [data, setData] = useState(undefined);
  const [error, setError] = useState(false);
  const [saveStatus, setSaveStatus] = useState('');
  const [view, setView] = useState(() => (window.innerWidth < 700 ? 'day' : 'week'));
  const [cursor, setCursor] = useState(() => new Date());
  const [draft, setDraft] = useState(null);
  const [availabilityOpen, setAvailabilityOpen] = useState(false);
  const [meetings, setMeetings] = useState([]);
  const [meetingError, setMeetingError] = useState(false);
  const [clients, setClients] = useState([]);
  const refreshMeetings = useRef(() => {});
  const [selectedMeeting, setSelectedMeeting] = useState(null);
  const [responding, setResponding] = useState(false);
  const [now, setNow] = useState(() => new Date());
  const recordId = useRef(null);
  const latest = useRef(EMPTY);
  const base = useRef(EMPTY);
  const saveTimer = useRef(null);
  const saveChain = useRef(Promise.resolve());

  const load = useCallback(async () => {
    if (!advisorId) return;
    setError(false);
    const { data: rows, error: err } = await supabase.from(TABLE).select('id,data').eq('advisor_id', advisorId).eq('kind', KIND).order('created_at', { ascending: true }).limit(1);
    if (err) { setError(true); return; }
    recordId.current = rows?.[0]?.id || null;
    const stored = rows?.[0]?.data;
    const next = { events: stored?.events || {}, notes: stored?.notes || {}, ...(stored?.availability ? { availability: stored.availability } : {}) };
    latest.current = next;
    base.current = next;
    setData(next);
  }, [advisorId]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => { const t = setInterval(() => setNow(new Date()), 60000); return () => clearInterval(t); }, []);

  const persist = useCallback(async () => {
    const payload = latest.current;
    try {
      if (recordId.current) {
        const merged = await saveDoc(supabase, TABLE, advisorId, recordId.current, base.current, payload);
        if (!merged) return false;
        base.current = merged;
        latest.current = mergeDoc(payload, latest.current, merged);
        setData(latest.current);
        return true;
      }
      const { data: row, error: err } = await supabase.from(TABLE).insert({ advisor_id: advisorId, kind: KIND, period: null, data: payload }).select().single();
      if (err) return false;
      recordId.current = row.id;
      base.current = payload;
      return true;
    } catch {
      return false;
    }
  }, [advisorId]);

  const commit = useCallback((next, delay = 0) => {
    latest.current = next;
    setData(next);
    setSaveStatus('saving');
    clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => {
      saveTimer.current = null;
      saveChain.current = saveChain.current.then(async () => { const saved = await persist(); setSaveStatus(saved ? 'saved' : 'error'); });
    }, delay);
  }, [persist]);

  useEffect(() => () => {
    if (!saveTimer.current) return;
    clearTimeout(saveTimer.current);
    saveChain.current = saveChain.current.then(persist);
  }, [persist]);

  useEffect(() => {
    if (!advisorId) return;
    let alive = true, request = 0;
    const refresh = async () => {
      const current = ++request;
      try {
        const [appointments, links, deals] = await Promise.all([
          supabase.from('advisor_meetings').select('id,client_id,scheduled_at,status,for_client,notes,requested_by_client').eq('advisor_id', advisorId),
          supabase.from('advisor_clients').select('id,client_id,name,client_email,status').eq('advisor_id', advisorId),
          supabase.from('advisor_client_deals').select('link_id,journey').eq('advisor_id', advisorId)
        ]);
        if (!alive || current !== request) return;
        if (appointments.error || links.error || deals.error) { setMeetingError(true); return; }
        setClients((links.data || []).filter(c => c.client_id && c.status === 'active'));
        setMeetings(meetingEvents(appointments.data || [], links.data || [], new Date(), deals.data || []));
        setMeetingError(false);
      } catch { if (alive && current === request) setMeetingError(true); }
    };
    refreshMeetings.current = refresh;
    refresh();
    const onFocus = () => { if (!document.hidden) refresh(); };
    const timer = window.setInterval(onFocus, 15000);
    window.addEventListener('focus', onFocus);
    window.addEventListener('online', onFocus);
    return () => { alive = false; window.clearInterval(timer); window.removeEventListener('focus', onFocus); window.removeEventListener('online', onFocus); };
  }, [advisorId]);

  const navState = useRef(null);
  navState.current = saveStatus;
  useEffect(() => {
    const ask = e => {
      if (navState.current === 'error') e.detail.pending.push(Promise.resolve(window.confirm('השינויים האחרונים ביומן לא נשמרו. לעבור בלי לשמור?')));
    };
    window.addEventListener('budget:before-navigate', ask);
    return () => window.removeEventListener('budget:before-navigate', ask);
  }, []);

  const clientBooking = (date, s, e) => meetings.find(m => m.byClient && m.date === date && mins(m.s) < mins(e) && (mins(m.s) + 60) > mins(s));

  const calendarEvents = useMemo(() => {
    const events = Object.fromEntries(Object.entries(data?.events || {}).map(([date, items]) => [date, [...items]]));
    for (const meeting of meetings) events[meeting.date] = [...(events[meeting.date] || []), meeting];
    return events;
  }, [data, meetings]);

  const weekStart = weekStartOf(cursor);
  const columns = useMemo(() => (view === 'day' ? [cursor] : Array.from({ length: 7 }, (_, i) => addDays(weekStartOf(cursor), i))), [view, cursor]);
  const todayIso = isoOf(now);
  const selectedIso = isoOf(cursor);

  const layout = useMemo(() => {
    if (!data) return null;
    let minS = 420;
    let maxE = 1320;
    const perDay = columns.map(d => {
      const items = (calendarEvents[isoOf(d)] || []).map(ev => ({ ev, s: mins(ev.s), e: mins(ev.e) }));
      for (const it of items) { minS = Math.min(minS, it.s); maxE = Math.max(maxE, it.e); }
      return { d, items };
    });
    const sH = Math.max(0, Math.floor(minS / 60));
    const eH = Math.min(24, Math.ceil(maxE / 60));
    return { sH, eH, perDay: perDay.map(p => ({ d: p.d, items: layoutDay(p.items) })) };
  }, [data, columns, calendarEvents]);

  async function answerMeeting(status) {
    const target = selectedMeeting;
    setResponding(true);
    const ok = await respondToMeeting(advisorId, target.meetingId, status);
    setResponding(false);
    if (!ok) return;
    setMeetings(prev => status === 'declined' ? prev.filter(m => m.meetingId !== target.meetingId) : prev.map(m => m.meetingId === target.meetingId ? { ...m, status, statusLabel: meetingStatusLabel(status) } : m));
    setSelectedMeeting(null);
  }

  function openNew(date, start) {
    const s = Math.max(0, Math.min(1380, start));
    setDraft({ id: null, date: isoOf(date), s: hhmm(s), e: hhmm(Math.min(1440, s + 60)), t: 'biz', n: '', o: '' });
  }

  function nextFree() {
    let start = 540;
    for (const ev of calendarEvents[selectedIso] || []) { const e = mins(ev.e); if (e > start && e <= 1320) start = e; }
    return start;
  }

  function openAdd() {
    openNew(cursor, nextFree());
  }

  function slotClick(e, date) {
    const r = e.currentTarget.getBoundingClientRect();
    openNew(date, Math.floor((layout.sH * 60 + ((e.clientY - r.top) / HH) * 60) / 30) * 30);
  }

  async function saveEvent(form) {
    if (form.client) {
      const { data: meeting, error: err } = await supabase.from('advisor_meetings').insert({ advisor_id: advisorId, client_id: form.client, scheduled_at: new Date(form.date + 'T' + form.s + ':00').toISOString(), for_client: true }).select().single();
      if (err) { toast(err.code === '23P01' ? 'כבר יש פגישה בשעה הזו' : 'שגיאה בקביעת הפגישה', 'error'); return; }
      notifyMeetingInstant(meeting.id);
      await refreshMeetings.current();
      toast('הפגישה נקבעה', 'success');
      setDraft(null);
      setCursor(fromIso(form.date));
      return;
    }
    const events = { ...data.events };
    const { date, ...rest } = form;
    const moved = !(events[date] || []).some(x => x.s === form.s && x.e === form.e);
    const booked = moved && clientBooking(date, form.s, form.e);
    if (booked) { toast(`יש פגישה שלקוח קבע בשעה ${booked.s}. בחר שעה אחרת, או בטל קודם את הפגישה`, 'error'); return false; }
    if (form.id) {
      for (const k of Object.keys(events)) if (events[k].some(x => x.id === form.id)) events[k] = events[k].filter(x => x.id !== form.id);
    }
    const ev = { ...rest, id: form.id || newId() };
    events[date] = [...(events[date] || []), ev].sort((a, b) => mins(a.s) - mins(b.s));
    for (const k of Object.keys(events)) if (!events[k].length) delete events[k];
    commit({ ...data, events });
    setDraft(null);
    setCursor(fromIso(date));
    return true;
  }

  function deleteEvent(form) {
    const events = { ...data.events };
    for (const k of Object.keys(events)) events[k] = events[k].filter(x => x.id !== form.id);
    for (const k of Object.keys(events)) if (!events[k].length) delete events[k];
    commit({ ...data, events });
    setDraft(null);

  }

  async function blockHours({ date, s, e }) {
    if (!await saveEvent({ id: null, date, s, e, t: 'rest', n: BLOCK_NAME, o: '' })) return;
    setAvailabilityOpen(false);
    await new Promise(resolve => setTimeout(resolve, 0));
    await saveChain.current;
    if (navState.current !== 'error') toast('השעות נחסמו ללקוחות', 'success');
  }

  function copyWeek() {
    const events = { ...data.events };
    let skipped = 0;
    for (let i = 0; i < 7; i++) {
      const list = data.events[isoOf(addDays(weekStart, i))] || [];
      if (!list.length) continue;
      const target = isoOf(addDays(weekStart, i + 7));
      const existing = data.events[target] || [];
      const same = x => JSON.stringify({ ...x, id: null, done: null });
      const taken = new Set(existing.map(same));
      const fresh = list.filter(x => !taken.has(same(x)));
      const free = fresh.filter(x => !clientBooking(target, x.s, x.e));
      skipped += fresh.length - free.length;
      events[target] = [...existing, ...free.map(x => ({ ...x, id: newId() }))];
    }
    if (skipped) toast(skipped === 1 ? 'אירוע אחד לא הועתק, כי לקוח קבע פגישה באותה שעה' : `${skipped} אירועים לא הועתקו, כי לקוחות קבעו פגישות באותן שעות`, 'info');
    commit({ ...data, events });
    setCursor(addDays(weekStart, 7));

  }

  if (error) return <ErrorState onRetry={load} />;
  if (!data) return <Skeleton height="420px" radius="18px" />;

  const step = view === 'day' ? 1 : 7;
  const monthOf = d => d.toLocaleDateString('he-IL', { month: 'long' });
  const first = columns[0];
  const last = columns[columns.length - 1];
  const title = view === 'day' ? longDate(cursor) : first.getMonth() === last.getMonth()
    ? `${first.getDate()}–${last.getDate()} ב${monthOf(last)} ${last.getFullYear()}`
    : `${first.getDate()} ב${monthOf(first)} – ${last.getDate()} ב${monthOf(last)} ${last.getFullYear()}`;
  const bodyH = (layout.eH - layout.sH) * HH;
  const nowM = now.getHours() * 60 + now.getMinutes();
  const totals = CATS.map(c => {
    const total = columns.reduce((sum, d) => sum + (calendarEvents[isoOf(d)] || []).filter(x => x.t === c.key).reduce((s, x) => s + mins(x.e) - mins(x.s), 0), 0);
    return { ...c, hours: Math.round(total / 6) / 10 };
  }).filter(c => c.hours > 0);

  return (
    <div className={styles.workspace}>
      <section className={business.card + ' ' + styles.calendarCard}>
        {saveStatus && <div className={business.toolbar} role={saveStatus === 'error' ? 'alert' : 'status'}><span className={saveStatus === 'error' ? business.fieldError : business.note}>{saveStatus === 'error' ? 'השינויים ביומן לא נשמרו. הם עדיין מוצגים כאן — נסה לשמור שוב.' : saveStatus === 'saving' ? 'שומר את השינויים…' : 'כל השינויים נשמרו'}</span>{saveStatus === 'error' && <button type="button" className={business.btnGhost} onClick={() => commit(latest.current)}>נסה לשמור שוב</button>}</div>}
        <div className={styles.bar}>
          <div className={styles.barGroup + ' ' + business.periodPicker}>
            <button type="button" className={business.btnGhost} onClick={() => setCursor(new Date())}>היום</button>
            <button type="button" className={business.iconBtn} aria-label={view === 'day' ? 'היום הקודם' : 'השבוע הקודם'} onClick={() => setCursor(addDays(cursor, -step))}><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><polyline points="9,6 15,12 9,18" /></svg></button>
            <button type="button" className={business.iconBtn} aria-label={view === 'day' ? 'היום הבא' : 'השבוע הבא'} onClick={() => setCursor(addDays(cursor, step))}><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><polyline points="15,6 9,12 15,18" /></svg></button>
          </div>
          <h2 className={business.cardTitle + ' ' + styles.title}>{title}</h2>
          <div className={styles.barGroup}>
            <div className={business.segment} role="group" aria-label="תצוגה">
              <button type="button" className={view === 'day' ? business.segBtnOn : business.segBtn} aria-pressed={view === 'day'} onClick={() => setView('day')}>יום</button>
              <button type="button" className={view === 'week' ? business.segBtnOn : business.segBtn} aria-pressed={view === 'week'} onClick={() => setView('week')}>שבוע</button>
            </div>
            {view === 'week' && <button type="button" className={business.btnGhost} onClick={copyWeek}>העתק לשבוע הבא</button>}
            <button type="button" className={business.btnGhost} onClick={() => setAvailabilityOpen(true)}>זמינות ללקוחות</button>
            <button type="button" className={business.btn} onClick={openAdd}>+ אירוע חדש</button>
          </div>
        </div>

        {meetingError && <p className={business.fieldError} role="alert">לא ניתן לעדכן כרגע את פגישות הלקוחות. יתבצע ניסיון נוסף אוטומטית.</p>}
        <p className={business.note + ' ' + styles.calendarHint}>לחיצה על משבצת ריקה מוסיפה אירוע. לחיצה על אירוע פותחת אותו לעריכה. פגישה עם לקוח קובעים דרך ״אירוע חדש״ ובחירת לקוח; לשינוי המועד נכנסים לכרטיס הלקוח.</p>
        <div className={styles.scroll} tabIndex={0} role="region" aria-label="יומן שעות">
          <div className={view === 'week' ? styles.wide : undefined}>
            <div className={styles.head} style={{ '--n': columns.length }}>
              <div />
              {columns.map(d => (
                <button key={isoOf(d)} type="button" className={styles.dayHead + (d.getDay() >= 5 ? ' ' + styles.weekend : '') + (isoOf(d) === todayIso ? ' ' + styles.today : '') + (view === 'week' && isoOf(d) === selectedIso ? ' ' + styles.sel : '')} onClick={() => { setCursor(d); setView('day'); }} title={`יום ${DAY_NAMES[d.getDay()]} ${shortDate(d)}`}>
                  <small>{view === 'day' ? `יום ${DAY_NAMES[d.getDay()]}` : DAY_NAMES[d.getDay()]}</small>
                  <b>{d.getDate()}</b>
                </button>
              ))}
            </div>
            <div className={styles.body} style={{ '--n': columns.length }}>
              <div className={styles.gutter} style={{ height: bodyH }}>
                {Array.from({ length: layout.eH - layout.sH }, (_, i) => <span key={i} style={{ top: i === 0 ? 12 : i * HH }}>{pad(layout.sH + i)}:00</span>)}
              </div>
              {layout.perDay.map(({ d, items }) => (
                <div key={isoOf(d)} className={styles.col + (d.getDay() >= 5 ? ' ' + styles.weekend : '') + (isoOf(d) === todayIso ? ' ' + styles.currentDay : '')} style={{ height: bodyH, backgroundSize: `100% ${HH}px` }} onClick={e => { if (e.target === e.currentTarget || e.target.dataset.now) slotClick(e, d); }}>
                  {items.map(it => (
                    <button key={it.ev.id} type="button" aria-label={[it.ev.n, it.ev.statusLabel, `${it.ev.s}–${it.ev.e}`, CATS.find(c => c.key === it.ev.t)?.label].filter(Boolean).join(' · ')} title={`${it.ev.n} · ${it.ev.s}–${it.ev.e}`} className={styles.event + ' ' + styles['cat_' + it.ev.t]} style={{ top: ((it.s - layout.sH * 60) / 60) * HH, height: Math.max(22, ((it.e - it.s) / 60) * HH - 2), insetInlineStart: `calc(${it.col} * 100% / ${it.cols} + 2px)`, width: `calc(100% / ${it.cols} - 4px)` }} onClick={() => it.ev.meetingId ? setSelectedMeeting(it.ev) : setDraft({ ...it.ev, date: isoOf(d) })}>
                      <span className={styles.evTitle}>{it.ev.n}</span>
                      {it.ev.meetingId && <span className={styles.evTitle}>{it.ev.statusLabel}</span>}
                      {it.e - it.s >= 45 && <span className={styles.evTime}>{it.ev.s}–{it.ev.e}</span>}
                    </button>
                  ))}
                  {isoOf(d) === todayIso && nowM >= layout.sH * 60 && nowM <= layout.eH * 60 && <div className={styles.now} data-now="1" style={{ top: ((nowM - layout.sH * 60) / 60) * HH }} />}
                </div>
              ))}
            </div>
          </div>
        </div>

        {totals.length > 0 && (
          <div className={styles.totals}>
            {totals.map(c => <span key={c.key} className={business.tag + ' ' + styles['cat_' + c.key]}>{c.label} {c.hours} שעות</span>)}
          </div>
        )}
      </section>

      {availabilityOpen && <AvailabilityModal availability={data.availability} initial={{ date: selectedIso, s: hhmm(nextFree()), e: hhmm(Math.min(1440, nextFree() + 60)) }} onChange={availability => commit({ ...data, availability }, 600)} onBlock={blockHours} onClose={() => setAvailabilityOpen(false)} />}
      {selectedMeeting && <Modal title={selectedMeeting.n} onClose={() => setSelectedMeeting(null)}>
        <div className={business.formGrid}>
          <p className={business.note}>{longDate(fromIso(selectedMeeting.date))} · {selectedMeeting.s}–{selectedMeeting.e}</p>
          <strong>{meetingStatusLabel(selectedMeeting.status)}</strong>
          {selectedMeeting.o && <p className={business.note}>{selectedMeeting.o}</p>}
          <p className={business.note}>הפגישה מסונכרנת עם כרטיס הלקוח. שינוי מועד או ביטול נעשים בכרטיס הלקוח ומתעדכנים גם כאן. משבצת התצוגה היא שעה.</p>
          <div className={business.formActions + ' ' + styles.meetingActions}>
            {selectedMeeting.status === 'pending_advisor' && <>
              <button type="button" className={business.btn} disabled={responding} onClick={() => answerMeeting('confirmed')}>{responding ? 'שומר…' : 'אישור הפגישה'}</button>
              <button type="button" className={business.btnGhost} disabled={responding} onClick={() => answerMeeting('declined')}>דחיית הפגישה</button>
            </>}
            <button type="button" className={business.btnGhost} onClick={() => setSelectedMeeting(null)}>סגירה</button>
          </div>
        </div>
      </Modal>}
      {draft && <EventModal draft={draft} clients={clients} onClose={() => setDraft(null)} onSave={saveEvent} onDelete={deleteEvent} />}
    </div>
  );
}
