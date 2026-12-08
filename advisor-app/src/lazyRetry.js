import { createElement, lazy, useState } from 'react';

const KEY = 'advisor_chunk_reload';
const WINDOW_MS = 30000;

export function lazyRetry(load) {
  return lazy(() => load()
    .then((m) => {
      if (!m || !m.default) throw new Error('chunk-missing');
      return m;
    })
    .catch((err) => {
      const last = Number(sessionStorage.getItem(KEY)) || 0;
      if (Date.now() - last > WINDOW_MS) {
        sessionStorage.setItem(KEY, String(Date.now()));
        window.location.reload();
        return new Promise(() => {});
      }
      throw err;
    }));
}

export function lazyScreen(load) {
  let Loaded;
  const keep = () => load().then((m) => { Loaded = m?.default; return m; });
  const Lazy = lazyRetry(keep);
  if (typeof window !== 'undefined') setTimeout(() => keep().catch(() => {}), 1500);
  return function Screen(props) {
    const [Component] = useState(() => Loaded || Lazy);
    return createElement(Component, props);
  };
}
