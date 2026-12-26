import { useEffect, useState } from 'react';
import { supabase } from '../supabaseClient.js';
import { toast } from '../toast.js';
import { screenCache } from '../screenCache.js';
import Skeleton from '../components/Skeleton.jsx';
import ErrorState from '../components/ErrorState.jsx';
import styles from './Business.module.css';
import docs from './ClientDocuments.module.css';
import { DOC_KINDS, docsMissing, docsMonthLabel, docsMonths, docsRequired } from './clientDocuments.js';

const IMAGE = /\.(png|jpe?g|webp|gif)$/i;

const countLabel = n => n === 1 ? 'קובץ אחד' : `${n} קבצים`;

export default function ClientDocuments({ advisorId, clientId, client, onChanged }) {
  const cacheKey = 'documents|' + clientId;
  const [all, setRows] = useState(screenCache.get(cacheKey) || null);
  const [previews, setPreviews] = useState({});
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [refreshed, setRefreshed] = useState(0);

  useEffect(() => {
    const refresh = () => { if (!document.hidden) setRefreshed(n => n + 1); };
    window.addEventListener('focus', refresh);
    const timer = window.setInterval(refresh, 60000);
    return () => { window.removeEventListener('focus', refresh); window.clearInterval(timer); };
  }, []);

  useEffect(() => { setRows(screenCache.get(cacheKey) || null); setPreviews({}); }, [clientId, attempt, cacheKey]);

  useEffect(() => {
    let cancelled = false;
    setError(false);
    supabase.from('client_documents').select('id, kind, period_month, path, file_name, size, removed_at').eq('client_id', clientId).order('created_at')
      .then(async ({ data, error: err }) => {
        if (cancelled) return;
        if (err) { setError(true); return; }
        screenCache.set(cacheKey, data || []);
        setRows(data || []);
        const images = (data || []).filter(r => IMAGE.test(r.file_name)).map(r => r.path);
        if (!images.length) return;
        const signed = await supabase.storage.from('client-documents').createSignedUrls(images, 600);
        if (!cancelled && signed.data) setPreviews(Object.fromEntries(signed.data.filter(item => item.signedUrl).map(item => [item.path, item.signedUrl])));
      });
    return () => { cancelled = true; };
  }, [clientId, attempt, refreshed, cacheKey]);

  async function setWaived(docs_waived) {
    const { error: err } = await supabase.from('advisor_clients').update({ docs_waived }).eq('id', client.id).eq('advisor_id', advisorId);
    if (err) { toast('לא הצלחנו לשמור, נסה שוב', 'error'); return; }
    toast(docs_waived ? 'סומן שקיבלת את המסמכים' : 'הסימון בוטל, המשימה חזרה ללקוח', 'success');
    onChanged();
  }

  async function openFile(file) {
    const viewable = IMAGE.test(file.file_name) || /\.pdf$/i.test(file.file_name);
    const tab = viewable ? window.open('', '_blank') : null;
    if (tab) tab.opener = null;
    const { data, error: err } = await supabase.storage.from('client-documents').createSignedUrl(file.path, 120, viewable ? undefined : { download: file.file_name });
    if (err || !data?.signedUrl) { tab?.close(); toast('לא הצלחנו לפתוח את הקובץ'); return; }
    if (tab) tab.location.href = data.signedUrl;
    else if (viewable) toast('הדפדפן חסם את פתיחת החלון');
    else window.location.assign(data.signedUrl);
  }

  if (error) return <ErrorState onRetry={() => setAttempt(n => n + 1)} />;
  if (!all) return <Skeleton height="220px" radius="18px" />;

  const rows = all.filter(r => !r.removed_at);
  const removed = all.filter(r => r.removed_at);
  const removedList = removed.length > 0 && (
    <div className={docs.removed}>
      <h3 className={docs.removedTitle}>קבצים שהלקוח הסיר</h3>
      <ul className={docs.removedList}>
        {removed.map(file => (
          <li key={file.id}>
            <button type="button" className={docs.removedFile} onClick={() => openFile(file)}>{file.file_name}</button>
            <span>{DOC_KINDS.find(k => k.key === file.kind).label} {docsMonthLabel(file.period_month)} · הוסר ב־{new Date(file.removed_at).toLocaleDateString('he-IL')}</span>
          </li>
        ))}
      </ul>
    </div>
  );
  const required = docsRequired(client) ? docsMonths(client.created_at) : [];
  const waiveButton = docsRequired({ ...client, docs_waived: false }) && (
    <button type="button" className={styles.btnGhost} onClick={() => setWaived(!client.docs_waived)}>{client.docs_waived ? 'ביטול הסימון שקיבלתי' : 'קיבלתי את המסמכים'}</button>
  );

  if (!required.length && !all.length) {
    return (
      <section className={styles.card}>
        <div className={styles.emptyState}><span>{client?.docs_waived ? 'סימנת שקיבלת את המסמכים מהלקוח.' : 'הלקוח הזה לא נדרש להעלות מסמכי פתיחה.'}</span>{waiveButton}</div>
      </section>
    );
  }

  const months = [...new Set([...required, ...rows.map(r => r.period_month)])].sort();
  const twins = file => rows.filter(r => r.size === file.size && (r.kind !== file.kind || r.period_month !== file.period_month));
  const slotName = r => `${DOC_KINDS.find(k => k.key === r.kind).label} ${docsMonthLabel(r.period_month)}`;
  const doubled = new Set(rows.filter(r => twins(r).length).map(r => r.size)).size;
  const missing = docsMissing(rows, required);
  const missingText = missing.map(item => {
    const [kind, month] = item.split('|');
    return `${DOC_KINDS.find(k => k.key === kind).label} ${docsMonthLabel(month)}`;
  }).join(' · ');

  return (
    <section className={docs.panel}>
      <div className={docs.summary}>
        <span className={docs.total}>{rows.length ? `הועלו ${countLabel(rows.length)}` : 'עדיין לא הועלו קבצים'}</span>
        {client?.docs_waived && <span className={docs.complete}>סימנת שקיבלת את המסמכים</span>}
        {required.length > 0 && <span className={missing.length ? docs.missingText : docs.complete}>{missing.length ? `חסר: ${missingText}` : 'כל המסמכים הנדרשים הועלו'}</span>}
        {waiveButton}
      </div>
      {doubled > 0 && <p className={docs.warning} role="status">{doubled === 1 ? 'קובץ אחד הועלה' : `${doubled} קבצים הועלו`} ביותר ממקום אחד (מסומנים בטבלה). כדאי לבדוק עם הלקוח מה עו"ש ומה אשראי.</p>}
      <div className={docs.head} aria-hidden="true">
        <span>חודש</span>
        {DOC_KINDS.map(kind => <span key={kind.key}>{kind.label}</span>)}
      </div>
      {months.map(month => (
        <div key={month} className={docs.line}>
          <h3 className={docs.month}>{docsMonthLabel(month)}</h3>
          {DOC_KINDS.map(kind => {
            const files = rows.filter(r => r.kind === kind.key && r.period_month === month);
            return (
              <div key={kind.key} className={docs.cell}>
                <span className={docs.cellKind}>{kind.label}</span>
                {!files.length && <span className={docs.none}>{required.includes(month) ? 'חסר' : '—'}</span>}
                {files.map((file, index) => {
                  const also = twins(file).map(slotName).join(', ');
                  return (
                  <button key={file.id} type="button" className={also ? `${docs.tile} ${docs.twin}` : docs.tile} title={also ? `${file.file_name} · אותו קובץ גם ב: ${also}` : file.file_name} aria-label={`פתיחה · ${kind.label} ${docsMonthLabel(month)} · ${file.file_name}`} onClick={() => openFile(file)}>
                    <span className={docs.thumb}>
                      <span className={docs.ext}>{file.file_name.split('.').pop().toUpperCase()}</span>
                      {previews[file.path] && <img src={previews[file.path]} alt="" loading="lazy" onError={event => { event.currentTarget.style.display = 'none'; }} />}
                    </span>
                    <span className={docs.number}>{index + 1}</span>
                    {also && <span className={docs.twinNote}>כפול</span>}
                  </button>
                  );
                })}
              </div>
            );
          })}
        </div>
      ))}
      {removedList}
    </section>
  );
}
