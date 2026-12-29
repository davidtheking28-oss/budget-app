import { makeDb, IDS } from './seed.js';

const params = new URLSearchParams(window.location.search);
const mode = params.get('data') || 'full';
const db = makeDb(mode);
db.report_shares = JSON.parse(sessionStorage.getItem('audit_report_shares') || '[]');

// The harness is pre-authenticated on purpose, so the auth screens are otherwise
// unreachable. ?auth=out renders the logged-out Login screen, ?auth=notadvisor
// renders the "this account is not an advisor" screen.
const authMode = params.get('auth') || 'in';
const session = authMode === 'out' ? null : {
  user: { id: IDS.ADVISOR, email: 'advisor@budgetadvisor.co.il' },
  access_token: 'mock'
};
if (authMode === 'notadvisor') db.advisors = [];

function clone(v) { return JSON.parse(JSON.stringify(v)); }

function builder(table) {
  const filters = [];
  let rows = () => clone(db[table] || []);
  let order = null;
  let limit = null;
  let range = null;
  let single = null;
  let pendingWrite = null;
  let head = false;
  let wantCount = false;
  let columns = null;

  function resolve() {
    if (params.get('write') === 'fail' && table === 'budget_data' && pendingWrite !== null) return { data: null, error: { message: 'QA write failed' } };
    if (params.get('crmWrite') === 'fail' && ['advisor_meetings', 'advisor_tasks'].includes(table) && pendingWrite !== null) return { data: null, error: { message: 'QA CRM write failed' } };
    if (params.get('clientsRead') === 'fail' && table === 'advisor_clients' && pendingWrite === null) return { data: null, error: { message: 'QA client list read failed' } };
    if (table === 'advisor_meetings' && pendingWrite === null && !params.get('bookingToast') && columns?.join(',') === 'id,client_id,scheduled_at,status,created_at') return { data: [], error: null, count: null };
    let out = rows();
    if (pendingWrite === null) for (const f of filters) out = out.filter(f);
    if (order) {
      const { col, asc } = order;
      out.sort((a, b) => {
        const av = a[col], bv = b[col];
        if (av === bv) return 0;
        return (av > bv ? 1 : -1) * (asc ? 1 : -1);
      });
    }
    const count = out.length;
    if (range) out = out.slice(range[0], range[1] + 1);
    if (limit != null) out = out.slice(0, limit);
    if (head) return { data: null, error: null, count };
    if (columns) out = out.map(row => Object.fromEntries(columns.filter(key => key in row).map(key => [key, row[key]])));
    if (single === 'maybe') return { data: out[0] || null, error: null, count };
    if (single === 'one') return { data: out[0] || null, error: out[0] ? null : { message: 'no rows' }, count };
    return { data: out, error: null, count: wantCount ? count : null };
  }

  const api = {
    select(_cols, opts) {
      columns = _cols && _cols !== '*' ? _cols.split(',').map(key => key.trim()) : null;
      if (opts?.head) head = true;
      if (opts?.count) wantCount = true;
      return api;
    },
    insert(vals) {
      const arr = Array.isArray(vals) ? vals : [vals];
      const made = arr.map((v, i) => ({ id: 'new' + Date.now() + i, created_at: new Date().toISOString(), done: false, ...(table === 'advisor_meetings' ? { status: 'pending' } : {}), ...v }));
      let committed = false;
      pendingWrite = made;
      rows = () => { if (!committed) { db[table] = [...(db[table] || []), ...made]; committed = true; } return clone(made); };
      return api;
    },
    update(patch) {
      pendingWrite = [];
      const prev = rows;
      rows = () => {
        const all = db[table] || [];
        const hit = all.filter(r => filters.every(f => f([r][0])));
        hit.forEach(r => Object.assign(r, patch));
        return clone(hit);
      };
      void prev;
      return api;
    },
    upsert(vals) {
      const arr = Array.isArray(vals) ? vals : [vals];
      arr.forEach(v => {
        const key = v.user_id !== undefined ? 'user_id' : v.link_id !== undefined ? 'link_id' : 'client_id';
        const existing = (db[table] || []).find(r => r[key] === v[key]);
        if (existing) Object.assign(existing, v);
        else db[table] = [...(db[table] || []), v];
      });
      pendingWrite = arr;
      rows = () => clone(arr);
      return api;
    },
    delete() {
      pendingWrite = [];
      rows = () => {
        const all = db[table] || [];
        const hit = all.filter(r => filters.every(f => f(r)));
        db[table] = all.filter(r => !hit.includes(r));
        if (table === 'advisor_meetings') (db.advisor_tasks || []).forEach(t => { if (hit.some(m => m.id === t.meeting_id)) t.meeting_id = null; });
        return clone(hit);
      };
      return api;
    },
    eq(col, val) { filters.push(r => String(r[col]) === String(val)); return api; },
    // supports exactly the shape useClientSummary.js sends: "col.eq.val,col2.eq.val2"
    or(expr) {
      const clauses = expr.split(',').map(c => {
        const [col, , val] = c.split('.');
        return r => String(r[col]) === String(val);
      });
      filters.push(r => clauses.some(c => c(r)));
      return api;
    },
    neq(col, val) { filters.push(r => String(r[col]) !== String(val)); return api; },
    in(col, vals) { filters.push(r => vals.map(String).includes(String(r[col]))); return api; },
    gt(col, val) { filters.push(r => r[col] > val); return api; },
    gte(col, val) { filters.push(r => r[col] >= val); return api; },
    lte(col, val) { filters.push(r => r[col] <= val); return api; },
    is(col, val) { filters.push(r => val === null ? r[col] == null : r[col] === val); return api; },
    not(col, op, val) {
      if (op === 'is' && val === null) filters.push(r => r[col] !== null && r[col] !== undefined);
      return api;
    },
    order(col, opts) { order = { col, asc: opts?.ascending !== false }; return api; },
    range(from, to) { range = [from, to]; return api; },
    limit(n) { limit = n; return api; },
    maybeSingle() { single = 'maybe'; return api; },
    single() { single = 'one'; return api; },
    then(onOk, onErr) {
      return new Promise(res => setTimeout(() => res(resolve()), 60)).then(onOk, onErr);
    }
  };
  return api;
}

