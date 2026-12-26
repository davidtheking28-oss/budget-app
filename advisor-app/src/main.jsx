import React from 'react';
import ReactDOM from 'react-dom/client';
import { Chart as ChartJS } from 'chart.js';
import App from './App.jsx';
import ErrorBoundary from './components/ErrorBoundary.jsx';
import CookieNotice from './components/CookieNotice.jsx';
import { installErrorReporter } from './errorReporter';
import { slidePressed } from './motion.js';
import './theme.css';

const embedded = window.self !== window.top;
if (embedded) {
  try { window.top.location = window.self.location; } catch { /* top navigation blocked: render nothing */ }
}

installErrorReporter();
slidePressed();

window.addEventListener('vite:preloadError', event => {
  try {
    if (Date.now() - Number(sessionStorage.getItem('advisor_chunk_reload') || 0) < 60000) return;
    sessionStorage.setItem('advisor_chunk_reload', String(Date.now()));
  } catch { return; }
  event.preventDefault();
  window.location.reload();
});

ChartJS.defaults.set('plugins.tooltip', { rtl: true, textDirection: 'rtl' });

// Chart.js draws to canvas, so the global prefers-reduced-motion rule in
// theme.css cannot reach it. Opt out here instead.
if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
  ChartJS.defaults.animation = false;
  ChartJS.defaults.animations = {};
  ChartJS.defaults.transitions = { active: { animation: { duration: 0 } } };
}

if (!embedded) ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <ErrorBoundary>
      <App />
      <CookieNotice />
    </ErrorBoundary>
  </React.StrictMode>
);
