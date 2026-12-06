import { useCallback, useEffect, useRef, useState } from 'react';
import { subscribeToast } from '../toast.js';
import styles from './Toaster.module.css';

const ICONS = {
  success: <svg viewBox="0 0 24 24" width="10" height="10" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5" /></svg>,
  error: <svg viewBox="0 0 24 24" width="10" height="10" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12" /></svg>,
  info: <svg viewBox="0 0 24 24" width="10" height="10" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 8v6M12 17.5v.01" /></svg>
};

const EXIT_MS = 220;
const ACTION_MS = 7000;

export default function Toaster() {
  const [items, setItems] = useState([]);
  const [leaving, setLeaving] = useState(() => new Set());
  const timersRef = useRef(new Set());

  function setTrackedTimeout(fn, ms) {
    const id = setTimeout(() => { timersRef.current.delete(id); fn(); }, ms);
    timersRef.current.add(id);
  }

  const dismiss = useCallback(id => {
    setLeaving(prev => new Set(prev).add(id));
    setTrackedTimeout(() => {
      setItems(prev => prev.filter(i => i.id !== id));
      setLeaving(prev => { const next = new Set(prev); next.delete(id); return next; });
    }, EXIT_MS);
  }, []);

  useEffect(() => {
    const timers = timersRef.current;
    const unsubscribe = subscribeToast(item => {
      if (item.clear) { setItems([]); setLeaving(new Set()); return; }
      setItems(prev => (!item.action && prev.some(p => !p.action && p.message === item.message && p.kind === item.kind) ? prev : [...prev, item]));
      setTrackedTimeout(() => dismiss(item.id), item.action ? ACTION_MS : 3200);
    });
    return () => {
      unsubscribe();
      timers.forEach(clearTimeout);
      timers.clear();
    };
  }, [dismiss]);

  if (!items.length) return null;

  return (
    <div className={styles.wrap} dir="rtl" role="status" aria-live="polite" aria-atomic="true">
      {items.map(i => (
        <div key={i.id} className={styles.toast + ' ' + styles[i.kind] + (leaving.has(i.id) ? ' ' + styles.toastLeaving : '')}>
          <span className={styles.icon}>{ICONS[i.kind] || ICONS.info}</span>
          <span>{i.message}</span>
          {i.action && (
            <button
              type="button"
              className={styles.undo}
              onClick={async e => {
                const button = e.currentTarget;
                button.disabled = true;
                const ok = await i.action.onClick();
                if (ok === false) { button.disabled = false; return; }
                dismiss(i.id);
              }}
            >
              {i.action.label}
            </button>
          )}
          {i.action && (
            <button type="button" className={styles.close} aria-label="סגור" onClick={() => dismiss(i.id)}>
              <svg viewBox="0 0 24 24" width="10" height="10" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12" /></svg>
            </button>
          )}
        </div>
      ))}
    </div>
  );
}
