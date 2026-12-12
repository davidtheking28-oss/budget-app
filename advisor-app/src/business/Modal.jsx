import { useEffect, useLayoutEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import styles from './Business.module.css';
import { fadeOutCopy } from '../motion.js';

export default function Modal({ title, onClose, children, wide = false }) {
  const ref = useRef(null);
  const typedRef = useRef(false);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const overlayRef = useRef(null);
  useLayoutEffect(() => {
    const node = overlayRef.current;
    return () => fadeOutCopy(node);
  }, []);
  useEffect(() => {
    const previous = document.activeElement;
    (ref.current?.querySelector('input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled])') || ref.current?.querySelector('button'))?.focus();
    const onKey = e => {
      if (e.key === 'Escape') closeRef.current();
      if (e.key !== 'Tab') return;
      const controls = [...ref.current.querySelectorAll('button:not([disabled]),input:not([disabled]):not([type="hidden"]),select:not([disabled]),textarea:not([disabled]),a[href],[tabindex]:not([tabindex="-1"])')].filter(el => el.tabIndex >= 0 && el.getClientRects().length);
      const first = controls[0];
      const last = controls[controls.length - 1];
      if (!first) { e.preventDefault(); ref.current.focus(); return; }
      if (!ref.current.contains(document.activeElement) || (e.shiftKey ? document.activeElement === first : document.activeElement === last)) {
        e.preventDefault();
        (e.shiftKey ? last : first).focus();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('keydown', onKey); previous?.focus?.(); };
  }, []);
  return createPortal(
    <div ref={overlayRef} className={styles.overlay} dir="rtl" onMouseDown={e => { if (e.target === e.currentTarget && !typedRef.current) onClose(); }}>
      <div className={styles.modal + (wide ? ' ' + styles.modalWide : '')} role="dialog" tabIndex={-1} aria-modal="true" aria-label={title} ref={ref} onChange={() => { typedRef.current = true; }}>
        <div className={styles.modalHead}>
          <h3 className={styles.cardTitle}>{title}</h3>
          <button type="button" className={styles.iconBtn} onClick={onClose} aria-label="סגור"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18" /></svg></button>
        </div>
        <div className={styles.modalBody}>{children}</div>
      </div>
    </div>,
    document.body
  );
}
