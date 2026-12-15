import { useCallback, useEffect, useState } from 'react';
import { supabase } from '../supabaseClient.js';
import { toast } from '../toast.js';
import { useEconomicMapping } from '../mapping/useEconomicMapping.js';
import Button from '../components/Button.jsx';
import Skeleton from '../components/Skeleton.jsx';
import ErrorState from '../components/ErrorState.jsx';
import styles from './Business.module.css';
import css from './ClientHistory.module.css';
import { activeLoans, formatWhen, loanInMonth, loansTotal, monthKeyOf, opLabel, restorePayload, tableLabel } from './historyMath.js';

const money = value => '₪' + Math.round(Number(value) || 0).toLocaleString('he-IL');
const LOAN_CATEGORY = 'החזר הלוואות + חיוב קבוע';

function MappingHistory({ clientId, advisorId, rows, onRestored }) {
  const { save } = useEconomicMapping(clientId, advisorId, 'personal');
  const [confirming, setConfirming] = useState(null);
  const [busy, setBusy] = useState(false);

  async function restore(id) {
    if (busy) return;
    setBusy(true);
    const { data, error } = await supabase.rpc('advisor_mapping_history_row', { p_client: clientId, p_id: id });
    if (error || !data) {
      setBusy(false);
      toast('לא הצלחנו לטעון את הגרסה', 'error');
      return;
    }
    const ok = await save(restorePayload(data));
    setBusy(false);
    setConfirming(null);
    if (ok !== false) {
      toast('המיפוי שוחזר. הגרסה שהייתה לפני השחזור נשמרה בהיסטוריה', 'success');
      onRestored();
    }
  }

  return (
    <section className={css.card}>
      <div className={css.head}>
        <h3 className={css.title}>היסטוריית המיפוי</h3>
        <p className={css.note}>כל גרסה היא המצב של המיפוי רגע לפני שינוי. אפשר לשחזר גרסה, והמצב הנוכחי נשמר גם הוא.</p>
      </div>
      {rows.length === 0 ? <p className={css.empty}>עוד לא נשמרו שינויים במיפוי של הלקוח.</p> : (
        <ul className={css.list}>
          {rows.map(row => (
            <li key={row.id} className={css.row}>
              <div className={css.main}>
                <span className={css.when}>{formatWhen(row.saved_at)}</span>
                <span className={css.meta}>
                  {row.op === 'DELETE' ? 'המיפוי נמחק' : `${row.transactions} שורות`}
                  {row.frozen && row.frozen[LOAN_CATEGORY] !== undefined ? ` · הלוואות ${money(row.frozen[LOAN_CATEGORY])}` : ''}
                </span>
              </div>
              <div className={css.actions}>
                {confirming === row.id ? (
                  <>
                    <Button onClick={() => restore(row.id)} disabled={busy}>{busy ? 'משחזר…' : 'לאשר שחזור'}</Button>
                    <Button variant="ghost" onClick={() => setConfirming(null)} disabled={busy}>ביטול</Button>
                  </>
                ) : <Button variant="ghost" onClick={() => setConfirming(row.id)}>שחזור</Button>}
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function BudgetHistory({ rows }) {
  const [open, setOpen] = useState(null);
  return (
    <section className={css.card}>
      <div className={css.head}>
        <h3 className={css.title}>היסטוריית התקציב</h3>
        <p className={css.note}>לצפייה בלבד. התקציב מתעדכן גם מהלקוח עצמו, ולכן אין בו שחזור מכאן.</p>
      </div>
      {rows.length === 0 ? <p className={css.empty}>עוד לא נשמרו שינויים בתקציב של הלקוח.</p> : (
        <ul className={css.list}>
          {rows.map(row => {
            const savedKey = monthKeyOf(row.saved_at);
            const loans = activeLoans(row.loans);
            return (
              <li key={row.id} className={css.row}>
                <div className={css.main}>
                  <span className={css.when}>{formatWhen(row.saved_at)}</span>
                  <span className={css.meta}>
                    {row.op === 'DELETE' ? 'התקציב נמחק · ' : ''}הלוואות {money(loansTotal(row.loans, savedKey))} בחודש · {row.payments} תשלומים · {row.subscriptions} מנויים · {row.insurances} ביטוחים · {row.assets} נכסים
                  </span>
                  {open === row.id && (
                    <ul className={css.lines}>
                      {loans.length === 0 ? <li>אין הלוואות פתוחות</li> : loans.map((loan, index) => (
                        <li key={index}>{loan.name || 'ללא שם'}: {money(loanInMonth(loan, savedKey).monthly)} בחודש, יתרה {money(loanInMonth(loan, savedKey).remaining)}{Object.keys(loan.deferShown || {}).length ? ` · ההחזר נדחה ב־${Object.keys(loan.deferShown).sort().map(k => `${k.slice(5)}/${k.slice(0, 4)}`).join(', ')}` : ''}</li>
                      ))}
                    </ul>
                  )}
                </div>
                <button type="button" className={css.toggle} aria-expanded={open === row.id} onClick={() => setOpen(open === row.id ? null : row.id)}>
                  {open === row.id ? 'הסתר הלוואות' : 'הצג הלוואות'}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

function RecordHistory({ rows }) {
  return (
    <section className={css.card}>
      <div className={css.head}>
        <h3 className={css.title}>שינויים בתיק הלקוח</h3>
        <p className={css.note}>עסקאות, הערות, פגישות ומשימות: מה היה לפני שהשתנה או נמחק.</p>
      </div>
      {rows.length === 0 ? <p className={css.empty}>עוד לא נשמרו שינויים.</p> : (
        <ul className={css.list}>
          {rows.map(row => (
            <li key={row.id} className={css.row}>
              <div className={css.main}>
                <span className={css.when}>{formatWhen(row.saved_at)}</span>
                <span className={css.meta}>
                  {tableLabel(row.table_name)} · {opLabel(row.op)}
                  {row.label ? ` · ${row.label}` : ''}
                  {row.price ? ` · מחיר ${money(row.price)}` : ''}
                </span>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export default function ClientHistory({ clientId, advisorId }) {
  const [history, setHistory] = useState(undefined);
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);

  const load = useCallback(() => setAttempt(n => n + 1), []);

  useEffect(() => {
    let cancelled = false;
    setHistory(undefined);
    setError(false);
    supabase.rpc('advisor_client_history', { p_client: clientId }).then(({ data, error: err }) => {
      if (cancelled) return;
      if (err || !data) { setError(true); return; }
      setHistory(data);
    });
    return () => { cancelled = true; };
  }, [clientId, attempt]);

  if (error) return <ErrorState onRetry={load} />;
  if (history === undefined) return <Skeleton height="220px" radius="18px" />;

  return (
    <div className={styles.stack}>
      <MappingHistory clientId={clientId} advisorId={advisorId} rows={history.mapping || []} onRestored={load} />
      <BudgetHistory rows={history.budget || []} />
      <RecordHistory rows={history.records || []} />
    </div>
  );
}
