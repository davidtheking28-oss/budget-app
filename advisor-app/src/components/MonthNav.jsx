import { MONTH_NAMES } from '../budget/monthUtils.js';
import styles from './MonthNav.module.css';

export default function MonthNav({ year, month, onChange, onReset, withMonth = true }) {
  const now = new Date();
  const isCurrent = year === now.getFullYear() && (!withMonth || month === now.getMonth());
  return (
    <div className={styles.wrap}>
      <div className={styles.row}>
        <button className={styles.arrow} onClick={() => onChange(-1)} aria-label={withMonth ? 'חודש קודם' : 'שנה קודמת'}>
          <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M9 6l6 6-6 6" /></svg>
        </button>
        <button
          type="button"
          className={styles.label}
          onClick={onReset}
          disabled={isCurrent}
          aria-label={isCurrent ? undefined : withMonth ? 'חזרה לחודש הנוכחי' : 'חזרה לשנה הנוכחית'}
        >
          {withMonth ? `${MONTH_NAMES[month]} ${year}` : year}
        </button>
        <button className={styles.arrow} onClick={() => onChange(1)} aria-label={withMonth ? 'חודש הבא' : 'שנה הבאה'}>
          <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M15 6l-6 6 6 6" /></svg>
        </button>
      </div>
    </div>
  );
}
