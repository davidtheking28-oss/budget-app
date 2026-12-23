import { useEffect, useState } from 'react';
import { supabase } from '../supabaseClient.js';

export const LEGAL_VERSION = '2026-12-07';
const PENDING_KEY = 'legal_consent_pending';

export function markPendingConsent(on) {
  try {
    if (on) localStorage.setItem(PENDING_KEY, LEGAL_VERSION + '|' + Date.now());
    else localStorage.removeItem(PENDING_KEY);
  } catch { /* storage unavailable */ }
}

const DEVICE_KEY = 'legal_accepted_version';

export function rememberAccepted() {
  try { localStorage.setItem(DEVICE_KEY, LEGAL_VERSION); } catch { /* storage unavailable */ }
}

export function acceptedOnDevice() {
  try { return localStorage.getItem(DEVICE_KEY) === LEGAL_VERSION; } catch { return false; }
}

function hasPendingConsent() {
  try {
    const [version, time] = (localStorage.getItem(PENDING_KEY) || '').split('|');
    return version === LEGAL_VERSION && Date.now() - Number(time) < 86400000;
  } catch {
    return false;
  }
}

export function useLegalConsent(userId) {
  const [accepted, setAccepted] = useState(null);

  useEffect(() => {
    if (!userId) { setAccepted(null); return undefined; }
    let cancelled = false;
    setAccepted(null);
    (async () => {
      const { data, error } = await supabase.from('legal_acceptances').select('id').eq('user_id', userId).eq('terms_version', LEGAL_VERSION).eq('privacy_version', LEGAL_VERSION).limit(1);
      if (cancelled) return;
      if (error) { setAccepted(true); return; }
      const pending = hasPendingConsent();
      markPendingConsent(false);
      if (data?.length) { rememberAccepted(); setAccepted(true); return; }
      if (pending) {
        const { error: acceptError } = await supabase.rpc('accept_legal_documents', { p_terms_version: LEGAL_VERSION, p_privacy_version: LEGAL_VERSION, p_age_18: true, p_method: 'signup_checkbox' });
        if (cancelled) return;
        if (!acceptError) { rememberAccepted(); setAccepted(true); return; }
      }
      setAccepted(false);
    })();
    return () => { cancelled = true; };
  }, [userId]);

  return [accepted, () => { rememberAccepted(); setAccepted(true); }];
}
