import { Fragment, useRef, useState } from 'react';
import { useClientDeals } from './useClientDeals.js';
import { useAgreementSigns } from './useAgreementSigns.js';
import { num, percentLabel } from './bizMath.js';
import ClientCard from './ClientCard.jsx';
import AddClientModal from './AddClientModal.jsx';
import ClientJourney from './ClientJourney.jsx';
import Skeleton from '../components/Skeleton.jsx';
import ErrorState from '../components/ErrorState.jsx';
import { localISODate } from '../budget/monthUtils.js';
import styles from './Business.module.css';
import workspace from './ClientWorkspace.module.css';
import { meetingsOf, readJourney, journeyProgress, currentStage, nextMeeting, journeyAttention, meetingStatusLabel, meetingPosition, markHeld, undoHeld } from './journeyMath.js';
import { scheduleJourneyMeeting } from './journeyMeetings.js';
import { supabase } from '../supabaseClient.js';
import { toast } from '../toast.js';
import { listMotion } from '../motion.js';
import HeaderAction from './HeaderAction.jsx';

const PAYMENT_STATUSES = [
  { key: 'unpaid', label: 'לא שולם', tone: 'pillBad' },
  { key: 'partial', label: 'שולם חלקית', tone: 'pillWarn' },
  { key: 'paid', label: 'שילם', tone: 'pillGood' }
];
const SERVICE_STATUSES = [
  { key: 'active', label: 'פעיל', tone: 'pillGood' },
  { key: 'frozen', label: 'בהקפאה', tone: 'pillWarn' },
  { key: 'ended', label: 'סיים', tone: '' }
];
const PAYMENT_METHODS = ['העברה בנקאית', 'אשראי', 'ביט', 'צ׳ק', 'מזומן', 'תשלומים'];
const SOURCES = ['דף נחיתה', 'הודעות בפרטי', 'פה לאוזן · לקוח ישן', 'המלצה', 'אינסטגרם'];

function formatDay(iso) {
  if (!iso) return '—';
  const [y, m, d] = iso.slice(0, 10).split('-');
  return `${d}/${m}/${y}`;
}

function uploadAttention(c) {
  const items = [];
  if (c.overdueTasks) items.push(c.overdueTasks === 1 ? 'משימה אחת באיחור' : `${c.overdueTasks} משימות באיחור`);
  if (c.waitingDocuments) items.push(c.waitingDocuments === 1 ? 'מסמך אחד חסר' : `${c.waitingDocuments} מסמכים חסרים`);
  if (c.missingStatements) items.push(c.missingStatements === 1 ? 'חסר מסמך עו״ש/אשראי אחד' : `חסרים ${c.missingStatements} מסמכי עו״ש/אשראי`);
  if (c.hasFailedUpload) items.push('העלאת מסמכים נכשלה');
  if (c.hasDeclinedMeeting) items.push('פגישה נדחתה');
  return items;
}

