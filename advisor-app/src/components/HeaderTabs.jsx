import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import styles from './HeaderTabs.module.css';

export default function HeaderTabs({ label, items, active, onChange }) {
  const [host, setHost] = useState(null);
  useEffect(() => { setHost(document.getElementById('header-tabs')); }, []);
  const tabs = (
    <div className={styles.tabs} role="group" aria-label={label}>
      {items.map(t => (
        <button key={t.key} type="button" className={active === t.key ? styles.tabActive : styles.tab} aria-pressed={active === t.key} onClick={() => onChange(t.key)}><svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{t.icon}</svg>{t.label}</button>
      ))}
    </div>
  );
  return host ? createPortal(tabs, host) : tabs;
}
