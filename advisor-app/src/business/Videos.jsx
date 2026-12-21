import { useRef, useState } from 'react';
import { useBizRecords } from './useBizRecords.js';
import { num, percentLabel, todayIso } from './bizMath.js';
import { compareBy, measureDate, METRICS, savedPerThousand, videoState, watchRate } from './videoStats.js';
import { IDEA_TOPICS } from './videoIdeasPool.js';
import HeaderAction from './HeaderAction.jsx';
import Modal from './Modal.jsx';
import Skeleton from '../components/Skeleton.jsx';
import ErrorState from '../components/ErrorState.jsx';
import DeleteButton from '../components/DeleteButton.jsx';
import { fmt, parseAmount } from '../format.js';
import styles from './Business.module.css';
import layout from './Videos.module.css';

const NETWORKS = ['אינסטגרם', 'טיקטוק', 'יוטיוב', 'פייסבוק'];
const KINDS = ['מקצועי', 'אישי'];
const CTAS = ['לעקוב', 'להגיב', 'לשלוח הודעה', 'לשמור או לשתף', 'בלי בקשה'];
const COMPARE = [{ key: 'topic', label: 'נושא' }, { key: 'contentKind', label: 'סוג' }, { key: 'cta', label: 'קריאה לפעולה' }];
const NUMBERS = [{ key: 'seconds', label: 'אורך (שניות)' }, { key: 'boost', label: 'קידום ממומן (₪)' }];
const TEXTS = ['text', 'description', 'folder', 'publishedAt', 'notes', 'hook', 'topic', 'contentKind', 'cta'];

const whole = value => Math.round(value).toLocaleString('he-IL');
const decimal = value => value.toLocaleString('he-IL', { maximumFractionDigits: 1 });
const shown = value => (value === undefined || value === null || value === '' ? '—' : whole(num(value)));
const dateLabel = iso => iso.split('-').reverse().join('.');

