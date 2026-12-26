const RESTORE_SKIP = ['id', 'advisor_id', 'client_id', 'updated_at', 'created_at', 'business', 'last_upload_error', 'last_upload_at'];

export function restorePayload(row) {
  return Object.fromEntries(Object.entries(row || {}).filter(([key]) => !RESTORE_SKIP.includes(key)));
}

export function formatWhen(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleString('he-IL', { dateStyle: 'short', timeStyle: 'short' });
}
