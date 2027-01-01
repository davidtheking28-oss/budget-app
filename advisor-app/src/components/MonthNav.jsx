import { useEffect, useRef, useState } from 'react';
import { MONTH_NAMES } from '../budget/monthUtils.js';
import styles from './MonthNav.module.css';

export default function MonthNav({ year, month, onChange, onReset, withMonth = true }) {
  const [open, setOpen] = useState(false);
  const [shown, setShown] = useState(year);
  const wrap = useRef(null);
  useEffect(() => {
    if (!open) return;
    const out = e => { if (!wrap.current?.contains(e.target)) setOpen(false); };
    const esc = e => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('pointerdown', out); document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('pointerdown', out); document.removeEventListener('keydown', esc); };
  }, [open]);
  const now = new Date();
  const isCurrent = year === now.getFullYear() && (!withMonth || month === now.getMonth());
  return (
    <div className={styles.wrap} ref={wrap}>
      <div className={styles.row}>
        <button className={styles.arrow} onClick={() => onChange(-1)} aria-label={withMonth ? 'חודש קודם' : 'שנה קודמת'}>
          <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M9 6l6 6-6 6" /></svg>
        </button>
        <button
          type="button"
          className={styles.label}
          onClick={withMonth ? () => { setShown(year); setOpen(o => !o); } : onReset}
          disabled={!withMonth && isCurrent}
          aria-expanded={withMonth ? open : undefined}
          aria-label={withMonth || isCurrent ? undefined : 'חזרה לשנה הנוכחית'}
        >
          {withMonth ? `${MONTH_NAMES[month]} ${year}` : year}
        </button>
        <button className={styles.arrow} onClick={() => onChange(1)} aria-label={withMonth ? 'חודש הבא' : 'שנה הבאה'}>
          <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M15 6l-6 6 6 6" /></svg>
        </button>
      </div>
      {open && (
        <div className={styles.pop}>
          <div className={styles.popHead}>
            <button className={styles.arrow} onClick={() => setShown(y => y - 1)} aria-label="שנה קודמת"><svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M9 6l6 6-6 6" /></svg></button>
            <span>{shown}</span>
            <button className={styles.arrow} onClick={() => setShown(y => y + 1)} aria-label="שנה הבאה"><svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M15 6l-6 6 6 6" /></svg></button>
          </div>
          <div className={styles.grid}>
            {MONTH_NAMES.map((name, i) => <button key={name} type="button" aria-pressed={shown === year && i === month} onClick={() => { onChange((shown - year) * 12 + i - month); setOpen(false); }}>{name}</button>)}
          </div>
          {!isCurrent && <button type="button" className={styles.today} onClick={() => { onReset(); setOpen(false); }}>חזרה לחודש הנוכחי</button>}
        </div>
      )}
    </div>
  );
}
