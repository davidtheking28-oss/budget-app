import { useRef, useState } from 'react';
import { useBizRecords } from './useBizRecords.js';
import { IDEA_POOL, IDEA_TOPICS } from './videoIdeasPool.js';
import { todayIso } from './bizMath.js';
import HeaderAction from './HeaderAction.jsx';
import Modal from './Modal.jsx';
import Skeleton from '../components/Skeleton.jsx';
import ErrorState from '../components/ErrorState.jsx';
import DeleteButton from '../components/DeleteButton.jsx';
import { toast } from '../toast.js';
import { icons } from './BusinessNav.jsx';
import styles from './Business.module.css';
import layout from './VideoIdeas.module.css';

const STATUSES = [
  { key: 'idea', label: 'רעיון', dot: 'var(--text3)', hint: 'עוד אין כאן רעיונות. אפשר לקחת אחד מהמאגר למטה בלחיצה.' },
  { key: 'filmed', label: 'בצילום', dot: 'var(--accent)', hint: 'אין כרגע סרטונים בצילום. כשמתחילים לעבוד על רעיון, מעדכנים את הסטטוס שלו.' },
  { key: 'published', label: 'פורסם', dot: 'var(--green)', hint: 'סרטונים שסומנו כפורסמו יופיעו כאן, וגם במסך "סרטונים" עם המספרים שלהם.' }
];

function ideaTitle(text) {
  const head = text.trim().split(/\n|:|—|[.?!](?=\s|$)/)[0].trim() || text.trim();
  const words = head.split(/\s+/);
  return words.length > 6 ? words.slice(0, 6).join(' ') + '…' : head;
}

