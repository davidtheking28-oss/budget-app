export function isConnectorToken(req) {
  const payload = (req.headers.get('authorization') || '').split('.')[1]
  if (!payload) return false
  try {
    return 'client_id' in JSON.parse(atob(payload.replace(/-/g, '+').replace(/_/g, '/')))
  } catch {
    return true
  }
}
