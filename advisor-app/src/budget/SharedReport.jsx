import { useEffect, useState } from 'react';
import { supabase } from '../supabaseClient.js';
import { monthSummary, effectiveLimit } from './budgetMath.js';
import { planView } from './planHistory.js';
import { catLabel } from '../categories.js';
import { computeInsights } from './insights.js';
import { initials } from '../clientIdentity.js';
import { brandStyle } from '../brandColor.js';
import Logo from '../components/Logo.jsx';
import ErrorState from '../components/ErrorState.jsx';
import Button from '../components/Button.jsx';
import Skeleton from '../components/Skeleton.jsx';
import { MONTH_NAMES, getMonthTx } from './monthUtils.js';
import styles from './Report.module.css';
import { fmt } from '../format.js';

// The public counterpart of Report.jsx: no session, no Shell, no client
// context — just the RPC result rendered read-only. Kept as its own small
// component rather than folded into Report.jsx so the authenticated path
// stays untouched; the markup below intentionally mirrors it.
export default function SharedReport({ token }) {
  const [payload, setPayload] = useState(undefined); // undefined = loading, null = error
  useEffect(() => {
    let cancelled = false;
    supabase.rpc('get_shared_report', { p_token: token }).then(({ data, error }) => {
      if (cancelled) return;
      if (error || !data?.found) { setPayload(null); return; }
      setPayload(data);
    });
    return () => { cancelled = true; };
  }, [token]);

  if (payload === undefined) {
    return (
      <div style={{ padding: 24, maxWidth: 720, margin: '0 auto' }}>
        <Skeleton height="48px" radius="12px" style={{ marginBottom: 20 }} />
        <Skeleton height="200px" radius="14px" />
      </div>
    );
  }
  if (payload === null) {
    return <ErrorState message="הקישור לא נמצא, שבוטל על ידי היועץ או שפג תוקפו" />;
  }

  const { year, month, client_email: email, advisor_display_name: advisorName, advisor_logo_url: logoUrl, advisor_brand_color: brandColor, data } = payload;
  const summary = monthSummary(data, year, month);
  const insights = computeInsights(data, year, month);
  const budgets = planView(data, year, month).budgets || {};
  const saved = getMonthTx(data?.transactions, year, month).filter(t => t.type === 'saving' && t.cat !== 'ליווי פיננסי').reduce((s, t) => s + (parseFloat(t.amount) || 0), 0);
  const flow = summary.net - saved;
  const cats = Object.keys(budgets).filter(c => budgets[c]).sort();

  return (
    <div className={styles.page} dir="rtl" style={brandStyle(brandColor)}>
      <div className={styles.printButton}>
        <Button onClick={() => window.print()}>הדפס</Button>
      </div>
      <div className={styles.header}>
        <div className={styles.titleRow}>
          {logoUrl ? <img className={styles.advisorLogo} src={logoUrl} width="26" height="26" alt="" /> : <Logo size="sm" />}
          <div>
            <h1 className={styles.title}>{advisorName ? `${advisorName} · דוח חודשי` : 'דוח חודשי'}</h1>
            <div className={styles.sub + ' ' + styles.clientRow}>
              <span className={styles.clientAvatar} aria-hidden="true">{initials(email)}</span>
              {email}
            </div>
          </div>
        </div>
        <div className={styles.sub}>{MONTH_NAMES[month]} {year}</div>
      </div>

      <div className={styles.statsRow}>
        <div className={styles.stat}><div className={styles.statLabel}>הכנסות</div><div className={styles.statValue + ' ' + styles.income}>{fmt(summary.income)}</div></div>
        <div className={styles.stat}><div className={styles.statLabel}>הוצאות</div><div className={styles.statValue + ' ' + styles.expense}>{fmt(summary.expense)}</div></div>
        {saved > 0 && <div className={styles.stat}><div className={styles.statLabel}>חיסכון והשקעות</div><div className={styles.statValue}>{fmt(saved)}</div></div>}
        <div className={styles.stat}><div className={styles.statLabel}>מה נכנס לחשבון</div><div className={styles.statValue + ' ' + (flow < 0 ? styles.expense : styles.net)}>{fmt(flow)}</div></div>
      </div>

      {cats.length > 0 && (
        <>
          <h2 className={styles.sectionTitle}>תקציב מול בפועל</h2>
          <table>
            <thead><tr><th>קטגוריה</th><th>תקציב</th><th>בפועל</th></tr></thead>
            <tbody>
              {cats.map(c => (
                <tr key={c}>
                  <td>{catLabel(c)}</td>
                  <td>{fmt(effectiveLimit(data, c, year, month))}</td>
                  <td>{fmt(summary.spentByCat[c] || 0)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}

      {insights.length > 0 && (
        <>
          <h2 className={styles.sectionTitle}>תובנות</h2>
          {insights.map((ins, i) => <div key={i} className={styles.insight}>{ins.text}</div>)}
        </>
      )}

      {(data.goals || []).length > 0 && (
        <>
          <h2 className={styles.sectionTitle}>יעדי חיסכון</h2>
          <table>
            <thead><tr><th>יעד</th><th>נחסך</th><th>מטרה</th></tr></thead>
            <tbody>
              {data.goals.map(g => (
                <tr key={g.id}><td>{g.name}</td><td>{fmt(g.saved || 0)}</td><td>{fmt(g.target || 0)}</td></tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </div>
  );
}
