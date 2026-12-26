import { useContext, useEffect, useState } from 'react';
import { supabase } from '../supabaseClient.js';
import { BudgetModeContext, useClientBudget } from '../budget/useClientBudget.js';
import { bankProgress, monthActual } from '../budget/bankBalance.js';
import { netWorthFigures } from '../budget/netWorth.js';
import { MONTH_NAMES, mk } from '../budget/monthUtils.js';
import { meetingPosition, meetingsOf, nextMeeting, readJourney, syncJourneyMeetings, meetingStatusLabel } from './journeyMath.js';
import { fmt } from '../format.js';
import { screenCache } from '../screenCache.js';
import Skeleton from '../components/Skeleton.jsx';
import ErrorState from '../components/ErrorState.jsx';
import shared from './Business.module.css';
import styles from './ClientOverview.module.css';

const formatDay = iso => iso.slice(0, 10).split('-').reverse().join('/');

function useFollowUp(advisorId, clientId, linkId) {
  const key = 'followup|' + advisorId + '|' + clientId + '|' + linkId;
  const [state, setState] = useState(screenCache.get(key) || null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let alive = true, request = 0;
    const refresh = async () => {
      const current = ++request;
      const [tasks, meetings, deal] = await Promise.all([
        supabase.from('advisor_tasks').select('id, title, due_date, done, responsible').eq('advisor_id', advisorId).eq('client_id', clientId),
        supabase.from('advisor_meetings').select('id, scheduled_at, status, for_client, summary, decisions, requested_by_client').eq('advisor_id', advisorId).eq('client_id', clientId),
        supabase.from('advisor_client_deals').select('journey').eq('advisor_id', advisorId).eq('link_id', linkId)
      ]);
      if (!alive || current !== request) return;
      if (tasks.error || meetings.error || deal.error) { setState(prev => prev || { error: true }); return; }
      const next = {
        tasks: (tasks.data || []).filter(t => !t.done).sort((a, b) => (a.due_date || '9999').localeCompare(b.due_date || '9999')),
        journey: syncJourneyMeetings(deal.data?.[0]?.journey, meetings.data || [])
      };
      screenCache.set(key, next);
      setState(next);
    };
    refresh();
    const onFocus = () => { if (!document.hidden) refresh(); };
    const timer = window.setInterval(onFocus, 15000);
    window.addEventListener('focus', onFocus);
    return () => { alive = false; window.clearInterval(timer); window.removeEventListener('focus', onFocus); };
  }, [advisorId, clientId, linkId, attempt, key]);
  return [state, () => { screenCache.delete(key); setState(null); setAttempt(n => n + 1); }];
}

function Card({ label, value, tone, note, onOpen }) {
  const body = <><span className={styles.label}>{label}</span><strong className={styles.value + (tone ? ' ' + tone : '')}><bdi>{value}</bdi></strong>{note && <span className={styles.note}>{note}</span>}</>;
  return onOpen
    ? <button type="button" className={styles.card + ' ' + styles.clickable} onClick={onOpen}>{body}</button>
    : <div className={styles.card}>{body}</div>;
}

export default function ClientOverview({ advisorId, clientUserId, linkId, year, month, onOpen }) {
  const mode = useContext(BudgetModeContext);
  const { data, error, reload } = useClientBudget(clientUserId, advisorId, true);
  const [followUp, retry] = useFollowUp(advisorId, clientUserId, linkId);

  if (error) return <ErrorState onRetry={reload} />;
  if (!data) return <Skeleton height="220px" radius="18px" />;

  const now = new Date();
  const actual = monthActual(data, year, month, mode, now);
  const expenses = actual.fixed + actual.variable - actual.savings;
  const left = actual.income - actual.fixed - actual.variable;
  const { netWorth, totalAssets, totalLiabilities } = netWorthFigures(data);
  const progress = bankProgress(data, mode, now);
  const selected = progress?.points.find(point => point.key === mk(year, month));
  const point = selected || progress?.points[progress.points.length - 1];
  const toneOf = value => Math.round(value) < 0 ? styles.negative : Math.round(value) > 0 ? styles.positive : '';

  const position = followUp?.journey && meetingPosition(followUp.journey);
  const upcoming = followUp?.journey && nextMeeting(followUp.journey);
  const journey = followUp?.journey && readJourney(followUp.journey);
  const time = upcoming ? journey.meetings[meetingsOf(journey).find(m => m.title === upcoming.title)?.key]?.time : '';

  return (
    <div className={shared.stack}>
      <div className={styles.grid}>
        <Card label={`הכנסות ב${MONTH_NAMES[month]}`} value={fmt(actual.income)} onOpen={() => onOpen('budget')} />
        <Card label={`הוצאות ב${MONTH_NAMES[month]}`} value={fmt(expenses)} note={Math.round(actual.savings) > 0 ? `ועוד ${fmt(actual.savings)} לחיסכון` : ''} onOpen={() => onOpen('budget')} />
        <Card label={`נשאר ב${MONTH_NAMES[month]}`} value={fmt(left)} tone={toneOf(left)} onOpen={() => onOpen('budget')} />
        <Card label={point ? `יתרה בעו"ש ב־1 ב${MONTH_NAMES[point.month]}` : 'יתרה בעו"ש'} value={point ? fmt(point.balance) : 'טרם הוזנה'} tone={point && point.balance < 0 ? styles.negative : ''} note={point ? '' : 'להזנה בלשונית תקציב'} onOpen={() => onOpen('budget')} />
        <Card label="שווי נקי" value={fmt(netWorth)} tone={toneOf(netWorth)} note={`נכסים ${fmt(totalAssets)} · התחייבויות ${fmt(totalLiabilities)}`} onOpen={() => onOpen('assets')} />
        {followUp && !followUp.error && <Card label="פגישה" value={position.number ? `פגישה ${position.number} מתוך ${position.total}` : 'הפגישות הושלמו'} note={upcoming ? [upcoming.date ? formatDay(upcoming.date) : 'טרם נקבע מועד', upcoming.date && time ? `בשעה ${time}` : '', upcoming.status ? meetingStatusLabel(upcoming.status) : ''].filter(Boolean).join(' · ') : ''} />}
      </div>
      {!followUp && <Skeleton height="160px" radius="18px" />}
      {followUp?.error && <ErrorState onRetry={retry} />}
      {followUp && !followUp.error && (
        <section className={shared.card} aria-label="משימות שנשארו">
          <div className={shared.cardHead}>
            <h3 className={shared.cardTitle}>משימות שנשארו ({followUp.tasks.length})</h3>
            <button type="button" className={styles.link} onClick={() => onOpen('tasks')}>לכל המשימות</button>
          </div>
          {followUp.tasks.length === 0 ? <p className={styles.note}>אין משימות פתוחות.</p> : (
            <ul className={styles.tasks}>
              {followUp.tasks.map(task => (
                <li key={task.id}>
                  <span>{task.title}</span>
                  <span className={styles.note}>{task.responsible === 'client' ? 'באחריות הלקוח' : 'באחריות היועץ'}{task.due_date ? ` · עד ${formatDay(task.due_date)}` : ''}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </div>
  );
}
