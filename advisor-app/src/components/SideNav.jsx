import { useState } from 'react';
import Logo from './Logo.jsx';
import AccessibilityButton from './AccessibilityButton.jsx';
import LegalLinks from './LegalLinks.jsx';
import styles from './SideNav.module.css';

export default function SideNav({ nav, depts, activeNav, onNavChange, footer, logoUrl, workspace = 'advisor', onWorkspaceChange }) {
  const [closed, setClosed] = useState(null);
  const [compact, setCompact] = useState(() => localStorage.getItem('advisor_side_compact') === '1');
  const resize = next => {
    localStorage.setItem('advisor_side_compact', next ? '1' : '0');
    setCompact(next);
  };
  const toggle = d => {
    if (compact) {
      resize(false);
      setClosed(null);
      if (!d.open) d.onClick();
      return;
    }
    if (d.open) { setClosed(closed === d.key ? null : d.key); return; }
    setClosed(null);
    d.onClick();
  };
  const item = n => (
    <button key={n.key} type="button" className={styles.item + (n.key === activeNav ? ' ' + styles.itemOn : '')} onClick={() => onNavChange(n.key)} aria-current={n.key === activeNav ? 'page' : undefined} title={n.hint}>
      <span className={styles.icon} aria-hidden="true">{n.icon}</span>
      <span>{n.label}</span>
      {n.badge > 0 && <span className={styles.badge} aria-label={`${n.badge} ממתינים`}>{n.badge}</span>}
    </button>
  );
  return (
    <aside className={styles.side + (compact ? ' ' + styles.compact : '')}>
      <div className={styles.brand}><Logo size="sm" src={logoUrl} /><span>שקל שקל · יועץ</span>
        <button type="button" className={styles.resize} onClick={() => resize(!compact)} aria-expanded={!compact} aria-label={compact ? 'הרחבת התפריט' : 'צמצום התפריט'} title={compact ? 'הרחבת התפריט' : 'צמצום התפריט'}>
          <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={compact ? 'M15 6l-6 6 6 6' : 'M9 6l6 6-6 6'} /></svg>
        </button>
      </div>
      <div className={styles.modes}>
        <button type="button" className={styles.mode + (workspace === 'advisor' ? ' ' + styles.modeOn : '')} aria-pressed={workspace === 'advisor'} onClick={() => onWorkspaceChange?.('advisor')}>יועץ</button>
        <button type="button" className={styles.mode + (workspace === 'personal' ? ' ' + styles.modeOn : '')} aria-pressed={workspace === 'personal'} onClick={() => onWorkspaceChange?.('personal')}>אישי</button>
      </div>
      <nav className={styles.nav} aria-label="ניווט מחלקה">
        {depts ? depts.map(d => {
          const open = !compact && d.open && closed !== d.key;
          return (
          <div key={d.key}>
            <button type="button" className={styles.dept + (open ? ' ' + styles.deptOpen : '') + (d.open ? ' ' + styles.deptOn : '')} onClick={() => toggle(d)} aria-expanded={open}>
              <span className={styles.icon} aria-hidden="true">{d.icon}</span>
              <span>{d.label}</span>
              {!open && d.badge > 0 && <span className={styles.badge} aria-label={`${d.badge} ממתינים`}>{d.badge}</span>}
              <svg className={styles.chevron} viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6" /></svg>
            </button>
            {open && <div className={styles.deptItems}>{nav.map(item)}</div>}
          </div>
          );
        }) : nav.map((n, i) => (
          <div key={n.key}>
            {n.groupLabel && <div className={styles.group + (i === 0 ? ' ' + styles.groupFirst : '')}>{n.groupLabel}</div>}
            {item(n)}
          </div>
        ))}
      </nav>
      {footer && <div className={styles.footer}>{footer}</div>}
      <div className={styles.legal}><LegalLinks /></div>
      <AccessibilityButton />
    </aside>
  );
}