export default function ClientsTable({ advisorId, clients, onOpen, onRemove }) {
  const { rows, loading, error, reload, saveDeal, saveContact, addManual } = useClientDeals(advisorId);
  const signs = useAgreementSigns(advisorId);
  const [adding, setAdding] = useState(false);
  const [expandedId, setExpandedId] = useState(null);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [sort, setSort] = useState({ key: null, dir: 1 });
  const [confirmingId, setConfirmingId] = useState(null);
  const [cardId, setCardId] = useState(null);
  const [journeyId, setJourneyId] = useState(null);
  const [attentionOnly, setAttentionOnly] = useState(false);
  const [meetingDraft, setMeetingDraft] = useState(null);
  const [savingMeeting, setSavingMeeting] = useState(false);
  const [meetingError, setMeetingError] = useState(false);
  const [marking, setMarking] = useState(null);
  const tableRef = useRef(null);

  if (error) return <ErrorState onRetry={reload} />;
  if (loading) return <Skeleton height="220px" radius="18px" />;

  const journeyRow = rows.find(r => r.id === journeyId);
  if (journeyRow) return <ClientJourney key={journeyRow.id} advisorId={advisorId} row={journeyRow} saveDeal={saveDeal} onBack={() => setJourneyId(null)} onOpenClient={r => onOpen(r)} />;
  const cardRow = rows.find(r => r.id === cardId);
  if (cardRow) return <ClientCard key={cardRow.id} row={cardRow} statuses={SERVICE_STATUSES} payments={PAYMENT_STATUSES} saveDeal={saveDeal} onBack={() => setCardId(null)} onEdit={() => { setCardId(null); setExpandedId(cardRow.id); setTimeout(() => document.querySelector(`input[data-name-of="${cardRow.id}"]`)?.focus(), 0); }} onRemove={() => { setCardId(null); onRemove(cardRow.id).then(reload); }} onOpenClient={() => onOpen(cardRow)} onOpenJourney={() => setJourneyId(cardRow.id)} />;

  const monthPrefix = localISODate().slice(0, 7);
  const statusOf = r => r.deal?.service_status || 'active';
  const payOf = r => r.deal?.payment_status || 'unpaid';
  const label = r => r.name || r.client_email;
  const sortValue = {
    name: r => (r.name || r.client_email || '').toLocaleLowerCase('he'),
    created_at: r => r.created_at || '',
    ends_at: r => r.deal?.ends_at || '9999',
    price: r => num(r.deal?.price),
    meeting: r => nextMeeting(r.deal?.journey)?.date || '9999'
  };
  const uploadsById = Object.fromEntries(clients.map(c => [c.id, uploadAttention(c)]));
  const attentionOf = r => [...(uploadsById[r.id] || []), ...journeyAttention(r.deal?.journey)];
  const needing = rows.filter(r => (!status || statusOf(r) === status) && attentionOf(r).length > 0);

  async function registerMeeting(r) {
    if (savingMeeting) return;
    if (r.nextAppointment) { setMeetingDraft(null); toast('כבר קיימת פגישה מתואמת ללקוח', 'error'); return; }
    if (!r.client_id) { toast('הלקוח עוד לא מחובר, אי אפשר לשתף איתו', 'error'); return; }
    setSavingMeeting(true);
    setMeetingError(false);
    try {
      const journey = meetingDraft.journey || readJourney(r.deal?.journey);
      const key = meetingsOf(journey).find(m => m.title === nextMeeting(journey).title).key;
      const next = await scheduleJourneyMeeting(advisorId, r.client_id, journey, key, meetingDraft.date, meetingDraft.time);
      if (!next) { setMeetingError(true); return; }
      setMeetingDraft(prev => ({ ...prev, journey: next }));
      if (await saveDeal(r, { journey: next })) { setMeetingDraft(null); toast('הפגישה נרשמה', 'success'); await reload(true); }
      else setMeetingError(true);
    } catch {
      setMeetingError(true);
    } finally {
      setSavingMeeting(false);
    }
  }

  async function answerPast(r, held) {
    const row = r.pastMeeting;
    setMarking(r.id);
    try {
      const { error: err } = await supabase.from('advisor_meetings').update({ status: held ? 'confirmed' : 'declined' }).eq('id', row.id).eq('advisor_id', advisorId);
      if (err) { toast('שגיאה בעדכון הפגישה', 'error'); return; }
      if (held) {
        const journey = readJourney(r.deal?.journey);
        const counted = Object.values(journey.meetings).some(m => m.done && m.meetingId === row.id);
        if (!counted && !(await saveDeal(r, { journey: markHeld(journey, row) }))) return;
      }
      await reload(true);
      toast(held ? 'הפגישה סומנה כהתקיימה' : 'הפגישה סומנה כלא התקיימה', 'success');
    } finally {
      setMarking(null);
    }
  }

  async function changeHeld(r, change) {
    setMarking(r.id);
    try {
      if (await saveDeal(r, { journey: change(r.deal?.journey) })) await reload(true);
    } finally {
      setMarking(null);
    }
  }

  const visible = (attentionOnly ? needing : rows)
    .filter(r => !status || statusOf(r) === status)
    .filter(r => !search.trim() || [r.name, r.client_email, r.phone].some(v => (v || '').includes(search.trim())))
    .sort((a, b) => {
      if (!sort.key) return 0;
      const av = sortValue[sort.key](a);
      const bv = sortValue[sort.key](b);
      return (av < bv ? -1 : av > bv ? 1 : 0) * sort.dir;
    });
  const activeCount = rows.filter(r => statusOf(r) === 'active').length;
  const newThisMonth = rows.filter(r => (r.created_at || '').startsWith(monthPrefix)).length;
  const endedCount = rows.filter(r => statusOf(r) === 'ended').length;

  const toggleSort = key => setSort(prev => prev.key === key ? { key, dir: -prev.dir } : { key, dir: 1 });
  const sortHead = (key, text) => (
    <th aria-sort={sort.key === key ? (sort.dir === 1 ? 'ascending' : 'descending') : 'none'}>
      <button type="button" className={styles.sortBtn} onClick={() => toggleSort(key)}>{text}<span className={styles.sortMark} aria-hidden="true">{sort.key === key ? (sort.dir === 1 ? '▲' : '▼') : '⇅'}</span></button>
    </th>
  );

  return (
    <div className={styles.stack}>
      <HeaderAction><button type="button" className={styles.btn} onClick={() => setAdding(true)}>+ לקוח חדש</button></HeaderAction>
      <div className={workspace.summary} role="group" aria-label="סיכום לקוחות">
        <span><strong>{activeCount}</strong> לקוחות פעילים</span>
        <span><strong>{newThisMonth}</strong> חדשים החודש</span>
        <span><strong>{endedCount}</strong> סיימו את התהליך</span>
      </div>
      <div className={workspace.filters}>
        <input className={styles.input} type="search" placeholder="חיפוש לפי שם, טלפון או אימייל..." aria-label="חיפוש לקוח" value={search} onChange={e => setSearch(e.target.value)} />
        <select className={styles.select} aria-label="סינון לפי סטטוס" value={status} onChange={e => setStatus(e.target.value)}>
          <option value="">כל הסטטוסים</option>
          {SERVICE_STATUSES.map(s => <option key={s.key} value={s.key}>{s.label}</option>)}
        </select>
        <button type="button" className={attentionOnly ? styles.pillOn : styles.pill} aria-pressed={attentionOnly} onClick={() => setAttentionOnly(v => !v)}>דורשים טיפול {needing.length}</button>
        <span className={workspace.resultCount} role="status">{visible.length} מתוך {rows.length} לקוחות</span>
      </div>
      <section className={workspace.roster} aria-label="רשימת לקוחות">
        {visible.length === 0 ? <div className={styles.emptyState}>
          <strong>{rows.length ? 'לא נמצאו לקוחות שמתאימים לחיפוש ולסינון' : 'עוד אין לקוחות ברשימה'}</strong>
          <p className={styles.note}>{rows.length ? 'נסה שם, טלפון או אימייל אחר, או נקה את הסינון.' : 'אפשר להתחיל בהוספת לקוח חדש.'}</p>
          {rows.length > 0 && <button type="button" className={styles.btnGhost} onClick={() => { setSearch(''); setStatus(''); setAttentionOnly(false); }}>נקה חיפוש וסינון</button>}
        </div> : (
          <div className={styles.tableWrap} ref={tableRef}>
            <table className={styles.table + ' ' + workspace.rosterTable}>
              <thead><tr>{sortHead('name', 'לקוח')}<th>מצב התהליך</th><th>השלב הבא</th>{sortHead('meeting', 'הפגישה הבאה')}<th><span className={styles.srOnly}>פרטים ועריכה</span></th></tr></thead>
              <tbody ref={listMotion}>
                {visible.map(r => {
                  const pay = PAYMENT_STATUSES.find(p => p.key === payOf(r));
                  const svc = SERVICE_STATUSES.find(s => s.key === statusOf(r));
                  const upcoming = nextMeeting(r.deal?.journey);
                  const attention = attentionOf(r);
                  const nextAction = attention[0] || upcoming?.title || currentStage(r.deal?.journey);
                  const progress = journeyProgress(r.deal?.journey);
                  const position = meetingPosition(r.deal?.journey);
                  const past = r.pastMeeting;
                  const appointment = r.nextAppointment;
                  const meetingDate = appointment ? localISODate(new Date(appointment.scheduled_at)) : upcoming?.date;
                  const meetingState = appointment ? (appointment.status === 'pending' && !appointment.for_client ? 'scheduled' : appointment.status) : upcoming?.status;
                  return (
                    <Fragment key={r.id}>
                      <tr className={workspace.overviewRow}>
                        <td>
                          <button type="button" className={workspace.clientName} title="פתח כרטיס לקוח" onClick={() => setCardId(r.id)}>
                            <span className={workspace.avatar} aria-hidden="true">{(r.name || r.client_email || '?').trim()[0]}</span>
                            <span className={workspace.identity}><strong><bdi>{r.name || r.client_email || 'ללא שם'}</bdi></strong>{(r.name || !r.client_email) && <span dir="ltr" title={r.client_email}>{r.client_email || 'לקוח ידני'}</span>}{signs.signedClientIds.has(r.client_id) && <b className={workspace.signedMark + (signs.unseenClientIds.has(r.client_id) ? ' ' + workspace.signedMarkNew : '')}>{signs.unseenClientIds.has(r.client_id) ? 'חתם · חדש' : 'חתם'}</b>}</span>
                          </button>
                        </td>
                        <td><div className={workspace.statusLine}><select className={styles.pillSelect + (svc.tone ? ' ' + styles[svc.tone] : '')} aria-label={'סטטוס לקוח: ' + label(r)} value={svc.key} onChange={e => saveDeal(r, { service_status: e.target.value })}>{SERVICE_STATUSES.map(s => <option key={s.key} value={s.key}>{s.label}</option>)}</select><div className={workspace.stage}>{position.number ? `פגישה ${position.number} מתוך ${position.total}` : currentStage(r.deal?.journey)}</div></div><div className={workspace.progressRow}><div className={styles.progress} title={`${progress.done} מתוך ${progress.total} שלבים`} role="progressbar" aria-label={'התקדמות הליווי: ' + label(r)} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress.rate * 100)}><div className={styles.progressFill} style={{ width: progress.rate * 100 + '%' }} /></div><span>{percentLabel(progress.rate)}</span></div><div className={workspace.quietActions}>{position.number && !past && <button type="button" className={workspace.quietAction} disabled={marking === r.id} aria-label={`סימון שהתקיימה, פגישה ${position.number}: ${label(r)}`} onClick={() => changeHeld(r, journey => markHeld(journey, null))}>סימון שהתקיימה</button>}{position.number !== 1 && <button type="button" className={workspace.quietAction} disabled={marking === r.id} aria-label={'ביטול סימון הפגישה האחרונה: ' + label(r)} onClick={() => changeHeld(r, undoHeld)}>ביטול סימון</button>}</div></td>
                        <td><button type="button" className={workspace.nextStep} onClick={() => setJourneyId(r.id)} aria-label={nextAction + ' – פתח מסע שירות: ' + label(r)}>{nextAction}<span aria-hidden="true">←</span></button>{attention.length > 1 && <details className={styles.attentionDetails}><summary>ועוד {attention.length - 1} לטיפול</summary><ul>{attention.slice(1).map(item => <li key={item}>{item}</li>)}</ul></details>}</td>
                        <td className={workspace.meetingDate}>
                          {meetingDraft?.id === r.id && !appointment ? (
                            <div className={workspace.meetingEditor}>
                              <input className={styles.input} type="date" aria-label={'מועד הפגישה הבאה: ' + label(r)} disabled={savingMeeting} value={meetingDraft.date} onChange={e => setMeetingDraft({ ...meetingDraft, date: e.target.value })} />
                              <input className={styles.input} type="time" aria-label={'שעת הפגישה: ' + label(r)} disabled={savingMeeting} value={meetingDraft.time} onChange={e => setMeetingDraft({ ...meetingDraft, time: e.target.value })} />
                              <div className={styles.toolbar}><button type="button" className={styles.btn} disabled={savingMeeting || !meetingDraft.date || !meetingDraft.time} onClick={() => registerMeeting(r)}>{savingMeeting ? 'שומר…' : 'שמירה'}</button><button type="button" className={styles.btnGhost} disabled={savingMeeting} onClick={() => { setMeetingDraft(null); setMeetingError(false); }}>ביטול</button></div>
                              {meetingError && <span className={styles.fieldError} role="alert">לא הושלמה שמירת הפגישה. אפשר לנסות שוב.</span>}
                            </div>
                          ) : past ? <><span>{formatDay(localISODate(new Date(past.scheduled_at)))}</span><div className={styles.rowMeta}>התקיימה?</div><div className={workspace.heldRow}><button type="button" className={workspace.heldButton} disabled={marking === r.id} aria-label={'כן – הפגישה התקיימה: ' + label(r)} onClick={() => answerPast(r, true)}>כן</button><button type="button" className={workspace.heldButton} disabled={marking === r.id} aria-label={'לא – הפגישה לא התקיימה: ' + label(r)} onClick={() => answerPast(r, false)}>לא</button></div>{appointment && <div className={styles.rowMeta}>הבאה: {formatDay(meetingDate)}</div>}</> : meetingDate ? <><span>{formatDay(meetingDate)}{appointment ? ' · ' + new Date(appointment.scheduled_at).toTimeString().slice(0, 5) : ''}</span><div className={styles.rowMeta}>{meetingStatusLabel(meetingState)}</div></> : upcoming ? <button type="button" className={styles.btnGhost} aria-label={'תיאום פגישה: ' + label(r)} onClick={() => setMeetingDraft({ id: r.id, date: '', time: '10:00' })}>תיאום פגישה</button> : <span className={styles.rowMeta}>הפגישות הושלמו</span>}
                        </td>
                        <td><button type="button" className={workspace.expandButton} aria-label={(expandedId === r.id ? 'סגירה – ' : '') + 'פרטים ועריכה: ' + label(r)} aria-expanded={expandedId === r.id} aria-controls={'client-details-' + r.id} onClick={() => setExpandedId(expandedId === r.id ? null : r.id)}>{expandedId === r.id ? 'סגירה' : 'פרטים'}<span aria-hidden="true">{expandedId === r.id ? '−' : '+'}</span></button></td>
                      </tr>
                      {expandedId === r.id && <tr><td colSpan={5} className={workspace.detailCell}>
                        <div id={'client-details-' + r.id} className={workspace.inlineDetails}>
                          <div className={workspace.detailsHead}><h3>פרטי לקוח ועסקה</h3><span className={styles.rowMeta}>שדות טקסט נשמרים ביציאה מהשדה. פרטי העסקה גלויים לך בלבד.</span></div>
                          <div className={workspace.detailGrid}>
                              <div className={workspace.detailField}><span className={styles.statLabel}>שם מלא ואימייל</span><input className={styles.input + ' ' + styles.nameCell} data-name-of={r.id} placeholder="ללא שם" aria-label={'שם: ' + label(r)} defaultValue={r.name || ''} onBlur={e => { if (e.target.value.trim() !== (r.name || '')) saveContact(r, { name: e.target.value.trim() || null }); }} /><div dir="ltr" className={styles.rowMeta + ' ' + styles.emailUnder} title={r.client_email}>{r.client_email || '—'}</div></div>
                              <div className={workspace.detailField}><span className={styles.statLabel}>טלפון</span><input className={styles.input} dir="ltr" placeholder="—" style={{ width: 112 }} aria-label={'טלפון: ' + label(r)} defaultValue={r.phone || ''} onBlur={e => { if (e.target.value.trim() !== (r.phone || '')) saveContact(r, { phone: e.target.value.trim() || null }); }} /></div>
                              <div className={workspace.detailField}><span className={styles.statLabel}>הצטרפות</span>{formatDay(r.created_at)}</div>
                              <div className={workspace.detailField}><span className={styles.statLabel}>תאריך סיום</span><label className={styles.dateCell}><span>{formatDay(r.deal?.ends_at)}</span><input className={styles.dateHidden} type="date" aria-label={'תאריך סיום: ' + label(r)} value={r.deal?.ends_at || ''} onClick={e => e.target.showPicker?.()} onChange={e => saveDeal(r, { ends_at: e.target.value || null })} /></label></div>
                              <div className={workspace.detailField}><span className={styles.statLabel}>מחיר העסקה</span><input className={styles.input + ' ' + styles.numInput} style={{ width: 84 }} inputMode="decimal" placeholder="—" aria-label={'מחיר העסקה: ' + label(r)} defaultValue={r.deal?.price ?? ''} onBlur={e => { const v = e.target.value.trim(); if (v !== String(r.deal?.price ?? '')) saveDeal(r, { price: v === '' ? null : Math.max(0, num(v)) }); }} /></div>
                              <div className={workspace.detailField}><span className={styles.statLabel}>סטטוס תשלום</span><select className={styles.pillSelect + ' ' + styles[pay.tone]} aria-label={'סטטוס תשלום: ' + label(r)} value={pay.key} onChange={e => saveDeal(r, { payment_status: e.target.value })}>
                          {PAYMENT_STATUSES.map(s => <option key={s.key} value={s.key}>{s.label}</option>)}
                        </select></div>
                              <div className={workspace.detailField}><span className={styles.statLabel}>אמצעי תשלום</span><select className={styles.select} aria-label={'אמצעי תשלום: ' + label(r)} value={r.deal?.payment_method || ''} onChange={e => saveDeal(r, { payment_method: e.target.value || null })}>
                          <option value="">—</option>
                          {PAYMENT_METHODS.map(m => <option key={m} value={m}>{m}</option>)}
                        </select></div>
                              <div className={workspace.detailField}><span className={styles.statLabel}>קבלה</span><button type="button" className={styles.pillBtn + ' ' + (r.deal?.receipt_issued ? styles.pillGood : styles.pillWarn)} aria-pressed={!!r.deal?.receipt_issued} aria-label={'קבלה: ' + label(r)} onClick={() => saveDeal(r, { receipt_issued: !r.deal?.receipt_issued })}>{r.deal?.receipt_issued ? 'הונפקה' : 'לא הונפקה'}</button></div>
                              <div className={workspace.detailField}><span className={styles.statLabel}>מקור</span><select className={styles.select} aria-label={'מקור: ' + label(r)} value={r.deal?.source || ''} onChange={e => saveDeal(r, { source: e.target.value || null })}>
                          <option value="">—</option>
                          {SOURCES.map(s => <option key={s} value={s}>{s}</option>)}
                        </select></div>
                          </div>
                          <div className={workspace.detailActions}>
                            {confirmingId === r.id ? <><button type="button" className={styles.btnGhost} onClick={() => { setConfirmingId(null); onRemove(r.id).then(reload); }}>לאשר ניתוק?</button><button type="button" className={styles.btnGhost} onClick={() => setConfirmingId(null)}>ביטול</button></> : <button type="button" className={styles.btnGhost} aria-label={'נתק לקוח: ' + label(r)} onClick={() => setConfirmingId(r.id)}>נתק לקוח</button>}
                            <button type="button" className={styles.btnGhost} onClick={() => setCardId(r.id)}>פתיחת כרטיס לקוח</button>
                          </div>
                        </div>
                      </td></tr>}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
      {adding && <AddClientModal methods={PAYMENT_METHODS} sources={SOURCES} onSave={addManual} onClose={() => setAdding(false)} />}
    </div>
  );
}
