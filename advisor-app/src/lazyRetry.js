import { lazy } from 'react';

const KEY = 'advisor_chunk_reload';

export function lazyRetry(load) {
  return lazy(() => load()
    .then((m) => {
      if (!m || !m.default) throw new Error('chunk-missing');
      sessionStorage.removeItem(KEY);
      return m;
    })
    .catch((err) => {
      if (!sessionStorage.getItem(KEY)) {
        sessionStorage.setItem(KEY, '1');
        window.location.reload();
        return new Promise(() => {});
      }
      throw err;
    }));
}
