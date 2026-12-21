import { BudgetModeContext, useClientBudget } from './useClientBudget.js';
import { combinedFigures, combinedRows, combinedYearFigures } from './yearSummary.js';
import styles from './CombinedSummary.module.css';

const SIDES = [{ key: 'plan', label: 'תקציב' }, { key: 'actual', label: 'בפועל' }];
const money = value => (Math.round(value) < 0 ? '-' : '') + '₪' + Math.abs(Math.round(value)).toLocaleString('he-IL');

function Table({ clientUserId, advisorId, personal, year, month, yearly }) {
  const { data: business } = useClientBudget(clientUserId, advisorId, true);
  if (!business) return null;
  const figures = yearly ? combinedYearFigures(personal, business, year) : combinedFigures(personal, business, year, month);
  if (!figures) return null;
  if (SIDES.every(side => ['income', 'expenses', 'savings'].every(key => !Math.round(figures[side.key].business[key])))) return null;
  return (
    <section className={styles.section}>
      <h3 className={styles.title}>פרטי ועסקי ביחד</h3>
      <div className={styles.card}>
        <table className={styles.table}>
          <thead>
            <tr><td />{SIDES.map(side => <th key={side.key} scope="col">{side.label}</th>)}</tr>
          </thead>
          <tbody>
            {combinedRows(figures).map(row => (
              <tr key={row.key} className={row.key === 'balance' ? styles.total : row.key === 'transfer' ? styles.transfer : undefined}>
                <th scope="row">{row.label}</th>
                {SIDES.map(side => {
                  const value = row[side.key];
                  const tone = row.key === 'balance' ? (Math.round(value) < 0 ? styles.negative : styles.positive) : undefined;
                  return <td key={side.key}><span className={tone}>{money(value)}</span></td>;
                })}
              </tr>
            ))}
          </tbody>
        </table>
        {figures.unmarked && <p className={styles.note}>אם הכנסה בבית מגיעה מהעסק, סמן אותה בתקציב הפרטי כדי שלא תיספר פעמיים.</p>}
      </div>
    </section>
  );
}

function Personal(props) {
  const { data } = useClientBudget(props.clientUserId, props.advisorId, true);
  if (!data?.settings?.businessMode) return null;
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
