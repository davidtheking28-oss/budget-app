(() => {
  const main = document.getElementById('main-content');
  if (!main) return;
  const post = m => webkit.messageHandlers.app.postMessage(m);

  window.showToast = msg => post({ type: 'toast', value: String(msg) });
  window.confirmSheet = (o = {}) => webkit.messageHandlers.confirm.postMessage({
    title: o.title || 'אישור',
    message: o.message || '',
    confirm: o.confirmText || 'אישור',
    cancel: o.okOnly ? undefined : (o.cancelText || 'ביטול'),
    danger: !!o.danger
  });
  window.togglePush = async on => {
    const box = document.getElementById('settingPushEnabled');
    if (box) box.checked = false;
    if (on) window.showToast('התראות עדיין לא זמינות באפליקציה הזאת');
  };

  const isBlocked = () => {
    if (main.hasAttribute('inert')) return true;
    const hit = document.elementFromPoint(innerWidth / 2, innerHeight / 2);
    return !!hit && hit !== document.body && hit !== document.documentElement && !main.contains(hit);
  };
  const modeShown = () => {
    const el = document.getElementById('modeSwitcher');
    return !!el && el.style.display !== 'none' && main.querySelector('.page.active')?.id === 'page-dashboard';
  };
  let last = '', painted = false;
  const send = () => {
    if (!painted) return;
    const badge = document.getElementById('navTasksBadge');
    const value = JSON.stringify({
      page: (document.querySelector('.page.active')?.id || 'page-dashboard').slice(5),
      year: currentYear,
      month: currentMonth,
      badge: !!badge && !badge.hidden,
      theme: localStorage.getItem('budget_theme') || 'system',
      blocked: isBlocked(),
      mode: modeShown() ? _activeMode : null
    });
    if (value === last) return;
    last = value;
    post({ type: 'state', value });
  };
  let queued = false, trailing;
  const queue = () => {
    clearTimeout(trailing);
    trailing = setTimeout(send, 350);
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => { queued = false; send(); });
  };
  new MutationObserver(queue).observe(document.documentElement, {
    subtree: true, childList: true, attributes: true, attributeFilter: ['class', 'style', 'inert', 'hidden']
  });
  requestAnimationFrame(() => requestAnimationFrame(() => { painted = true; send(); }));
})();
