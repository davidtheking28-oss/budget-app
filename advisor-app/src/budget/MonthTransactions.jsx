import { useEffect, useRef, useState } from 'react';
import { CardGrid, Card, Row } from '../components/Rows.jsx';
import Button from '../components/Button.jsx';
import DeleteButton from '../components/DeleteButton.jsx';
import EditButton from '../components/EditButton.jsx';
import { toast } from '../toast.js';
import { fmt } from '../format.js';
import { transactionCatsFor, catLabel } from '../categories.js';
import { formatDate, getMonthTx } from './monthUtils.js';
import { updateItem, removeItem } from './itemHelpers.js';
import { filterMonthTx, txPatchFromForm } from './txHelpers.js';
import styles from './MonthTransactions.module.css';
import controls from '../business/Business.module.css';
import { listMotion } from '../motion.js';

const FILTERS = [
  { key: 'all', label: 'הכול' },
  { key: 'expense', label: 'הוצאות' },
  { key: 'income', label: 'הכנסות' }
];

export default function MonthTransactions({ data, save, mode, year, month, transactionFilter, embedded = false }) {
  const [filter, setFilter] = useState('all');
  const [editingId, setEditingId] = useState(null);
  const [form, setForm] = useState(null);
  const [saving, setSaving] = useState(false);
  const formRef = useRef(null);
  const restoreId = useRef(null);

  useEffect(() => {
    if (editingId != null) {
      formRef.current?.querySelector('select')?.focus();
    } else if (restoreId.current != null) {
      document.querySelector(`[data-edit-tx="${restoreId.current}"]`)?.focus();
      restoreId.current = null;
    }
  }, [editingId]);

  const originals = new Map((data.transactions || []).map(t => [t.id, t]));
  const monthRows = getMonthTx(data.transactions, year, month);
  const rows = filterMonthTx(transactionFilter ? monthRows.filter(transactionFilter) : monthRows, filter);

  function startEdit(id) {
    const t = originals.get(id);
    if (!t) return;
    setEditingId(id);
    setForm({ cat: t.cat || '', desc: t.desc || '', amount: String(t.amount ?? ''), date: (t.date || '').slice(0, 10) });
  }

  function cancelEdit() { restoreId.current = editingId; setEditingId(null); setForm(null); }

  async function submitEdit() {
    const { patch, error } = txPatchFromForm(form);
    if (error) { toast(error, 'error'); return; }
    setSaving(true);
    const ok = await updateItem(save, 'transactions', editingId, patch);
    setSaving(false);
    if (!ok) return;
    toast('העסקה עודכנה', 'success');
    cancelEdit();
  }

  function catOptions(t) {
    const base = transactionCatsFor(mode, data, t.type);
    return base.includes(form.cat) ? base : [form.cat, ...base];
  }

  const content = (
    <>
        {!transactionFilter && <div className={controls.segment + ' ' + styles.filters} role="group" aria-label="סינון עסקאות">
          {FILTERS.map(f => (
            <button
              key={f.key}
              type="button"
              className={filter === f.key ? controls.segBtnOn : controls.segBtn}
              aria-pressed={filter === f.key}
              onClick={() => setFilter(f.key)}
            >
              {f.label}
            </button>
          ))}
        </div>}
        {rows.length === 0 && <div className={styles.empty}>אין עסקאות להצגה בחודש הזה</div>}
        <div ref={listMotion}>{rows.map(row => {
          const t = originals.get(row.id) || row;
          if (editingId === t.id && form) {
            return (
              <div key={t.id} ref={formRef} className={styles.editForm} onKeyDown={e => { if (e.key === 'Escape') cancelEdit(); }}>
                <select className={styles.input} aria-label="קטגוריה" value={form.cat} onChange={e => setForm({ ...form, cat: e.target.value })}>
                  {catOptions(t).map(c => <option key={c} value={c}>{catLabel(c)}</option>)}
                </select>
                <input className={styles.input} aria-label="תיאור" placeholder="תיאור" value={form.desc} onChange={e => setForm({ ...form, desc: e.target.value })} />
                <input className={styles.input} type="number" inputMode="decimal" aria-label="סכום" placeholder="סכום" value={form.amount} onChange={e => setForm({ ...form, amount: e.target.value })} />
                <input className={styles.input} type="date" aria-label="תאריך" value={form.date} onChange={e => setForm({ ...form, date: e.target.value })} />
                <div className={styles.formActions}>
                  <Button onClick={submitEdit} disabled={saving}>שמור</Button>
                  <Button variant="ghost" onClick={cancelEdit}>ביטול</Button>
                </div>
              </div>
            );
          }
          const isIncome = t.type === 'income';
          const actions = (
            <>
              <EditButton title={`ערוך עסקה · ${t.desc || t.cat}`} data-edit-tx={t.id} onClick={() => startEdit(t.id)} />
              <DeleteButton title={`מחק עסקה · ${t.desc || t.cat}`} onClick={() => removeItem(save, 'transactions', t.id, 'העסקה נמחקה')} />
            </>
          );
          const amount = (isIncome ? '+' : '') + fmt(t.amount);
          const tag = t.recurring && <span className={styles.tag}>חוזרת</span>;
          if (embedded) {
            return (
              <div key={t.id} className={styles.compactRow}>
                <span className={styles.compactName}>{t.desc || catLabel(row.cat)}</span>
                <span className={styles.compactDate}>{formatDate(t.date)}{tag}</span>
                <bdi className={styles.compactAmount}>{amount}</bdi>
                {actions}
              </div>
            );
          }
          return (
            <Row
              key={t.id}
              name={t.desc || t.cat}
              sub={<>{catLabel(row.cat)} · {formatDate(t.date)}{tag}</>}
              amount={amount}
              amountTone={isIncome ? 'pos' : undefined}
            >
              {actions}
            </Row>
          );
        })}</div>
    </>
  );
  return embedded ? <div>{content}</div> : <CardGrid single><Card title="עסקאות החודש">{content}</Card></CardGrid>;
}
