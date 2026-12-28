import { createClient } from '@supabase/supabase-js';
import { acceptUrlSession } from './auth/urlSession.js';

export const SUPA_URL = 'https://fnklrqxwyeibfptaxewf.supabase.co';
const SUPA_ANON = import.meta.env.VITE_SUPABASE_ANON?.trim();

// The client app (index.html) runs on the same origin and the same Supabase project,
// so with the default storage key both apps share one auth slot and each login
// overwrites the other's session. Keep the advisor session separate.
const STORAGE_KEY = 'sb-advisor-auth-token';

export const supabase = createClient(SUPA_URL, SUPA_ANON, {
  auth: { storageKey: STORAGE_KEY, detectSessionInUrl: acceptUrlSession(STORAGE_KEY) }
});

export async function signOut() {
  const { error } = await supabase.auth.signOut();
  if (!error) return;
  localStorage.removeItem(STORAGE_KEY);
  window.location.reload();
}
