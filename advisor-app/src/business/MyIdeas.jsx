import { useState } from 'react';
import { useBizRecords } from './useBizRecords.js';
import IdeaDialog, { STATUSES, ideaTitle } from './IdeaDialog.jsx';
import ErrorState from '../components/ErrorState.jsx';
import styles from './Business.module.css';
import layout from './VideoIdeas.module.css';

export default function MyIdeas({ advisorId }) {
  const { records, loading, error, reload, update } = useBizRecords(advisorId, 'video_idea');
  const [openId, setOpenId] = useState(null);

  if (error) return <ErrorState onRetry={reload} />;
  if (loading) return null;

  const ideas = records.map(r => ({ id: r.id, ...r.data }));
  const waiting = ideas.filter(i => i.status !== 'published');
  const opened = ideas.find(i => i.id === openId);

  return (
    <section className={styles.card + ' ' + layout.mine} aria-label="הרעיונות שלי">
      <div className={styles.cardHead}>
        <h3 className={styles.cardTitle}>הרעיונות שלי</h3>
        <span className={styles.cardSub}>{waiting.length}</span>
      </div>
      {waiting.length === 0 ? <div className={layout.emptyColumn}>אין רעיונות שמחכים. מוסיפים במסך "רעיונות לסרטונים".</div> : (
        <div className={layout.mineGrid}>
          {waiting.map(i => (
            <button key={i.id} type="button" className={layout.ideaOpen + ' ' + layout.mineItem} aria-haspopup="dialog" onClick={() => setOpenId(i.id)}>
              <span className={styles.rowTitle}>{ideaTitle(i.text)}</span>
              <span className={styles.rowMeta}>{STATUSES.find(s => s.key === i.status)?.label}</span>
            </button>
          ))}
        </div>
      )}
      {opened && <IdeaDialog idea={opened} update={update} onClose={() => setOpenId(null)} />}
    </section>
  );
}