export default function VideoIdeas({ advisorId }) {
  const { records, loading, error, reload, add, update, remove } = useBizRecords(advisorId, 'video_idea');
  const [modal, setModal] = useState(false);
  const [openId, setOpenId] = useState(null);
  const addingRef = useRef(false);
  const [adding, setAdding] = useState(false);
  const [saveError, setSaveError] = useState(false);
  const [text, setText] = useState('');
  const [topic, setTopic] = useState('');
  const [offset, setOffset] = useState(0);
  const [poolOpen, setPoolOpen] = useState(true);
  const [visibleCount, setVisibleCount] = useState(12);

  if (error) return <ErrorState onRetry={reload} />;
  if (loading) return <Skeleton height="220px" radius="18px" />;

  const ideas = records.map(r => ({ id: r.id, ...r.data }));
  const taken = new Set(ideas.map(i => i.text));
  const opened = ideas.find(i => i.id === openId);
  const available = IDEA_POOL.filter(p => !taken.has(p.text));
  const pool = available.filter(p => !topic || p.topic === topic);
  const daily = available.length ? available[(new Date().getDate() + offset) % available.length] : null;
  const topicCount = t => available.filter(p => p.topic === t).length;

  async function addIdea(value, ideaTopic = '') {
    if (addingRef.current) return false;
    addingRef.current = true;
    setAdding(true);
    setSaveError(false);
    try {
      const row = await add({ text: value, topic: ideaTopic, status: 'idea' });
      if (!row) setSaveError(true);
      return !!row;
    } catch {
      setSaveError(true);
      return false;
    } finally {
      addingRef.current = false;
      setAdding(false);
    }
  }

  async function submit(e) {
    e.preventDefault();
    if (!text.trim()) { toast('כתוב את הרעיון', 'error'); return; }
    if (await addIdea(text.trim())) { setText(''); setModal(false); }
  }

  return (
    <div className={styles.stack}>
      <HeaderAction><button type="button" className={styles.btn} onClick={() => setModal(true)}>+ רעיון חדש</button></HeaderAction>

      {saveError && !modal && <p className={styles.fieldError} role="alert">הרעיון לא נשמר. אפשר לנסות להוסיף אותו שוב.</p>}
      <div className={styles.grid3 + ' ' + layout.board}>
        {STATUSES.map(s => {
          const list = ideas.filter(i => i.status === s.key);
          return (
            <section key={s.key} className={styles.card + ' ' + layout.column} aria-label={s.label}>
              <div className={styles.cardHead}>
                <h3 className={styles.cardTitle}><span style={{ display: 'inline-block', width: 9, height: 9, borderRadius: '50%', background: s.dot, marginInlineEnd: 8 }} aria-hidden="true" />{s.label}</h3>
                <span className={styles.cardSub}>{list.length}</span>
              </div>
              {list.length === 0 ? <div className={layout.emptyColumn}>{s.hint}</div> : (
                <ul className={styles.rowList}>
                  {list.map(i => (
                    <li key={i.id} className={styles.rowItem + ' ' + layout.ideaRow}>
                      <button type="button" className={layout.ideaOpen} aria-haspopup="dialog" onClick={() => setOpenId(i.id)}>
                        <span className={styles.rowTitle}>{ideaTitle(i.text)}</span>
                        {i.topic && <span className={styles.tag}>{i.topic}</span>}
                      </button>
                      <DeleteButton title={'מחק רעיון: ' + ideaTitle(i.text)} onClick={() => remove(i.id, 'הרעיון נמחק')} />
                    </li>
                  ))}
                </ul>
              )}
            </section>
          );
        })}
      </div>

      <section className={styles.card + ' ' + layout.daily}>
        <div className={styles.toolbar}><span className={styles.cardSub}>הצעה מהמאגר</span>{daily && <span className={styles.tag}>{daily.topic}</span>}</div>
        {daily ? (
          <>
            <h3 className={styles.cardTitle + ' ' + layout.dailyTitle}>{daily.text}</h3>
            <div className={styles.toolbar}>
              <button type="button" className={styles.btn} disabled={adding} onClick={() => addIdea(daily.text, daily.topic)}>הוסף לרעיונות שלי</button>
              <button type="button" className={styles.btnGhost} onClick={() => setOffset(o => o + 1)}>רעיון אחר</button>
            </div>
          </>
        ) : <div className={styles.empty}>הוספת את כל הרעיונות מהמאגר</div>}
      </section>

      <section className={styles.card}>
        <div className={styles.cardHead}>
          <div className={styles.toolbar}>
            <span className={styles.iconTile} aria-hidden="true">{icons.bulb}</span>
            <div><h3 className={styles.cardTitle}>מאגר השראה</h3><p className={styles.cardSub}>{available.length} רעיונות מוכנים לסרטונים, לפי נושא. הוספה לרעיונות מעבירה את הרעיון ללוח שלך.</p></div>
          </div>
          <button type="button" className={styles.iconBtn} aria-expanded={poolOpen} aria-label={poolOpen ? 'כווץ את המאגר' : 'הרחב את המאגר'} onClick={() => setPoolOpen(o => !o)}>{poolOpen ? '⌃' : '⌄'}</button>
        </div>
        {poolOpen && (
          <>
            <div className={styles.pills} role="group" aria-label="נושא">
              <button type="button" className={!topic ? styles.pillOn : styles.pill} aria-pressed={!topic} onClick={() => { setTopic(''); setVisibleCount(12); }}>הכל <span className={styles.pillCount}>{available.length}</span></button>
              {IDEA_TOPICS.map(t => <button key={t} type="button" className={topic === t ? styles.pillOn : styles.pill} aria-pressed={topic === t} onClick={() => { setTopic(t); setVisibleCount(12); }}>{t} <span className={styles.pillCount}>{topicCount(t)}</span></button>)}
            </div>
            {pool.length === 0 ? <div className={styles.empty}>אין רעיונות בנושא הזה</div> : (
              <div className={layout.poolGrid}>
                {pool.slice(0, visibleCount).map(p => (
                  <div key={p.text} className={layout.poolItem}>
                    <span className={styles.rowMeta}>{p.topic}</span>
                    <span className={styles.rowTitle} style={{ flex: 1 }}>{p.text}</span>
                    <button type="button" className={styles.btnGhost} style={{ alignSelf: 'flex-start' }} disabled={adding} onClick={() => addIdea(p.text, p.topic)}>הוסף לרעיונות</button>
                  </div>
                ))}
              </div>
            )}
            <div className={styles.reportToolbar}>
              <span className={styles.cardSub} role="status">מוצגים {Math.min(visibleCount, pool.length)} מתוך {pool.length} רעיונות</span>
              {pool.length > visibleCount && <button type="button" className={styles.btnGhost} onClick={() => setVisibleCount(count => count + 12)}>הצג עוד רעיונות</button>}
            </div>
          </>
        )}
      </section>

      {opened && (
        <Modal title={ideaTitle(opened.text)} onClose={() => setOpenId(null)}>
          <div className={styles.formGrid}>
            <p className={layout.fullText}>{opened.text}</p>
            <label className={styles.fieldLabel}>סטטוס
              <select className={styles.select} value={opened.status} onChange={e => update(opened.id, { status: e.target.value, ...(e.target.value === 'published' && !opened.publishedAt && { publishedAt: todayIso() }) })}>
                {STATUSES.map(o => <option key={o.key} value={o.key}>{o.label}</option>)}
              </select>
            </label>
          </div>
        </Modal>
      )}

      {modal && (
        <Modal title="רעיון חדש" onClose={() => setModal(false)}>
          <form className={styles.formGrid} onSubmit={submit} aria-busy={adding}>
            <label className={styles.fieldLabel}>על מה הסרטון<textarea className={styles.input + ' ' + styles.textarea} rows={3} aria-label="על מה הסרטון" placeholder="הנושא, המסר המרכזי או שאלה שהסרטון יענה עליה" value={text} onChange={e => setText(e.target.value)} /></label>
            {saveError && <p className={styles.fieldError} role="alert">הרעיון לא נשמר. הטקסט נשאר בטופס. אפשר לנסות שוב.</p>}
            <div className={styles.formActions}>
              <button type="submit" className={styles.btn} disabled={adding}>{adding ? 'שומר…' : 'הוסף רעיון'}</button>
              <button type="button" className={styles.btnGhost} onClick={() => setModal(false)}>ביטול</button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}
