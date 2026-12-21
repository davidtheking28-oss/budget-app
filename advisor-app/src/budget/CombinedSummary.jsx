import { Fragment } from 'react';
import { BudgetModeContext, useClientBudget } from './useClientBudget.js';
import { combinedFigures } from './yearSummary.js';
import styles from './CombinedSummary.module.css';

const COLUMNS = [{ key: 'personal', label: 'פרטי' }, { key: 'business', label: 'עסקי' }, { key: 'both', label: 'ביחד' }];
const ROWS = [{ key: 'income', label: 'הכנסות' }, { key: 'expenses', label: 'הוצאות' }, { key: 'savings', label: 'חיסכון והשקעות' }, { key: 'balance', label: 'מה נכנס לחשבון' }];
const SIDES = [{ key: 'plan', label: 'תקציב' }, { key: 'actual', label: 'בפועל' }];
const money = value => (Math.round(value) < 0 ? '\u200E-' : '') + '₪' + Math.abs(Math.round(value)).toLocaleString('he-IL');

function Table({ clientUserId, advisorId, personal, year, month }) {
  const { data: business } = useClientBudget(clientUserId, advisorId, true);
  if (!business) return null;
  const figures = combinedFigures(personal, business, year, month);
  if (SIDES.every(side => ROWS.every(row => !Math.round(figures[side.key].business[row.key])))) return null;
  return (
    <section className={styles.card}>
      <h3 className={styles.title}>פרטי ועסקי ביחד</h3>
      <table className={styles.table}>
        <thead>
          <tr><td />{COLUMNS.map(column => <th key={column.key} scope="col" className={column.key === 'both' ? styles.both : undefined}>{column.label}</th>)}</tr>
        </thead>
        <tbody>
          {SIDES.map(side => (
            <Fragment key={side.key}>
              <tr><th colSpan={COLUMNS.length + 1} scope="colgroup" className={styles.side}>{side.label}</th></tr>
              {ROWS.map(row => (
                <tr key={row.key}>
                  <th scope="row">{row.label}</th>
                  {COLUMNS.map(column => <td key={column.key} className={column.key === 'both' ? styles.both : undefined}>{money(figures[side.key][column.key][row.key])}</td>)}
                </tr>
              ))}
            </Fragment>
          ))}
        </tbody>
      </table>
      {SIDES.some(side => figures[side.key].transfer > 0) && <p className={styles.note}>המשכורת שעוברת מהעסק לבית לא נספרת פעמיים בעמודת "ביחד".</p>}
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
