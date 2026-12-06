import Button from '../components/Button.jsx';
import DeleteButton from '../components/DeleteButton.jsx';
import { avgMonthTotals } from './avgMonth.js';
import { fmt } from '../format.js';
import styles from './BudgetWizard.module.css';

const GROUPS = [['income', 'הכנסות'], ['fixed', 'הוצאות קבועות וחיסכון'], ['variable', 'הוצאות משתנות']];

export default function AvgMonthEditor({ snapshot, onChange, onReset }) {
  const totals = avgMonthTotals(snapshot);
  const setAmount = (index, input) => {
    const amount = parseFloat(input.value);
    if (!(amount >= 0)) { input.value = snapshot.rows[index].amount; return; }
    if (amount === snapshot.rows[index].amount) return;
    onChange(amount > 0 ? snapshot.rows.map((row, i) => (i === index ? { ...row, amount } : row)) : snapshot.rows.filter((_, i) => i !== index));
  };
  return (
    <div className={styles.card} style={{ marginTop: 16 }}>
      <div className={styles.cardTitleRow}>
        <span className={styles.cardTitle}>החודש הממוצע</span>
        <span className={styles.cardTotal}>נכנס לחשבון <bdi>{fmt(totals.flow)}</bdi></span>
      </div>
      <p className={styles.incomeHint}>עותק של התקציב. אפשר לשנות סכומים ולהוריד שורות. התקציב עצמו לא משתנה.</p>
      {GROUPS.map(([kind, title]) => {
        const rows = snapshot.rows.map((row, index) => ({ row, index })).filter(({ row }) => row.kind === kind);
        if (!rows.length) return null;
        return (
          <div key={kind} style={{ marginTop: 12 }}>
            <div className={styles.groupTitle}>{title}</div>
            {rows.map(({ row, index }) => (
              <div key={snapshot.copiedAt + row.kind + row.name} className={styles.flowLine} style={{ alignItems: 'center', gap: 8 }}>
                <span style={{ flex: 1, minWidth: 0 }}>{row.name}{row.savings ? ' · חיסכון' : ''}</span>
                <input className={styles.tblInput} style={{ maxWidth: 120 }} type="number" inputMode="decimal" min="0" aria-label={'סכום בחודש הממוצע · ' + row.name}
                  defaultValue={row.amount} onWheel={event => event.currentTarget.blur()} onBlur={event => setAmount(index, event.target)} onKeyDown={event => { if (event.key === 'Enter') event.currentTarget.blur(); }} />
                <DeleteButton title={'הורד מהחודש הממוצע · ' + row.name} onClick={() => onChange(snapshot.rows.filter((_, i) => i !== index))} />
              </div>
            ))}
          </div>
        );
      })}
      {!snapshot.rows.length && <p className={styles.incomeHint}>הורדת את כל השורות.</p>}
      <div style={{ marginTop: 12 }}>
        <Button variant="ghost" onClick={onReset}>חזור לממוצע מהתנועות</Button>
      </div>
    </div>
  );
}
