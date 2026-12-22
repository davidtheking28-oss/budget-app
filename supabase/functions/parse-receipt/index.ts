import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.108.2'

const CORS = {
  'Access-Control-Allow-Origin': 'https://davidtheking28-oss.github.io',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

const RATE_LIMIT_WINDOW_MS = 10 * 60 * 1000
const DAILY_LIMIT_MAX = 300
const RATE_LIMIT_MAX = 20
const MAX_IMAGE_CHARS = 4_000_000

function cleanCats(raw: unknown): string[] {
  if (!Array.isArray(raw)) return []
  return raw
    .filter((c): c is string => typeof c === 'string')
    .map((c) => c.replace(/[\[\],\r\n]/g, ' ').trim())
    .filter((c) => c.length > 0 && c.length <= 30)
    .slice(0, 30)
}

async function checkRateLimit(req: Request): Promise<boolean> {
  try {
    const authHeader = req.headers.get('Authorization')
    // Fail closed: a bare anon-key caller resolves to no user, and the anon key is
    // public. Letting those through meant uncounted, unlimited Groq calls.
    if (!authHeader) return false
    const supabase = createClient(
      Deno.env.get('SUPABASE_URL')!,
      Deno.env.get('SUPABASE_ANON_KEY')!,
      { global: { headers: { Authorization: authHeader } } },
    )
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return false
    const since = new Date(Date.now() - RATE_LIMIT_WINDOW_MS).toISOString()
    const { count } = await supabase
      .from('ai_requests')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', user.id)
      .gte('created_at', since)
    if ((count ?? 0) >= RATE_LIMIT_MAX) return false
    const dayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString()
    const { count: dayCount } = await supabase
      .from('ai_requests')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', user.id)
      .gte('created_at', dayAgo)
    if ((dayCount ?? 0) >= DAILY_LIMIT_MAX) return false
    const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)
    const { error: capErr } = await admin.from('ai_requests').insert({ user_id: user.id })
    if (capErr) return false
    return true
  } catch (err) {
    // Fail CLOSED: a transient DB/auth hiccup must not hand out an unmetered
    // pass to a shared paid API key. Better a retryable error than open quota.
    console.error('rate limit check failed', err)
    return false
  }
}

const CATEGORIES = [
  'מזון לבית','אוכל בחוץ ובילויים','פארם','דלק וחניה','מתנות לאירועים ולשמחות',
  'ביגוד והנעלה','תחב״צ','כבישי אגרה','תספורת וקוסמטיקה','תחביבים','סיגריות',
  'חופשה/טיול','עזרת/שמרטף','תיקוני רכב','בריאות','בעלי חיים','דמי כיס/ילדים',
  'יהדות/חגים','ביטוח לאומי','ליווי פיננסי','שונות'
]

// free-tier availability varies per model; try in order and use the first that answers
const MODELS = ['qwen/qwen3.8-27b']

async function callGroq(key: string, messages: unknown[]) {
  let last = { status: 0, detail: 'no model tried' }
  for (const model of MODELS) {
    const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` },
      body: JSON.stringify({
        model, messages, ...(model.startsWith('qwen/') ? { reasoning_effort: 'none' } : {}), temperature: 0, max_tokens: 256,
        response_format: { type: 'json_object' },
      }),
    })
    const ai = await res.json()
    const text = ai?.choices?.[0]?.message?.content
    if (res.ok && text) return { text, model }
    last = { status: res.status, detail: ai?.error?.message ?? 'no text in response' }
    console.error('groq failed', model, res.status, String(last.detail).slice(0, 200))
    if (res.status !== 429 && res.status !== 404) break   // real error, not "model unavailable"
  }
  return { error: last }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS })

  try {
    const allowed = await checkRateLimit(req)
    if (!allowed) return json({ error: 'rate_limited' }, 429)

    const GROQ_KEY = Deno.env.get('GROQ_API_KEY')
    if (!GROQ_KEY) return json({ error: 'not_configured' }, 503)

    const { image, mediaType, customCats } = await req.json()
    if (!image) return json({ error: 'missing_image' }, 400)
    if (typeof image !== 'string' || image.length > MAX_IMAGE_CHARS) return json({ error: 'too_large' }, 413)

    const extra = cleanCats(customCats)
    const cats = extra.length
      ? [...CATEGORIES.slice(0, -1), ...extra, 'שונות']
      : CATEGORIES

    const system = `You read receipt and invoice photos (printed or handwritten, Hebrew or English) for a Hebrew budget app. Extract:
1. amount: the TOTAL paid (number, after discounts/tips). These are Israeli documents: a comma is a THOUSANDS separator, not a decimal point — "3,770" means 3770, not 3.77. Only a period is a decimal point.
2. description: short merchant name in Hebrew if possible
3. category: exactly one of [${cats.join(', ')}]
4. date: purchase date as YYYY-MM-DD, or null if unreadable

Output ONLY a JSON object: {"amount":3770,"description":"...","category":"...","date":"YYYY-MM-DD"}
If the image is not a receipt, output {"error":"not_receipt"}.`

    const out = await callGroq(GROQ_KEY, [
      { role: 'system', content: system },
      {
        role: 'user',
        content: [
          { type: 'text', text: 'Extract the receipt data.' },
          { type: 'image_url', image_url: { url: `data:${mediaType || 'image/jpeg'};base64,${image}` } },
        ],
      },
    ])
    if ('error' in out) return json({ error: 'upstream', status: out.error.status }, 502)
    const text = out.text

    let parsed
    try { parsed = JSON.parse(text) } catch { return json({ error: 'bad_json' }, 502) }
    if (parsed?.error || typeof parsed?.amount !== 'number') return json({ error: 'not_receipt' }, 200)
    if (!cats.includes(parsed.category)) parsed.category = null   // model is free-form; let the client categorize

    return json(parsed, 200)
  } catch (err) {
    console.error('parse-receipt', err)
    return json({ error: 'server' }, 500)
  }
})

function json(body: unknown, status: number) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, 'Content-Type': 'application/json' },
  })
}