export const SUPA_URL = 'https://mock.supabase.co';

export const signOut = async () => {};

export const supabase = {
  from: table => builder(table),
  rpc: async (fn, params) => {
    if (fn === 'advisor_client_history') {
      const day = n => new Date(Date.now() - n * 86400000).toISOString();
      return { data: {
        mapping: [
          { id: 3, saved_at: day(1), op: 'UPDATE', transactions: 125, frozen: { 'החזר הלוואות + חיוב קבוע': 3158 } },
          { id: 2, saved_at: day(9), op: 'UPDATE', transactions: 125, frozen: null }
        ],
        budget: [
          { id: 9, saved_at: day(1), op: 'UPDATE', loans: [{ name: 'בוריס', monthly: 2000, remaining: 4000 }, { name: 'יפלח', monthly: 500, remaining: 1000 }, { name: 'ישן', monthly: 90, closed: true }], payments: 2, subscriptions: 4, insurances: 2, assets: 3 },
          { id: 8, saved_at: day(12), op: 'UPDATE', loans: [{ name: 'בוריס', monthly: 2500, remaining: 6000 }], payments: 2, subscriptions: 4, insurances: 2, assets: 3 }
        ],
        records: [
          { id: 1, saved_at: day(2), op: 'UPDATE', table_name: 'advisor_tasks', label: 'לשלוח הצעת מחיר', price: null, payment_status: null },
          { id: 2, saved_at: day(5), op: 'DELETE', table_name: 'advisor_notes', label: 'שיחת טלפון', price: null, payment_status: null }
        ]
      }, error: null };
    }
    if (fn === 'advisor_mapping_history_row') {
      return { data: { advisor_id: 'a', client_id: params.p_client, period_start: '2026-11-01', period_end: '2026-11-01', transactions: [], skip_auto: false, auto_frozen: null }, error: null };
    }
    if (fn === 'create_report_share') {
      const id = crypto.randomUUID();
      db.report_shares.push({ id, advisor_id: IDS.ADVISOR, client_id: params.p_client_id, year: params.p_year, month: params.p_month, budget_mode: params.p_mode, revoked_at: null, expires_at: new Date(Date.now() + 30 * 86400000).toISOString() });
      sessionStorage.setItem('audit_report_shares', JSON.stringify(db.report_shares));
      return { data: id, error: null };
    }
    if (fn === 'revoke_report_share') {
      const row = db.report_shares.find(s => s.id === params.p_id);
      if (row) row.revoked_at = new Date().toISOString();
      sessionStorage.setItem('audit_report_shares', JSON.stringify(db.report_shares));
      return { data: null, error: null };
    }
    if (fn === 'get_shared_report') {
      const row = db.report_shares.find(s => s.id === params.p_token && !s.revoked_at && new Date(s.expires_at) > new Date());
      if (!row) return { data: { found: false }, error: null };
      const budget = db.budget_data.find(b => b.user_id === row.client_id) || {};
      return { data: { found: true, year: row.year, month: row.month, client_email: 'qa.client@example.test', advisor_display_name: 'יועץ בדיקה', data: row.budget_mode === 'business' ? budget.business || {} : budget }, error: null };
    }
    if (fn === 'invite_client_by_email') {
      const email = (params?.p_email || '').trim().toLowerCase();
      if (!email || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return { data: 'invalid_email', error: null };
      const existing = (db.advisor_clients || []).find(r => r.client_email === email && r.advisor_id === session.user.id);
      if (existing && existing.status === 'active') return { data: 'already_linked', error: null };
      if (existing && existing.status === 'pending') return { data: 'already_invited', error: null };
      db.advisor_clients = [...(db.advisor_clients || []), {
        id: 'inv' + Date.now(), advisor_id: session.user.id, client_id: null,
        client_email: email, invited_email: email, status: 'pending', created_at: new Date().toISOString()
      }];
      return { data: 'ok', error: null };
    }
    if (fn === 'accept_legal_documents') {
      db.legal_acceptances = [...(db.legal_acceptances || []), { id: Date.now(), user_id: session.user.id, terms_version: params.p_terms_version, privacy_version: params.p_privacy_version, age_18_confirmed: true, accepted_at: new Date().toISOString() }];
      return { data: new Date().toISOString(), error: null };
    }
    if (fn === 'approve_advisor_client') {
      const row = (db.advisor_clients || []).find(r => r.id === params.p_link && r.requested_by_client);
      if (!row) return { data: 'not_found', error: null };
      row.status = 'active';
      return { data: 'ok', error: null };
    }
    if (fn === 'add_manual_client') {
      const id = 'man' + Date.now();
      db.advisor_clients = [...(db.advisor_clients || []), { id, advisor_id: session.user.id, client_id: null, name: params.p_name, phone: params.p_phone || null, client_email: params.p_email || null, status: 'manual', created_at: new Date().toISOString() }];
      return { data: id, error: null };
    }
    if (fn === 'archive_advisor_client') {
      const row = (db.advisor_clients || []).find(r => r.id === params.p_link);
      if (!row) return { data: 'not_found', error: null };
      db.advisor_client_archive = [...(db.advisor_client_archive || []), { id: 'arc' + Date.now(), advisor_id: row.advisor_id, client_id: row.client_id, client_email: row.client_email, state: params.p_state, created_at: new Date().toISOString() }];
      db.advisor_clients = db.advisor_clients.filter(r => r !== row);
      return { data: 'ok', error: null };
    }
    if (fn === 'restore_advisor_client') {
      const row = (db.advisor_client_archive || []).find(r => r.id === params.p_archive);
      if (!row) return { data: 'not_found', error: null };
      if (row.state === 'trashed') db.advisor_clients = [...(db.advisor_clients || []), { id: 'inv' + Date.now(), advisor_id: row.advisor_id, client_id: row.client_id, client_email: row.client_email, invited_email: null, status: 'pending', created_at: new Date().toISOString() }];
      db.advisor_client_archive = db.advisor_client_archive.filter(r => r !== row);
      return { data: 'ok', error: null };
    }
    return { data: null, error: { message: 'mock' } };
  },
  channel: () => { const chan = { on: () => chan, subscribe: () => chan }; return chan; },
  removeChannel: () => {},
  storage: {
    from: () => ({
      upload: async () => ({ error: null }),
      download: async () => ({ data: new Blob(['mock'], { type: 'image/png' }), error: null }),
      createSignedUrl: async () => ({ data: { signedUrl: 'about:blank' }, error: null }),
      createSignedUrls: async paths => ({ data: paths.map(path => ({ path, signedUrl: "data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='64' height='84'><rect width='64' height='84' fill='white'/><path d='M8 12h48M8 22h40M8 32h48M8 42h30M8 52h48M8 62h36' stroke='%23999' stroke-width='3'/></svg>" })), error: null }),
      getPublicUrl: () => ({ data: { publicUrl: 'https://placehold.co/64x64' } })
    })
  },
  auth: {
    getSession: async () => ({ data: { session } }),
    onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }),
    signOut: async () => ({ error: null }),
    oauth: {
      listGrants: async () => ({ data: [{ client: { id: 'mock-client', name: 'Claude' }, scopes: [], granted_at: '2026-12-28T10:00:00Z' }], error: null }),
      revokeGrant: async () => ({ data: {}, error: null })
    },
    mfa: {
      getAuthenticatorAssuranceLevel: async () => params.get('mfa') === 'gate'
        ? { data: { currentLevel: 'aal1', nextLevel: 'aal2' }, error: null }
        : { data: { currentLevel: 'aal2', nextLevel: 'aal2' }, error: null },
      listFactors: async () => ({ data: { totp: params.get('mfa') === 'gate' ? [{ id: 'mock-factor' }] : [], all: [] }, error: null }),
      enroll: async () => ({ data: { id: 'mock-factor', totp: { qr_code: 'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"/>', secret: 'MOCKSECRET' } }, error: null }),
      challengeAndVerify: async () => ({ data: {}, error: null }),
      unenroll: async () => ({ data: {}, error: null })
    },
    signInWithPassword: async () => ({ error: null }),
    signInWithOtp: async () => ({ error: null }),
    updateUser: async () => ({ error: null }),
    resetPasswordForEmail: async () => ({ error: null })
  }
};
