import { useCallback, useEffect, useState } from 'react';
import { supabase } from '../supabaseClient.js';
import { toast } from '../toast.js';
import ErrorState from '../components/ErrorState.jsx';
import Skeleton from '../components/Skeleton.jsx';
import styles from './Business.module.css';

export default function ConnectedApps() {
  const [grants, setGrants] = useState(null);
  const [loadError, setLoadError] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoadError(false);
    const { data, error } = await supabase.auth.oauth.listGrants();
    if (error) return setLoadError(true);
    setGrants(data || []);
  }, []);

  useEffect(() => { load(); }, [load]);

  async function disconnect(clientId) {
    setBusy(true);
    const { error } = await supabase.auth.oauth.revokeGrant({ clientId });
    setBusy(false);
    if (error) return toast('הניתוק לא הצליח, נסה שוב', 'error');
    toast('החיבור נותק', 'success');
    load();
  }

  if (loadError) return <ErrorState message="לא הצלחנו לטעון את החיבורים" onRetry={load} />;
  if (grants === null) return <Skeleton height="100px" />;

  return (
    <section className={styles.card} style={{ padding: 'var(--space-4)' }}>
      <div className={styles.formStack}>
        <h2 className={styles.sectionHeading}>חיבורים לחשבון</h2>
        <p className={styles.cardSub}>שירותים שקיבלו ממך גישה לקריאת נתוני הלקוחות. אם יש כאן חיבור שלא אישרת, נתק אותו.</p>
        {grants.length === 0 && <p className={styles.note} style={{ margin: 0 }}>אין שירותים מחוברים.</p>}
        {grants.map(({ client, granted_at }) => (
          <div key={client.id} className={styles.toolbar}>
            <b>{client.name}</b>
            <span className={styles.rowMeta}>אושר ב־{new Date(granted_at).toLocaleDateString('he-IL')}</span>
            <button type="button" className={styles.btnGhost} disabled={busy} onClick={() => disconnect(client.id)}>נתק</button>
          </div>
        ))}
      </div>
    </section>
  );
}
