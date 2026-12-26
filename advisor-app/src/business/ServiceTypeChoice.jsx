import styles from './Business.module.css';

const OPTIONS = [{ key: 'economic', label: 'פרטי · 4 פגישות' }, { key: 'business', label: 'עסקי · 6 פגישות' }];

export default function ServiceTypeChoice({ value, onChange }) {
  return (
    <div className={styles.segment} role="group" aria-label="סוג הליווי">
      {OPTIONS.map(o => <button key={o.key} type="button" className={value === o.key ? styles.segBtnOn : styles.segBtn} aria-pressed={value === o.key} onClick={() => onChange(o.key)}>{o.label}</button>)}
    </div>
  );
}
