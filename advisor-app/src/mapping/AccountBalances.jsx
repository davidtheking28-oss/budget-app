import DeleteButton from '../components/DeleteButton.jsx';
import { fmt, parseAmount } from '../format.js';
import { toast } from '../toast.js';
import table from './MappingTable.module.css';
import styles from './AccountBalances.module.css';

const FIELDS = [
  { key: 'name', label: 'חשבון' },
  { key: 'date', label: 'תאריך עדכון', type: 'date' },
  { key: 'balance', label: 'יתרה', amount: true },
  { key: 'limit', label: 'מסגרת', amount: true }
];

const total = (accounts, key) => accounts.reduce((sum, account) => sum + (Number(account[key]) || 0), 0);

export default function AccountBalances({ accounts, onChange }) {
  function commit(account, field, input) {
    const previous = account[field.key] ?? '';
    let value = input.value.trim();
    if (field.amount && value !== '') {
      value = parseAmount(value);
      if (Number.isNaN(value)) {
        toast('הסכום לא תקין, נשאר הסכום הקודם', 'error');
        input.value = previous;
        return;
      }
    }
    if (value !== previous) onChange(accounts.map(row => (row.id === account.id ? { ...row, [field.key]: value } : row)));
  }

  return (
    <section className={table.card}>
      <div className={table.head}>
        <h3 className={table.title}>יתרה בעובר ושב</h3>
        <span className={table.total}>{fmt(total(accounts, 'balance'))}</span>
      </div>
      {accounts.length === 0 && <div className={table.empty}>אין חשבונות עדיין</div>}
      {accounts.map((account, i) => (
        <div key={account.id} className={styles.account}>
          {FIELDS.map(field => (
            <label key={field.key + ':' + (account[field.key] ?? '')} className={styles.field}>
              <span>{field.label}</span>
              <input
                className={table.addField}
                type={field.type || 'text'}
                inputMode={field.amount ? 'decimal' : undefined}
                aria-label={field.label + ' · חשבון ' + (i + 1)}
                defaultValue={account[field.key] ?? ''}
                onBlur={e => commit(account, field, e.target)}
                onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }}
              />
            </label>
          ))}
          <DeleteButton title={'מחק חשבון ' + (account.name || i + 1)} onClick={() => onChange(accounts.filter(row => row.id !== account.id))} />
        </div>
      ))}
      {accounts.length > 0 && <div className={table.totalRow}><span>סך המסגרות</span><span>{fmt(total(accounts, 'limit'))}</span></div>}
      <div className={table.foot}>
        <button type="button" className={table.pillBtn + ' ' + table.pillBtnOn} onClick={() => onChange([...accounts, { id: Date.now(), name: '', date: '', balance: '', limit: '' }])}>+ חשבון</button>
      </div>
    </section>
  );
}
