import { useEffect, useState } from 'react';
import { supabase } from '../supabaseClient.js';
import Button from '../components/Button.jsx';
import Skeleton from '../components/Skeleton.jsx';
import { isClaudeRedirect } from './oauthRedirect.js';
import styles from './NotAdvisor.module.css';

const LINK_ICON = (
  <svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
    <path d="M10 14a4 4 0 0 0 6 .4l3-3a4 4 0 0 0-5.7-5.7l-1.5 1.5" />
    <path d="M14 10a4 4 0 0 0-6-.4l-3 3a4 4 0 0 0 5.7 5.7l1.5-1.5" />
  </svg>
);

export default function ConnectClaude({ authorizationId, email }) {
  const [state, setState] = useState('loading');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    supabase.auth.oauth.getAuthorizationDetails(authorizationId).then(({ data, error }) => {
      if (cancelled) return;
      if (error || !data) return setState('error');
      if (data.redirect_url) return isClaudeRedirect(data.redirect_url) ? window.location.assign(data.redirect_url) : setState('blocked');
      setState(isClaudeRedirect(data.redirect_uri) ? 'ask' : 'blocked');
    });
    return () => { cancelled = true; };
  }, [authorizationId]);

  async function decide(approve) {
    setBusy(true);
    const act = approve ? 'approveAuthorization' : 'denyAuthorization';
    const { data, error } = await supabase.auth.oauth[act](authorizationId, { skipBrowserRedirect: true });
    if (error || !isClaudeRedirect(data?.redirect_url)) { setBusy(false); return setState('error'); }
    window.location.assign(data.redirect_url);
  }

  return (
    <div className={styles.wrap} dir="rtl">
      <div className={styles.card}>
        <div className={styles.mark} aria-hidden="true">{LINK_ICON}</div>
        {state === 'loading' ? <Skeleton height="64px" radius="14px" /> : state === 'ask' ? (
          <>
            <h1 className={styles.title}>לחבר את Claude לפלטפורמה?</h1>
            <p className={styles.text}>
              Claude יוכל לקרוא את רשימת הלקוחות, התקציבים, המשימות והפגישות של <b className={styles.email}>{email}</b>. הוא לא יוכל לשנות או למחוק.
            </p>
            <p className={styles.text}>אשר רק אם התחלת עכשיו את החיבור בעצמך מתוך Claude, ורק אם הלקוחות שלך הסכימו לכך. אם מישהו שלח לך את הקישור הזה, לחץ ביטול: אישור ייתן לו גישה לנתוני הלקוחות.</p>
            <Button className={styles.cta} onClick={() => decide(true)} disabled={busy}>אשר חיבור</Button>
            <Button variant="ghost" className={styles.cta} onClick={() => decide(false)} disabled={busy}>ביטול</Button>
          </>
        ) : (
          <>
            <h1 className={styles.title}>{state === 'blocked' ? 'החיבור נחסם' : 'החיבור לא הצליח'}</h1>
            <p className={styles.text}>{state === 'blocked' ? 'הבקשה לא הגיעה מ-Claude, ולכן לא אושרה.' : 'ייתכן שפג תוקף הבקשה. התחל את החיבור מחדש מתוך Claude.'}</p>
          </>
        )}
      </div>
    </div>
  );
}
