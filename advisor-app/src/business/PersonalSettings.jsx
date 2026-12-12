import styles from './Business.module.css';

export default function PersonalSettings({ email }) {
  return (
    <div className={styles.stack}>
      <section className={styles.card} aria-label="הפרטים שלי">
        <div className={styles.cardHead}><h2 className={styles.cardTitle}>הפרטים שלי</h2></div>
        <label className={styles.fieldLabel}>כתובת המייל
          <input className={styles.input} dir="ltr" value={email || ''} readOnly />
          <span className={styles.note} style={{ margin: 0 }}>זו כתובת החשבון שאיתה נכנסים, ולכן אי אפשר להחליף אותה מכאן.</span>
        </label>
      </section>
      <section className={styles.card}>
        <div className={styles.cardHead}><h2 className={styles.cardTitle}>אפליקציית התקציב</h2></div>
        <p className={styles.note} style={{ margin: 0 }}>יעדים, התראות וחיבור יועץ או בן זוג נשארים באפליקציית התקציב.</p>
        <div className={styles.toolbar} style={{ marginTop: 'var(--space-3)' }}>
          <a className={styles.btnGhost} style={{ textDecoration: 'none' }} href={import.meta.env.BASE_URL + '../'}>פתח באפליקציית התקציב</a>
        </div>
      </section>
    </div>
  );
}
