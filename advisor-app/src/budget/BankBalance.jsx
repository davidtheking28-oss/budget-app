import { useContext, useState } from 'react';
import { BudgetModeContext, useClientBudget } from './useClientBudget.js';
import { bankProgress } from './bankBalance.js';
import { MONTH_NAMES, mk } from './monthUtils.js';
import { fmt, parseAmount } from '../format.js';
import { toast } from '../toast.js';
import TrendChart from '../business/TrendChart.jsx';
import Button from '../components/Button.jsx';
import shared from '../business/Business.module.css';
import styles from './BankBalance.module.css';

const signed = value => (Math.round(value) > 0 ? '+' : '') + fmt(value);
const tone = value => (Math.round(value) < 0 ? styles.negative : Math.round(value) > 0 ? styles.positive : undefined);
const monthName = point => `${MONTH_NAMES[point.month]} ${point.year}`;

export default function BankBalance({ clientUserId, advisorId }) {
  const mode = useContext(BudgetModeContext);
  const { data, error, save } = useClientBudget(clientUserId, advisorId, true);
  const [form, setForm] = useState(null);
  const [saving, setSaving] = useState(false);
  if (!data || error) return null;

  const now = new Date();
  const current = mk(now.getFullYear(), now.getMonth());
  const progress = bankProgress(data, mode, now);
  const editing = form || (!progress && { amount: '', month: current });

  async function submit(event) {
    event.preventDefault();
    const amount = parseAmount(editing.amount);
    if (Number.isNaN(amount)) { toast('הסכום לא תקין', 'error'); return; }
    if (!editing.month || editing.month > current) { toast('יש לבחור את החודש הנוכחי או חודש קודם', 'error'); return; }
    setSaving(true);
    const ok = await save({ bank_start: { amount, month: editing.month } });
    setSaving(false);
    if (ok) setForm(null);
  }

  return (
    <div className={styles.stack}>
      <section className={shared.card} aria-label="יתרה בעובר ושב">
        <div className={shared.cardHead}>
          <h3 className={shared.cardTitle}>{progress ? `יתרה בעו"ש ב־1 ב${MONTH_NAMES[now.getMonth()]}` : 'יתרה בעו"ש'}</h3>
          {progress && !form && <Button variant="ghost" onClick={() => setForm({ amount: String(data.bank_start.amount), month: data.bank_start.month })}>עריכת נקודת ההתחלה</Button>}
        </div>
        {progress && (
          <>
            <p className={styles.balance + (progress.balance < 0 ? ' ' + styles.negative : '')}><bdi>{fmt(progress.balance)}</bdi></p>
            <dl className={styles.facts}>
              <div><dt>החודש עד עכשיו</dt><dd className={tone(progress.thisMonth)}><bdi>{signed(progress.thisMonth)}</bdi></dd></div>
              {progress.months > 0
                ? <>
                  <div><dt>מאז {monthName(progress.points[0])}</dt><dd className={tone(progress.change)}><bdi>{signed(progress.change)}</bdi></dd></div>
                  <div><dt>קצב ממוצע לחודש</dt><dd className={tone(progress.pace)}><bdi>{signed(progress.pace)}</bdi></dd></div>
                </>
                : <div><dt>קצב ממוצע לחודש</dt><dd>עוד אין חודש מלא</dd></div>}
            </dl>
          </>
        )}
        {editing && (
          <form className={styles.form} onSubmit={submit}>
            <label className={styles.field}>
              <span>כמה היה בעו"ש ב־1 לחודש</span>
              <input className={shared.input} inputMode="decimal" value={editing.amount} onChange={e => setForm({ ...editing, amount: e.target.value })} />
            </label>
            <label className={styles.field}>
              <span>חודש התחלה</span>
              <input className={shared.input} type="month" max={current} value={editing.month} onChange={e => setForm({ ...editing, month: e.target.value })} />
            </label>
            <Button type="submit" disabled={saving}>{saving ? 'שומר…' : 'שמירה'}</Button>
            {progress && <Button type="button" variant="ghost" onClick={() => setForm(null)}>ביטול</Button>}
          </form>
        )}
      </section>
      {progress && progress.months > 0 && (
        <TrendChart compact title="קצב ההתקדמות" labels={progress.points.map(monthName)} metrics={[{ key: 'balance', label: 'יתרה בתחילת החודש', values: progress.points.map(p => Math.round(p.balance)), format: fmt }]} />
      )}
    </div>
  );
}
