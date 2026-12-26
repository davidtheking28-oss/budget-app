import { todayIso } from './bizMath.js';
import Modal from './Modal.jsx';
import styles from './Business.module.css';
import layout from './VideoIdeas.module.css';

export const STATUSES = [
  { key: 'idea', label: 'רעיון', dot: 'var(--text3)', hint: 'עוד אין כאן רעיונות. אפשר לקחת אחד מהמאגר למטה בלחיצה.' },
  { key: 'filmed', label: 'בצילום', dot: 'var(--accent)', hint: 'אין כרגע סרטונים בצילום. כשמתחילים לעבוד על רעיון, מעדכנים את הסטטוס שלו.' },
  { key: 'published', label: 'פורסם', dot: 'var(--green)', hint: 'סרטונים שסומנו כפורסמו יופיעו כאן, וגם במסך "סרטונים" עם המספרים שלהם.' }
];

export function ideaTitle(text) {
  const head = text.trim().split(/\n|:|—|[.?!](?=\s|$)/)[0].trim() || text.trim();
  const words = head.split(/\s+/);
  return words.length > 6 ? words.slice(0, 6).join(' ') + '…' : head;
}

export default function IdeaDialog({ idea, update, onClose }) {
  return (
    <Modal title={ideaTitle(idea.text)} onClose={onClose}>
      <div className={styles.formGrid}>
        <p className={layout.fullText}>{idea.text}</p>
        <label className={styles.fieldLabel}>סטטוס
          <select className={styles.select} value={idea.status} onChange={e => update(idea.id, { status: e.target.value, ...(e.target.value === 'published' && !idea.publishedAt && { publishedAt: todayIso() }) })}>
            {STATUSES.map(o => <option key={o.key} value={o.key}>{o.label}</option>)}
          </select>
        </label>
      </div>
    </Modal>
  );
}
