import { useState } from 'react';
import Button from './Button.jsx';
import { LegalPage } from './LegalLinks.jsx';
import styles from './CookieNotice.module.css';

const KEY = 'advisor_cookie_notice';

export default function CookieNotice() {
  const [seen, setSeen] = useState(() => {
    try { return localStorage.getItem(KEY) === '1'; } catch { return false; }
  });
  const [privacy, setPrivacy] = useState(false);
  if (seen) return null;

  const dismiss = () => {
    try { localStorage.setItem(KEY, '1'); } catch { /* storage unavailable */ }
    setSeen(true);
  };

  return (
    <>
      <div className={styles.bar} role="region" aria-label="הודעה על שמירת מידע בדפדפן">
        <p className={styles.text}>
          האתר שומר מידע בדפדפן לצורך התחברות והעדפות. אין עוגיות פרסום.{' '}
          <button type="button" className={styles.link} onClick={() => setPrivacy(true)}>מדיניות הפרטיות</button>
        </p>
        <Button onClick={dismiss}>הבנתי</Button>
      </div>
      {privacy && <LegalPage name="privacy" onClose={() => setPrivacy(false)} />}
    </>
  );
}
