import { createClient } from 'jsr:@supabase/supabase-js@2'
import { TOOLS, callTool } from './tools.js'

const BASE = Deno.env.get('SUPABASE_URL')!
const SELF = `${BASE}/functions/v1/advisor-mcp`
const METADATA = `${SELF}/.well-known/oauth-protected-resource`

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(body === null ? null : JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...headers } })

const unauthorized = () => json({ error: 'unauthorized' }, 401, { 'WWW-Authenticate': `Bearer resource_metadata="${METADATA}"` })

async function authorize(req: Request) {
  const token = req.headers.get('authorization')?.match(/^Bearer (.+)$/i)?.[1]
  if (!token) return null
  const db = createClient(BASE, Deno.env.get('SUPABASE_ANON_KEY')!, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const info = await fetch(`${BASE}/auth/v1/oauth/userinfo`, { headers: { apikey: Deno.env.get('SUPABASE_ANON_KEY')!, Authorization: `Bearer ${token}` } })
  const userId = info.ok ? (await info.json()).sub : (await db.auth.getUser(token)).data?.user?.id
  if (!userId) return null
  const claims = JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')))
  if (!claims.client_id) return null
  const { data: advisor } = await db.from('advisors').select('user_id').eq('user_id', userId).maybeSingle()
  return advisor ? { db, advisorId: userId } : null
}

Deno.serve(async (req) => {
  if (new URL(req.url).pathname.endsWith('/.well-known/oauth-protected-resource')) {
    return json({ resource: SELF, authorization_servers: [`${BASE}/auth/v1`], bearer_methods_supported: ['header'] })
  }
  const session = await authorize(req)
  if (!session) return unauthorized()
  if (req.method !== 'POST') return json(null, 405)
  const message = await req.json().catch(() => null)
  if (!message?.method) return json({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }, 400)
  const { id, method, params } = message
  if (id === undefined) return json(null, 202)
  const result = (value: unknown) => json({ jsonrpc: '2.0', id, result: value })
  if (method === 'initialize') {
    return result({ protocolVersion: params?.protocolVersion || '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'budget-advisor', version: '1.0.0' } })
  }
  if (method === 'ping') return result({})
  if (method === 'tools/list') return result({ tools: TOOLS })
  if (method === 'tools/call') {
    try {
      const output = await callTool(session.db, session.advisorId, params?.name, params?.arguments)
      return result({ content: [{ type: 'text', text: JSON.stringify(output) }] })
    } catch (err) {
      return result({ isError: true, content: [{ type: 'text', text: err instanceof Error ? err.message : String(err) }] })
    }
  }
  return json({ jsonrpc: '2.0', id, error: { code: -32601, message: 'Method not found' } })
})
