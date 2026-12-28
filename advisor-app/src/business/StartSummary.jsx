import { useContext, useState } from 'react';
import { BudgetModeContext, useClientBudget } from '../budget/useClientBudget.js';
import { useEconomicMapping } from '../mapping/useEconomicMapping.js';
import { SUMMARY_ROWS, relevantRows, summaryNow, summaryStart } from '../budget/startSummary.js';
import { localISODate } from '../budget/monthUtils.js';
import { fmt, parseAmount } from '../format.js';
import { toast } from '../toast.js';
import Button from '../components/Button.jsx';
import Skeleton from '../components/Skeleton.jsx';
import ErrorState from '../components/ErrorState.jsx';
import shared from './Business.module.css';
import styles from './StartSummary.module.css';

const signed = value => (value > 0 ? '+' : '') + fmt(value);
const show = value => (value === null || value === undefined ? '—' : fmt(value));
const day = value => value.split('-').reverse().join('/');

export default function StartSummary({ clientUserId, advisorId }) {
  const mode = useContext(BudgetModeContext);
  const { data, loading, error, reload, save } = useClientBudget(clientUserId, advisorId, true);
  const mapping = useEconomicMapping(clientUserId, advisorId, mode);
  const [form, setForm] = useState(null);
  const [saving, setSaving] = useState(false);
  if (error || mapping.error) return <ErrorState onRetry={() => { reload(); mapping.reload(); }} />;
  if (!data || loading || mapping.loading) return <Skeleton height="260px" radius="18px" />;

  const now = summaryNow(data, mapping.data, mode);
  const start = data.start_snapshot || null;

  function openForm() {
    const base = start || summaryStart(data, mapping.data, mode);
    setForm(Object.fromEntries([['date', start?.date || localISODate()], ...SUMMARY_ROWS.map(row => [row.key, base[row.key] ?? ''])]));
  }

  async function submit(event) {
    event.preventDefault();
    const snapshot = { date: form.date };
    for (const row of SUMMARY_ROWS) {
      const text = String(form[row.key]).trim();
      const value = text ? parseAmount(text) : null;
      if (Number.isNaN(value)) { toast(`הסכום בשורה "${row.label}" לא תקין`, 'error'); return; }
      snapshot[row.key] = value;
    }
    if (!snapshot.date) { toast('יש לבחור תאריך', 'error'); return; }
    setSaving(true);
    const ok = await save({ start_snapshot: snapshot });
    setSaving(false);
    if (ok) { setForm(null); toast('נקודת ההתחלה נשמרה', 'success'); }
  }

  return (
    <form className={shared.card} onSubmit={submit} aria-label="השוואה לנקודת ההתחלה">
      <div className={shared.cardHead}>
        <h3 className={shared.cardTitle}>איך התחלנו ואיפה אנחנו היום</h3>
        {!form && <Button type="button" variant={start ? 'ghost' : undefined} onClick={openForm}>{start ? 'עריכת נקודת ההתחלה' : 'שמירת נקודת התחלה'}</Button>}
      </div>
      <table className={styles.table}>
        <thead>
          <tr>
            <th scope="col"><span className={styles.hidden}>נושא</span></th>
            <th scope="col">בהתחלה{start && !form ? <small>{day(start.date)}</small> : null}</th>
            <th scope="col">היום</th>
            <th scope="col">ההפרש</th>
          </tr>
        </thead>
        <tbody>
          {(form ? SUMMARY_ROWS : relevantRows(start, now.values)).map(row => {
            const before = start?.[row.key] ?? null;
            const after = now.values[row.key];
            const change = before === null || after === null ? null : Math.round(after - before);
            const tone = !change ? '' : change * row.better > 0 ? styles.good : styles.bad;
            return (
              <tr key={row.key}>
                <th scope="row">{row.label}</th>
                <td>{form
                  ? <input className={shared.input + ' ' + styles.input} inputMode="decimal" aria-label={'בהתחלה: ' + row.label} value={form[row.key]} onChange={e => setForm({ ...form, [row.key]: e.target.value })} />
                  : <bdi>{show(before)}</bdi>}</td>
                <td><bdi>{show(after)}</bdi></td>
                <td className={tone}>{change === null ? '—' : <><bdi>{signed(change)}</bdi>{change ? <small>{change * row.better > 0 ? 'השתפר' : 'הורע'}</small> : null}</>}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className={shared.cardSub}>היום: {now.source}. יתרת העו"ש היא ל־1 לחודש הנוכחי.</p>
      {form && (
        <div className={styles.actions}>
          <label className={styles.date}>
            <span>תאריך נקודת ההתחלה</span>
            <input className={shared.input} type="date" max={localISODate()} value={form.date} onChange={e => setForm({ ...form, date: e.target.value })} />
          </label>
          <Button type="submit" disabled={saving}>{saving ? 'שומר…' : 'שמירה'}</Button>
          <Button type="button" variant="ghost" onClick={() => setForm(null)} disabled={saving}>ביטול</Button>
        </div>
      )}
    </form>
  );
}
