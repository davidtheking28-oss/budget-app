import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
const state = vi.hoisted(() => ({ values: [], refs: [], effects: [], si: 0, ri: 0, capture: true, offlineRead: false, offlineWrite: false, tasks: [], session: null }));
vi.mock('react', () => ({
  useState: initial => { const i = state.si++; if (!(i in state.values)) state.values[i] = initial; return [state.values[i], next => { state.values[i] = typeof next === 'function' ? next(state.values[i]) : next; }]; },
  useRef: initial => { const i = state.ri++; return state.refs[i] ||= { current: initial }; },
  useCallback: fn => fn,
  useEffect: fn => { if (state.capture) state.effects.push(fn); }
}));
vi.mock('../toast.js', () => ({ toast: vi.fn() }));
vi.mock('../supabaseClient.js', () => ({ SUPA_URL: '', supabase: {
  auth: { getSession: async () => ({ data: { session: state.session } }) },
  from: table => {
    let write = null;
    const q = { select: () => q, eq: () => q, order: () => q, single: () => q,
      insert: rows => { write = () => { const made = (Array.isArray(rows) ? rows : [rows]).map((row, i) => ({ id: 'new' + i, done: false, ...row })); state.tasks.push(...made); return made; }; return q; },
      delete: () => { write = () => { state.tasks = []; return []; }; return q; },
      update: patch => { write = () => { const key = table === 'advisor_meetings' ? 'meetings' : 'tasks'; state[key] = state[key].map(row => ({ ...row, ...patch })); return state[key]; }; return q; },
      then: (ok, bad) => {
        if (write ? state.offlineWrite : state.offlineRead) return Promise.reject(new TypeError('Failed to fetch')).then(ok, bad);
        return Promise.resolve({ data: write ? write() : structuredClone(table === 'advisor_tasks' ? state.tasks : table === 'advisor_meetings' ? state.meetings : []), error: null }).then(ok, bad);
      }
    };
    return q;
  }
} }));
beforeEach(() => {
  Object.assign(state, { values: [], refs: [], effects: [], si: 0, ri: 0, capture: true, offlineRead: false, offlineWrite: false, tasks: [{ id: 'task', title: 'בדיקה', done: false }] });
  state.meetings = [{ id: 'meeting', scheduled_at: '2026-11-07T13:00:00Z', status: 'confirmed', for_client: true, notes: 'פגישה' }];
  const window = new EventTarget(); window.setInterval = vi.fn(() => 1); window.clearInterval = vi.fn();
  vi.stubGlobal('window', window); const document = new EventTarget(); document.hidden = false; vi.stubGlobal('document', document);
});
afterEach(async () => { vi.unstubAllGlobals(); (await import('../screenCache.js')).screenCache.clear(); });
async function setup() {
  const { useClientCrm: readCrm } = await import('./useClientCrm.js');
  const render = () => { state.si = 0; state.ri = 0; return readCrm('advisor', 'client'); };
  render(); state.capture = false; state.effects.forEach(effect => effect());
  await vi.waitFor(() => expect(render().loading).toBe(false)); return render;
}
describe('meeting changes reach the client', () => {
  const pushes = () => fetch.mock.calls.map(c => JSON.parse(c[1].body));
  beforeEach(() => { state.session = { access_token: 't' }; vi.stubGlobal('fetch', vi.fn(async () => ({ json: async () => ({ sent: 1 }) }))); });
  afterEach(() => { state.session = null; });
  it('notifies when the time moves, not when only the notes change', async () => {
    const view = await setup();
    await view().editMeeting('meeting', '2026-11-07T13:00:00Z', 'אחר', true);
    await new Promise(r => setTimeout(r)); expect(fetch).not.toHaveBeenCalled();
    await view().editMeeting('meeting', '2026-11-08T13:00:00Z', 'אחר', true);
    await vi.waitFor(() => expect(pushes()).toEqual([{ meetingId: 'meeting' }]));
  });
  it('notifies when a client request is approved, not when the advisor marks a meeting approved', async () => {
    state.meetings[0].status = 'pending';
    const view = await setup(); await view().respondMeeting('meeting', 'confirmed');
    await new Promise(r => setTimeout(r)); expect(fetch).not.toHaveBeenCalled();
    state.meetings[0].requested_by_client = true; await view().reload(); await view().respondMeeting('meeting', 'confirmed');
    await vi.waitFor(() => expect(pushes()).toEqual([{ meetingId: 'meeting', event: 'confirmed' }]));
  });
});
describe('client task round-trip refresh and offline recovery', () => {
  it('shows a retryable initial network read error', async () => {
    state.offlineRead = true; const view = await setup(); expect(view().error.message).toBe('Failed to fetch');
    state.offlineRead = false; await view().reload(); expect(view().error).toBeNull(); expect(view().tasks).toHaveLength(1);
  });
  it('refreshes completion on focus without replacing the screen with loading', async () => {
    const view = await setup(); state.tasks[0] = { ...state.tasks[0], done: true, done_by: 'client' };
    window.dispatchEvent(new Event('focus')); expect(view().loading).toBe(false);
    await vi.waitFor(() => expect(view().tasks[0].done_by).toBe('client')); expect(window.setInterval).toHaveBeenCalledWith(expect.any(Function), 15000);
  });
  it('keeps a task when deletion fails and removes it after retry', async () => {
    const view = await setup(); state.offlineWrite = true;
    expect(await view().deleteTask('task')).toBe(false); expect(view().tasks).toHaveLength(1);
    state.offlineWrite = false; expect(await view().deleteTask('task')).toBe(true); expect(view().tasks).toHaveLength(0);
  });
  it('shares new client tasks automatically without a visibility argument', async () => {
    const view = await setup();
    expect(await view().addTasks('משימה ראשונה\nמשימה שנייה', '2026-11-10')).toBe(true);
    const added = state.tasks.filter(task => task.id !== 'task');
    expect(added).toHaveLength(2); expect(added.every(task => task.for_client === true)).toBe(true);
  });
  it('shares an edited task without a visibility control', async () => {
    const view = await setup();
    expect(await view().editTask('task', 'משימה מעודכנת', '', 'client', 'document')).toBe(true);
    expect(view().tasks[0]).toMatchObject({ title: 'משימה מעודכנת', for_client: true, responsible: 'client', task_kind: 'document' });
  });
  it('rejects failed creates and rolls back failed completion before retry', async () => {
    const view = await setup(); state.offlineWrite = true;
    expect(await view().addTasks('חדשה', '')).toBe(false); expect(view().tasks).toHaveLength(1);
    await view().toggleTask('task', true); expect(view().tasks[0].done).toBe(false);
    state.offlineWrite = false; await view().toggleTask('task', true); expect(view().tasks[0].done).toBe(true);
  });
});

describe('meeting rescheduling confirmation', () => {
  it('requires confirmation again when moving a shared meeting', async () => {
    const view = await setup();
    expect(await view().editMeeting('meeting', '2026-11-08T13:00:00Z', 'פגישה', true)).toBe(true);
    expect(state.meetings[0]).toMatchObject({ status: 'pending', scheduled_at: '2026-11-08T13:00:00Z', decline_note: null });
    expect(view().meetings[0].status).toBe('pending');
  });
  it('keeps confirmation for a notes-only edit', async () => {
    const view = await setup();
    expect(await view().editMeeting('meeting', '2026-11-07T13:00:00Z', 'הערה מעודכנת', true)).toBe(true);
    expect(state.meetings[0].status).toBe('confirmed');
  });
  it('restores the original booking when a network write fails', async () => {
    const view = await setup(); state.offlineWrite = true;
    expect(await view().editMeeting('meeting', '2026-11-08T13:00:00Z', 'פגישה', true)).toBe(false);
    expect(view().meetings[0]).toMatchObject({ status: 'confirmed', scheduled_at: '2026-11-07T13:00:00Z' });
  });
});
