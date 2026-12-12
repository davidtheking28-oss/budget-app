const EASE = 'cubic-bezier(0.16, 1, 0.3, 1)';

export function motionOK() {
  return typeof window !== 'undefined' && !!window.matchMedia && !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function listMotion(node) {
  if (!node?.animate || !window.MutationObserver) return;
  const measure = () => {
    const base = node.getBoundingClientRect().top;
    return new Map([...node.children].map(el => [el, el.getBoundingClientRect().top - base]));
  };
  let tops = measure();
  new MutationObserver(() => {
    const next = measure();
    if (motionOK() && next.size <= 100) {
      for (const [el, top] of next) {
        const old = tops.get(el);
        if (old === undefined) el.animate([{ opacity: 0, transform: 'translateY(4px)' }, { opacity: 1, transform: 'none' }], { duration: 180, easing: EASE });
        else if (Math.abs(old - top) > 1) el.animate([{ transform: `translateY(${old - top}px)` }, { transform: 'none' }], { duration: 180, easing: EASE });
      }
    }
    tops = next;
  }).observe(node, { childList: true });
  if (window.ResizeObserver) new ResizeObserver(() => { tops = measure(); }).observe(node);
}

export function fadeOutCopy(node) {
  if (!node?.animate || !motionOK()) return;
  const ghost = node.cloneNode(true);
  const scrolls = [...node.querySelectorAll('*')].map(el => el.scrollTop);
  queueMicrotask(() => {
    if (node.isConnected) return;
    ghost.setAttribute('aria-hidden', 'true');
    ghost.inert = true;
    ghost.style.pointerEvents = 'none';
    for (const el of [ghost, ...ghost.querySelectorAll('*')]) {
      el.style.animation = 'none';
      el.removeAttribute('id');
      el.removeAttribute('role');
      el.removeAttribute('name');
    }
    document.body.append(ghost);
    setTimeout(() => ghost.remove(), 250);
    ghost.querySelectorAll('*').forEach((el, i) => { if (scrolls[i]) el.scrollTop = scrolls[i]; });
    ghost.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 140, easing: 'ease-out', fill: 'forwards' }).onfinish = () => ghost.remove();
  });
}
