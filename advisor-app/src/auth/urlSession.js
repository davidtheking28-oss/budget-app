export const acceptUrlSession = (storageKey) => (url, params) => {
  if (!params.access_token) return Boolean(params.error || params.error_description || params.error_code);
  try {
    const current = JSON.parse(localStorage.getItem(storageKey) || 'null')?.user?.id;
    if (!current || JSON.parse(atob(params.access_token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).sub === current) return true;
  } catch { /* unreadable token */ }
  window.history.replaceState(null, '', window.location.pathname + window.location.search);
  return false;
};
