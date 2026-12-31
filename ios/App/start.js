(() => {
  const post = m => webkit.messageHandlers.app.postMessage(m);
  Object.defineProperty(navigator, 'standalone', { get: () => true });
  navigator.vibrate = () => { post({ type: 'haptic' }); return true; };
  window.print = () => post({ type: 'print' });
  const style = document.createElement('style');
  style.textContent = `
    .bottom-nav,#fab,#fabHint,#inlineMonthNav,#headerSettings,#statusBarScrim,#installBanner,#settingsInstallBtn,#modeSwitcher,#authGoogleBtn,#authGoogleBtn+div{display:none!important}
    #appHeader{height:calc(env(safe-area-inset-top,0px) + 34px)!important;background:linear-gradient(var(--bg) 45%,transparent)!important;pointer-events:none}
    main{padding-bottom:calc(env(safe-area-inset-bottom,0px) + 28px)!important}
    .sheet,.confirm-box{background:color-mix(in srgb,var(--surface) 86%,transparent)!important;-webkit-backdrop-filter:blur(30px) saturate(180%);backdrop-filter:blur(30px) saturate(180%)}
    .sheet{border-radius:34px 34px 0 0!important}
    @media (prefers-reduced-transparency:reduce){.sheet,.confirm-box{background:var(--surface)!important}}
  `;
  document.documentElement.appendChild(style);
})();
