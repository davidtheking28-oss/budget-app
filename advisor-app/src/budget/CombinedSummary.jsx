import { BudgetModeContext, useClientBudget } from './useClientBudget.js';
import { combinedFigures } from './yearSummary.js';
import styles from './CombinedSummary.module.css';

const COLUMNS = [{ key: 'personal', label: 'פרטי' }, { key: 'business', label: 'עסקי' }, { key: 'both', label: 'ביחד' }];
const ROWS = [{ key: 'income', label: 'הכנסות' }, { key: 'expenses', label: 'הוצאות' }, { key: 'savings', label: 'חיסכון והשקעות' }, { key: 'balance', label: 'מה נכנס לחשבון' }];
const SIDES = [{ key: 'plan', label: 'תקציב' }, { key: 'actual', label: 'בפועל' }];
const money = value => (Math.round(value) < 0 ? '-' : '') + '₪' + Math.abs(Math.round(value)).toLocaleString('he-IL');

function Table({ clientUserId, advisorId, personal, year, month }) {
  const { data: business } = useClientBudget(clientUserId, advisorId, true);
  if (!business) return null;
  const figures = combinedFigures(personal, business, year, month);
  if (SIDES.every(side => ROWS.every(row => !Math.round(figures[side.key].business[row.key])))) return null;
  return (
    <section className={styles.section}>
      <h3 className={styles.title}>פרטי ועסקי ביחד</h3>
      <div className={styles.grid}>
        {SIDES.map(side => {
          const columns = figures[side.key];
          const rows = ROWS.filter(row => row.key !== 'savings' || COLUMNS.some(column => Math.round(columns[column.key].savings) !== 0));
          return (
            <div className={styles.card} key={side.key}>
              <table className={styles.table}>
                <caption className={styles.side}>{side.label}</caption>
                <thead>
                  <tr><td />{COLUMNS.map(column => <th key={column.key} scope="col" className={column.key === 'both' ? styles.both : undefined}>{column.label}</th>)}</tr>
                </thead>
                <tbody>
                  {rows.map(row => (
                    <tr key={row.key} className={row.key === 'balance' ? styles.total : undefined}>
                      <th scope="row">{row.label}</th>
                      {COLUMNS.map(column => {
                        const value = columns[column.key][row.key];
                        const tone = row.key === 'balance' ? (Math.round(value) < 0 ? styles.negative : styles.positive) : undefined;
                        return <td key={column.key} className={column.key === 'both' ? styles.both : undefined}><span className={tone}>{money(value)}</span></td>;
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          );
        })}
      </div>
      {SIDES.some(side => figures[side.key].transfer > 0) && <p className={styles.note}>הכסף שעובר מהעסק לבית נכלל בהכנסות של "פרטי". בעמודת "ביחד" הוא נספר פעם אחת בלבד.</p>}
    </section>
  );
}

function Personal(props) {
  const { data } = useClientBudget(props.clientUserId, props.advisorId, true);
  if (!data) return null;
  return (
    <BudgetModeContext.Provider value="business">
      <Table {...props} personal={data} />
    </BudgetModeContext.Provider>
  );
}

export default function CombinedSummary(props) {
  return (
    <BudgetModeContext.Provider value="personal">
      <Personal {...props} />
    </BudgetModeContext.Provider>
  );
}
