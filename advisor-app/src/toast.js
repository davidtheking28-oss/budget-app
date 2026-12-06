let listeners = [];
let idSeq = 0;

export function toast(message, kind = 'info', action = null) {
  const id = ++idSeq;
  const item = { id, message, kind, action };
  listeners.forEach(fn => fn(item));
  return id;
}

export function clearToasts() {
  listeners.forEach(fn => fn({ clear: true }));
}

export function subscribeToast(fn) {
  listeners.push(fn);
  return () => { listeners = listeners.filter(l => l !== fn); };
}