function VideoForm({ video, part, topics, onSave, onClose }) {
  const [form, setForm] = useState(() => ({
    ...Object.fromEntries(TEXTS.map(key => [key, video[key] || ''])),
    ...Object.fromEntries([...NUMBERS, ...METRICS].map(({ key }) => [key, video[key] ?? ''])),
    networks: video.networks || []
  }));
  const [invalid, setInvalid] = useState({});
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const details = part !== 'metrics';
  const metrics = part !== 'new';
  const numbers = [...(details ? NUMBERS : []), ...(metrics ? METRICS : [])];
  const set = (key, value) => { setForm(prev => ({ ...prev, [key]: value })); setInvalid(prev => ({ ...prev, [key]: false })); };

  async function submit(e) {
    e.preventDefault();
    if (saving) return;
    const patch = {};
    const wrong = {};
    if (details) {
      for (const key of TEXTS) patch[key] = form[key].trim();
      patch.networks = form.networks;
      if (!patch.text) wrong.text = true;
      if (patch.folder && !/^https?:\/\//i.test(patch.folder)) patch.folder = 'https://' + patch.folder;
    }
    for (const { key } of numbers) {
      const raw = String(form[key]).trim();
      const value = raw === '' ? null : parseAmount(raw);
      if (value !== null && !(value >= 0)) wrong[key] = true;
      patch[key] = value;
    }
    setInvalid(wrong);
    if (Object.keys(wrong).length) return;
    setSaving(true);
    setFailed(false);
    const saved = await onSave(patch);
    if (saved) { onClose(); return; }
    setSaving(false);
    setFailed(true);
  }

  const numberField = ({ key, label }) => (
    <label key={key} className={styles.fieldLabel}>{label}
      <input className={styles.input} inputMode="decimal" aria-invalid={!!invalid[key]} value={form[key]} onChange={e => set(key, e.target.value)} />
      {invalid[key] && <span className={styles.fieldError} role="alert">צריך להיות מספר</span>}
    </label>
  );

  const choice = (key, label, options) => (
    <label className={styles.fieldLabel}>{label}
      <select className={styles.select} value={form[key]} onChange={e => set(key, e.target.value)}>
        <option value="">לא נבחר</option>
        {options.map(option => <option key={option} value={option}>{option}</option>)}
      </select>
    </label>
  );

  return (
    <Modal title={part === 'new' ? 'סרטון חדש' : part === 'metrics' ? `מספרים: ${video.text}` : video.text} onClose={onClose} wide>
      <form className={styles.formGrid} onSubmit={submit} aria-busy={saving}>
        {details && (
          <>
            <label className={styles.fieldLabel}>שם הסרטון
              <input className={styles.input} aria-invalid={!!invalid.text} value={form.text} onChange={e => set('text', e.target.value)} />
              {invalid.text && <span className={styles.fieldError} role="alert">צריך לתת שם לסרטון</span>}
            </label>
            <label className={styles.fieldLabel}>משפט הפתיחה
              <input className={styles.input} placeholder="המשפט הראשון שאומרים בסרטון" value={form.hook} onChange={e => set('hook', e.target.value)} />
            </label>
            <label className={styles.fieldLabel}>תיאור הסרטון
              <textarea className={styles.input + ' ' + styles.textarea} rows={2} value={form.description} onChange={e => set('description', e.target.value)} />
            </label>
            <div className={layout.fields3}>
              <label className={styles.fieldLabel}>תאריך פרסום<input type="date" className={styles.input} value={form.publishedAt} onChange={e => set('publishedAt', e.target.value)} /></label>
              <label className={styles.fieldLabel}>נושא
                <input className={styles.input} list="video-topics" value={form.topic} onChange={e => set('topic', e.target.value)} />
                <datalist id="video-topics">{topics.map(topic => <option key={topic} value={topic} />)}</datalist>
              </label>
              {choice('contentKind', 'סוג', KINDS)}
              {choice('cta', 'קריאה לפעולה', CTAS)}
              {NUMBERS.map(numberField)}
            </div>
            <fieldset className={layout.networks}>
              <legend>איפה הסרטון עלה</legend>
              {NETWORKS.map(network => (
                <label key={network}>
                  <input type="checkbox" className={styles.check} checked={form.networks.includes(network)} onChange={e => set('networks', e.target.checked ? [...form.networks, network] : form.networks.filter(n => n !== network))} />
                  {network}
                </label>
              ))}
            </fieldset>
            <label className={styles.fieldLabel}>קישור לתיקיית הסרטון<input className={styles.input} dir="ltr" value={form.folder} onChange={e => set('folder', e.target.value)} /></label>
            <label className={styles.fieldLabel}>הערות מיוחדות<textarea className={styles.input + ' ' + styles.textarea} rows={2} value={form.notes} onChange={e => set('notes', e.target.value)} /></label>
          </>
        )}
        {metrics && (
          <>
            {details && <h4 className={styles.formSection}>מספרים מאינסטגרם</h4>}
            <p className={styles.cardSub}>ממלאים שבעה ימים אחרי הפרסום, כדי שההשוואה בין הסרטונים תהיה הוגנת. אם לא היה, כותבים 0.</p>
            <div className={layout.fields3}>{METRICS.map(numberField)}</div>
          </>
        )}
        {failed && <p className={styles.fieldError} role="alert">הסרטון לא נשמר. מה שכתבת נשאר בטופס, אפשר לנסות שוב.</p>}
        <div className={styles.formActions}>
          <button type="submit" className={styles.btn} disabled={saving}>{saving ? 'שומר…' : 'שמור'}</button>
          <button type="button" className={styles.btnGhost} onClick={onClose}>ביטול</button>
        </div>
      </form>
    </Modal>
  );
}

function Comparison({ videos }) {
  const [field, setField] = useState('topic');
  const rows = compareBy(videos, field);
  return (
    <section className={styles.card}>
      <div className={styles.cardHead}>
        <div>
          <h3 className={styles.cardTitle}>מה עובד הכי טוב</h3>
          <p className={styles.cardSub}>ממוצע לסרטון. נכללים רק סרטונים עם כל המספרים ובלי קידום ממומן.</p>
        </div>
        <div className={styles.segment} role="group" aria-label="השוואה לפי">
          {COMPARE.map(c => <button key={c.key} type="button" aria-pressed={field === c.key} className={field === c.key ? styles.segBtnOn : styles.segBtn} onClick={() => setField(c.key)}>{c.label}</button>)}
        </div>
      </div>
      {rows.length === 0 ? <div className={styles.empty}>ההשוואה תופיע אחרי שתמלא מספרים לסרטון הראשון</div> : (
        <>
          <div className={styles.tableWrap}>
            <table className={styles.table}>
              <thead><tr><th>{COMPARE.find(c => c.key === field).label}</th><th>סרטונים</th><th>צפיות</th><th>עוקבים חדשים</th><th>לידים</th></tr></thead>
              <tbody>
                {rows.map(row => (
                  <tr key={row.name}><td>{row.name}</td><td className={styles.num}>{row.count}</td><td className={styles.num}>{whole(row.views)}</td><td className={styles.num}>{decimal(row.follows)}</td><td className={styles.num}>{decimal(row.leads)}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
          {rows.some(row => row.count < 3) && <p className={styles.cardSub}>כשיש פחות משלושה סרטונים בשורה, מוקדם להסיק ממנה.</p>}
        </>
      )}
    </section>
  );
}

export default function Videos({ advisorId }) {
  const { records, loading, error, reload, add, update, remove } = useBizRecords(advisorId, 'video_idea');
  const [open, setOpen] = useState(null);
  const [onlyDue, setOnlyDue] = useState(false);
  const adding = useRef(false);

  if (error) return <ErrorState onRetry={reload} />;
  if (loading) return <Skeleton height="220px" radius="18px" />;

  const today = todayIso();
  const videos = records.filter(r => r.data.status === 'published').map(r => ({ ...r.data, id: r.id, state: videoState(r.data, today) }))
    .sort((a, b) => (b.publishedAt || '').localeCompare(a.publishedAt || ''));
  const due = videos.filter(v => v.state === 'due');
  const list = onlyDue ? due : videos;
  const topics = [...new Set([...IDEA_TOPICS, ...videos.map(v => v.topic).filter(Boolean)])];

  async function save(patch) {
    if (open.part !== 'new') return update(open.video.id, patch);
    if (adding.current) return false;
    adding.current = true;
    try { return !!(await add({ ...patch, status: 'published' })); } catch { return false; } finally { adding.current = false; }
  }

  const stateCell = video => {
    if (video.state === 'done') return <button type="button" className={styles.btnGhost} onClick={() => setOpen({ part: 'metrics', video })}>עדכון מספרים</button>;
    if (video.state === 'due') return <button type="button" className={styles.btn} onClick={() => setOpen({ part: 'metrics', video })}>מלא מספרים</button>;
    if (video.state === 'undated') return <button type="button" className={styles.btnGhost} onClick={() => setOpen({ part: 'edit', video })}>הוסף תאריך</button>;
    return <span className={styles.cardSub}>למלא ב־{dateLabel(measureDate(video.publishedAt))}</span>;
  };

  return (
    <div className={styles.stack}>
      <HeaderAction><button type="button" className={styles.btn} onClick={() => setOpen({ part: 'new', video: { publishedAt: today, networks: ['אינסטגרם'] } })}>+ סרטון חדש</button></HeaderAction>

      <section className={styles.card}>
        <div className={styles.cardHead}>
          <div>
            <h3 className={styles.cardTitle}>הסרטונים שפורסמו</h3>
            <p className={styles.cardSub}>לחיצה על שם הסרטון פותחת את כל הפרטים. רעיון שמסומן כ"פורסם" נכנס לכאן לבד.</p>
          </div>
          <div className={styles.pills} role="group" aria-label="סינון סרטונים">
            <button type="button" className={onlyDue ? styles.pill : styles.pillOn} aria-pressed={!onlyDue} onClick={() => setOnlyDue(false)}>הכול <span className={styles.pillCount}>{videos.length}</span></button>
            <button type="button" className={onlyDue ? styles.pillOn : styles.pill} aria-pressed={onlyDue} onClick={() => setOnlyDue(true)}>חסרים מספרים <span className={styles.pillCount}>{due.length}</span></button>
          </div>
        </div>
        {list.length === 0 ? <div className={styles.empty}>{onlyDue ? 'אין סרטונים שחסרים להם מספרים' : 'עוד אין סרטונים. אפשר להוסיף את הראשון בכפתור "סרטון חדש".'}</div> : (
          <div className={styles.tableWrap} tabIndex={0} role="region" aria-label="טבלת הסרטונים">
            <table className={styles.table + ' ' + layout.table}>
              <thead><tr><th>שם הסרטון</th><th>פורסם</th><th>איפה עלה</th><th>נושא</th><th>צפיות</th><th>כמה צפו מהסרטון</th><th>שמירות ושיתופים<br />לכל 1,000 צפיות</th><th>עוקבים</th><th>לידים</th><th>מספרים</th><th><span className={layout.hidden}>מחיקה</span></th></tr></thead>
              <tbody>
                {list.map(video => {
                  const saved = savedPerThousand(video);
                  return (
                    <tr key={video.id}>
                      <td className={layout.name}>
                        <button type="button" className={layout.open} onClick={() => setOpen({ part: 'edit', video })}>{video.text}</button>
                        {video.description && <span className={layout.sub}>{video.description}</span>}
                        {video.notes && <span className={layout.sub}>הערה: {video.notes}</span>}
                        {/^https?:\/\//i.test(video.folder || '') && <a className={layout.link} href={video.folder} target="_blank" rel="noopener noreferrer">לתיקיית הסרטון</a>}
                      </td>
                      <td className={styles.num}>{video.publishedAt ? dateLabel(video.publishedAt) : '—'}</td>
                      <td>{video.networks?.length ? video.networks.join(', ') : '—'}</td>
                      <td>{video.topic || '—'}</td>
                      <td className={styles.num}>{shown(video.views)}{num(video.boost) > 0 && <span className={layout.sub}>קידום {fmt(num(video.boost))}</span>}</td>
                      <td className={styles.num}>{percentLabel(watchRate(video))}</td>
                      <td className={styles.num}>{saved === null ? '—' : decimal(saved)}</td>
                      <td className={styles.num}>{shown(video.follows)}</td>
                      <td className={styles.num}>{shown(video.leads)}</td>
                      <td>{stateCell(video)}</td>
                      <td><DeleteButton title={'מחק סרטון: ' + video.text} onClick={() => remove(video.id, 'הסרטון נמחק')} /></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {videos.length > 0 && <Comparison videos={videos} />}

      {open && <VideoForm video={open.video} part={open.part} topics={topics} onSave={save} onClose={() => setOpen(null)} />}
    </div>
  );
}
