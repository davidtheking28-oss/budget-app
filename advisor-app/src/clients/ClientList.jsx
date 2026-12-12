import { supabase } from '../supabaseClient.js';
import { useClientList } from './useClientList.js';
import { useProspects } from './useProspects.js';
import Skeleton from '../components/Skeleton.jsx';
import ErrorState from '../components/ErrorState.jsx';
import { toast } from '../toast.js';
import styles from './ClientList.module.css';
import ClientsTable from '../business/ClientsTable.jsx';

export default function ClientList({ advisorId, onSelect }) {
  const { clients, loading, error, reload } = useClientList(advisorId);
  const { loading: prospectsLoading, error: prospectsError } = useProspects(advisorId);
  async function removeClient(id) {
    const { error } = await supabase.from('advisor_clients').delete().eq('id', id).eq('advisor_id', advisorId);
    if (error) { toast('שגיאה בניתוק הלקוח', 'error'); return; }
    toast('הלקוח נותק', 'success');
    reload();
  }

  if (error) return <ErrorState onRetry={reload} />;

  if (loading || (prospectsLoading && !prospectsError)) {
    return (
      <div>
        <Skeleton height="64px" radius="14px" style={{ marginBottom: 36 }} />
        {[0, 1, 2].map(i => (
          <Skeleton key={i} height="64px" radius="10px" style={{ marginBottom: 12 }} />
        ))}
      </div>
    );
  }

  return (
    <div>
      {!clients.length ? (
        <div className={styles.empty}>
          <div className={styles.emptyMark}>
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <circle cx="12" cy="8" r="4" />
              <path d="M4 20c0-4 3.5-6.5 8-6.5s8 2.5 8 6.5" />
            </svg>
          </div>
          <div className={styles.emptyTitle}>אין עדיין לקוחות מחוברים</div>
          <div className={styles.emptyText}>שלח ללקוח את קישור ההרשמה ממסך "אישור לקוחות". אחרי שיירשם ותאשר אותו, הוא יופיע כאן</div>
        </div>
      ) : (
        <ClientsTable advisorId={advisorId} clients={clients} onOpen={r => onSelect(r.client_id, r.client_email)} onRemove={removeClient} />
      )}

    </div>
  );
}
