import { useEffect, useRef, useState } from 'react';
import Button from '../components/Button.jsx';
import { suggestTasksFromSummary } from './useClientCrm.js';
import { toast } from '../toast.js';
import styles from './Crm.module.css';

export default function MeetingSummary({ meeting, tasks, onSave, onAddTasks, onDirtyChange, onChange }) {
  const followRef = useRef(null);
  const textDirty = useRef(false);
  const [summary, setSummary] = useState(meeting.summary || '');
  const [decisions, setDecisions] = useState(meeting.decisions || '');
  const [titles, setTitles] = useState('');
  const [due, setDue] = useState('');
  const [responsible, setResponsible] = useState('client');
  const [kind, setKind] = useState('action');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (textDirty.current) return;
    setSummary(meeting.summary || '');
    setDecisions(meeting.decisions || '');
  }, [meeting.summary, meeting.decisions]);
  const changed = summary !== (meeting.summary || '') || decisions !== (meeting.decisions || '');
  const dirty = changed || !!titles.trim() || busy;
  useEffect(() => { onDirtyChange(meeting.id, dirty); }, [meeting.id, dirty, onDirtyChange]);
  useEffect(() => { if (titles.trim() && followRef.current) followRef.current.open = true; }, [titles]);
  async function save() {
    setBusy(true);
    try {
      const ok = await onSave(meeting.id, summary.trim(), decisions.trim());
      if (ok) { textDirty.current = false; setSummary(summary.trim()); setDecisions(decisions.trim()); onChange(); }
      return !!ok;
    } finally { setBusy(false); }
  }
  const flush = useRef(null);
  flush.current = changed ? save : null;
  useEffect(() => {
    const beforeNavigate = event => { if (flush.current) event.detail.pending.push(flush.current()); };
    window.addEventListener('budget:before-navigate', beforeNavigate);
    return () => window.removeEventListener('budget:before-navigate', beforeNavigate);
  }, []);
  async function suggest() {
    setBusy(true);
    try {
      const suggested = await suggestTasksFromSummary([summary, decisions].filter(Boolean).join('\n'));
      if (suggested) setTitles(suggested.join('\n'));
      else toast('לא התקבלו הצעות. אפשר לכתוב משימות המשך כאן.', 'info');
    } finally { setBusy(false); }
  }
  async function add() {
    setBusy(true);
    try {
      if (await onAddTasks(titles, due, { responsible, task_kind: kind, meeting_id: meeting.id })) {
        setTitles(''); setDue(''); onChange();
      }
    } finally { setBusy(false); }
  }
  return <details className={styles.summaryBlock}><summary>{meeting.summary?.trim() ? 'סיכום פגישה שמור, החלטות והמשך עבודה' : 'סיכום, החלטות והמשך עבודה'}</summary>
    <label className={styles.fieldLabel}>סיכום פגישה<textarea disabled={busy} className={styles.textarea} aria-label="סיכום פגישה" value={summary} onChange={e => { textDirty.current = true; setSummary(e.target.value); }} /></label>
    <label className={styles.fieldLabel}>החלטות שהתקבלו<textarea disabled={busy} className={styles.textarea} aria-label="החלטות שהתקבלו" value={decisions} onChange={e => { textDirty.current = true; setDecisions(e.target.value); }} /></label>
    <p className={styles.meta}>הסיכום מוצג ללקוח בהתאם להרשאת הפגישה. ההחלטות נשמרות בתיק הפגישה.</p>
    <div className={styles.workflowActions}><Button disabled={!changed || busy} onClick={save}>שמור סיכום והחלטות</Button><Button variant="ghost" disabled={!summary.trim() || busy} onClick={suggest}>הצע משימות המשך</Button></div>
    <details ref={followRef} className={styles.followup}>
      <summary>משימות המשך מהפגישה ({tasks.length})</summary>
      {tasks.map(t => <p key={t.id} className={styles.meta}>{t.done ? '✓ ' : ''}{t.title} · {t.responsible === 'client' ? 'באחריות הלקוח' : 'באחריות היועץ'}</p>)}
      <label className={styles.fieldLabel}>משימות חדשות<textarea disabled={busy} className={styles.textarea} aria-label="משימות המשך" placeholder="כל משימה בשורה נפרדת" value={titles} onChange={e => setTitles(e.target.value)} /></label>
      <div className={styles.workflowActions}>
        <label className={styles.fieldLabel}>תאריך יעד<input disabled={busy} className={styles.input} aria-label="תאריך יעד להמשך" type="date" value={due} onChange={e => setDue(e.target.value)} /></label>
        <label className={styles.fieldLabel}>אחראי<select disabled={busy} className={styles.input} aria-label="אחראי למשימות ההמשך" value={responsible} onChange={e => setResponsible(e.target.value)}><option value="advisor">היועץ</option><option value="client">הלקוח</option></select></label>
        <label className={styles.fieldLabel}>סוג<select disabled={busy} className={styles.input} aria-label="סוג משימות ההמשך" value={kind} onChange={e => setKind(e.target.value)}><option value="action">פעולה</option><option value="document">מסמך שממתינים לו</option></select></label>
      </div>
      <Button disabled={!titles.trim() || busy} onClick={add}>הוסף משימות המשך</Button>
    </details>
  </details>;
}
