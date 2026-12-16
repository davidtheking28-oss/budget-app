import { createClient } from 'jsr:@supabase/supabase-js@2'

const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)

Deno.serve(async (req) => {
  const { data: secretRow } = await admin.from('app_secrets').select('value').eq('key', 'push_cron_secret').maybeSingle()
  if (!secretRow || req.headers.get('x-cron-secret') !== secretRow.value) return new Response('Unauthorized', { status: 401 })

  const cutoff = new Date(Date.now() - 180 * 86400000).toISOString()
  const { data: docs, error } = await admin.from('client_documents').select('id, path').lt('removed_at', cutoff).limit(100)
  if (error) return new Response(error.message, { status: 500 })
  if (!docs.length) return Response.json({ purged: 0 })

  const files = await admin.storage.from('client-documents').remove(docs.map((d) => d.path))
  if (files.error) return new Response(files.error.message, { status: 500 })
  const rows = await admin.from('client_documents').delete().in('id', docs.map((d) => d.id))
  if (rows.error) return new Response(rows.error.message, { status: 500 })
  return Response.json({ purged: docs.length })
})
