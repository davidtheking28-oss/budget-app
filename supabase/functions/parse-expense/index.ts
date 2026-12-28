import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.108.2'
import { isConnectorToken } from '../_shared/connector.js'

const CORS = {
  'Access-Control-Allow-Origin':  'https://davidtheking28-oss.github.io',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

const RATE_LIMIT_WINDOW_MS = 10 * 60 * 1000
const DAILY_LIMIT_MAX = 300
const RATE_LIMIT_MAX = 60
const MAX_MESSAGE_CHARS = 1000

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
    if (!authHeader || isConnectorToken(req)) return false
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

const BUSINESS_CATEGORIES = [
  'סחורה','קידום ממומן','צרכי משרד','קמפיינים','שיווק','ספקים','משכורות עובדים','פרילנסרים','צילום','עריכה','ביטוח לאומי עובדים','קורסים מקצועיים','רכב ונסיעות','אירוח ופגישות','ייעוץ משפטי',
  'משכורת לחשבון הבית','שכירות','ועד בית','חשמל','מים וביוב','ארנונה','גז','עמלות וריביות בנקים','ביטוחים','מנויים ושירותים','רואה חשבון',
  'מקדמות ביטוח לאומי','מקדמות מס הכנסה','מע״מ','החזר הלוואות + חיוב קבוע','עסקאות בתשלומים','ליווי פיננסי','שונות'
]

const BUSINESS_TYPES: Record<string, string> = {
  service: 'The owner sells a service. Online marketplaces are צרכי משרד unless the item is clearly for resale.',
  shop: 'The owner sells products. Wholesalers, food producers and online marketplaces are סחורה.',
  company: 'This is a company with employees. ביטוח לאומי is ביטוח לאומי עובדים, pension and study funds are משכורות עובדים.',
}

const GUIDE = `Category guide (Israeli merchants, names may be Hebrew or English):
- Card-terminal names are often Hebrew written in English letters (Mahsanei Hashmal = מחסני חשמל, Lehamim = לחמים). Read them as the Hebrew business they spell
- מזון לבית: supermarkets, grocery, minimarket, butcher, greengrocer, bakery (שופרסל, רמי לוי, ויקטורי, יוחננוף, אושר עד, AM:PM)
- אוכל בחוץ ובילויים: restaurants, cafes, fast food, delivery (Wolt, תן ביס, סיבוס), cinema, shows, streaming
- פארם: drugstores (סופר-פארם, Be, ניו פארם). Health funds, clinics, doctors, optics are בריאות
- דלק וחניה: fuel stations (פז, דלק, סונול, דור אלון, טן), parking (פנגו, סלופארק)
- תחב״צ: bus, train, rav-kav, taxis (Gett, Uber, Yango). Toll roads (כביש 6) are כבישי אגרה
- ביגוד והנעלה: clothing and shoes. תחביבים: books, games, gym, sport
- חופשה/טיול: airlines, hotels, booking sites. תיקוני רכב: garages, tyres, vehicle test
- תספורת וקוסמטיקה: hair salons, barbers, nails, beauty, cosmetics shops (Sephora, Sabon, Laline, Kiko)
- בעלי חיים: pet shops, vets. מתנות לאירועים ולשמחות: gift shops. דמי כיס/ילדים: toy stores
- Flowers, florists and picture framing are שונות, not gifts
- ליווי פיננסי: payments for financial coaching or advisory, single or in installments
- Electronics, furniture and home stores (KSP, באג, איקאה, מחסני חשמל, Max Stock) are שונות
Use the guide only for categories that appear in the allowed list.`

// free-tier availability varies per model; try in order and use the first that answers
const MODELS = ['qwen/qwen3.8-27b', 'openai/gpt-oss-120b']

async function callGroq(key: string, messages: unknown[]) {
  let last = { status: 0, detail: 'no model tried' }
  for (const model of MODELS) {
    const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` },
      body: JSON.stringify({
        model, messages, ...(model.startsWith('qwen/') ? { reasoning_effort: 'none' } : {}), temperature: 0, max_tokens: 128,
        response_format: { type: 'json_object' },
      }),
    })
    const ai = await res.json()
    const text = ai?.choices?.[0]?.message?.content
    if (res.ok && text) return { text, model }
    last = { status: res.status, detail: ai?.error?.message ?? 'no text in response' }
    console.error('groq failed', model, res.status, String(last.detail).slice(0, 200))
    if (res.status !== 429 && res.status !== 404) break
  }
  return { error: last }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS })

  try {
    const GROQ_KEY = Deno.env.get('GROQ_API_KEY')
    if (!GROQ_KEY) return json({ error: 'not_configured' }, 503)

    if (!await checkRateLimit(req)) return json({ error: 'rate_limited' }, 429)

    const { message, customCats, business, bizType } = await req.json()
    if (!message) return json({ error: 'missing_message' }, 400)
    if (String(message).length > MAX_MESSAGE_CHARS) return json({ error: 'too_long' }, 413)

    const base = business === true ? BUSINESS_CATEGORIES : CATEGORIES
    const extra = cleanCats(customCats)
    const cats = extra.length
      ? [...base.slice(0, -1), ...extra, 'שונות']
      : base

    const system = `You are a budget categorization assistant for a Hebrew personal finance app.
Given a transaction description (in Hebrew or English), extract:
1. category: exactly one of [${cats.join(', ')}]
2. amount: number if mentioned, otherwise null
3. description: clean short name of the merchant/purchase

If unsure about the category, use "שונות".
${business === true ? `This is a business account. Ad platforms (Facebook, Google Ads, Taboola) are קידום ממומן, software and phone services are מנויים ושירותים, couriers, cleaning, security and repair people are ספקים, fuel, parking, taxis, garages, flights and hotels are רכב ונסיעות, restaurants, cafes, supermarkets and catering are אירוח ופגישות, lawyers and notaries are ייעוץ משפטי. ${Object.hasOwn(BUSINESS_TYPES, String(bizType)) ? BUSINESS_TYPES[bizType] : ''}` : GUIDE}
Output ONLY a JSON object: {"category":"...","amount":null,"description":"..."}`

    const out = await callGroq(GROQ_KEY, [
      { role: 'system', content: system },
      { role: 'user', content: String(message) },
    ])
    if ('error' in out) return json({ error: 'upstream', status: out.error.status }, 502)
    const text = out.text

    let parsed
    try { parsed = JSON.parse(text) } catch { return json({ error: 'bad_json' }, 502) }
    if (!cats.includes(parsed?.category)) parsed.category = 'שונות'

    return json(parsed, 200)
  } catch (err) {
    console.error('parse-expense', err)
    return json({ error: 'server' }, 500)
  }
})

function json(body: unknown, status: number) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, 'Content-Type': 'application/json' },
  })
}
