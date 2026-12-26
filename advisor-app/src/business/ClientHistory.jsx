import { useCallback, useEffect, useState } from 'react';
import { supabase } from '../supabaseClient.js';
import { toast } from '../toast.js';
import { useEconomicMapping } from '../mapping/useEconomicMapping.js';
import Button from '../components/Button.jsx';
import Skeleton from '../components/Skeleton.jsx';
import ErrorState from '../components/ErrorState.jsx';
import styles from './Business.module.css';
import css from './ClientHistory.module.css';
import { formatWhen, restorePayload } from './historyMath.js';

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

export default function ClientHistory({ clientId, advisorId }) {
  const [open, setOpen] = useState(false);
  const [rows, setRows] = useState(undefined);
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);

  const load = useCallback(() => setAttempt(n => n + 1), []);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setRows(undefined);
    setError(false);
    supabase.rpc('advisor_client_history', { p_client: clientId }).then(({ data, error: err }) => {
      if (cancelled) return;
      if (err || !data) { setError(true); return; }
      setRows(data.mapping || []);
    });
    return () => { cancelled = true; };
  }, [clientId, attempt, open]);

  return (
    <div className={styles.stack}>
      <button type="button" className={css.toggle} aria-expanded={open} onClick={() => setOpen(v => !v)}>שחזור גרסה קודמת של המיפוי</button>
      {open && (error ? <ErrorState onRetry={load} />
        : rows === undefined ? <Skeleton height="120px" radius="18px" />
          : <MappingHistory clientId={clientId} advisorId={advisorId} rows={rows} onRestored={load} />)}
    </div>
  );
}
