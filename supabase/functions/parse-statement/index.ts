import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.108.2'
import { isConnectorToken } from '../_shared/connector.js'

const CORS = {
  'Access-Control-Allow-Origin': 'https://davidtheking28-oss.github.io',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

const RATE_LIMIT_WINDOW_MS = 10 * 60 * 1000
const DAILY_LIMIT_MAX = 300
// A statement upload fires one call per page/photo at client concurrency ~3, not one
// call per "process" click — a legitimate 15-page upload must never trip this mid-run.
const RATE_LIMIT_MAX = 40
const MAX_IMAGE_CHARS = 4_000_000
const MAX_WAIT_SECONDS = 300

type Limit = { error?: string, retry_after?: number, release?: () => Promise<unknown> }

async function checkRateLimit(req: Request): Promise<Limit> {
  try {
    const authHeader = req.headers.get('Authorization')
    // Fail closed: a bare anon-key caller resolves to no user, and the anon key is
    // public. Letting those through meant uncounted, unlimited Groq calls.
    if (!authHeader || isConnectorToken(req)) return { error: 'unauthorized' }
    const supabase = createClient(
      Deno.env.get('SUPABASE_URL')!,
      Deno.env.get('SUPABASE_ANON_KEY')!,
      { global: { headers: { Authorization: authHeader } } },
    )
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return { error: 'unauthorized' }
    const since = new Date(Date.now() - RATE_LIMIT_WINDOW_MS).toISOString()
    const { data: recent, error: readErr } = await supabase
      .from('ai_requests')
      .select('created_at')
      .eq('user_id', user.id)
      .gte('created_at', since)
      .order('created_at', { ascending: false })
      .limit(RATE_LIMIT_MAX)
    if (readErr) return { error: 'rate_limited' }
    if (recent.length >= RATE_LIMIT_MAX) {
      const free = new Date(recent[recent.length - 1].created_at).getTime() + RATE_LIMIT_WINDOW_MS
      return { error: 'rate_limited', retry_after: Math.max(1, Math.ceil((free - Date.now()) / 1000)) }
    }
    const dayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString()
    const { count: dayCount } = await supabase
      .from('ai_requests')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', user.id)
      .gte('created_at', dayAgo)
    if ((dayCount ?? 0) >= DAILY_LIMIT_MAX) return { error: 'daily_limit' }
    const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)
    const { data: row, error: capErr } = await admin.from('ai_requests').insert({ user_id: user.id }).select('id').single()
    if (capErr) return { error: 'rate_limited' }
    return { release: async () => await admin.from('ai_requests').delete().eq('id', row.id) }
  } catch (err) {
    // Fail CLOSED: a transient DB/auth hiccup must not hand out an unmetered
    // pass to a shared paid API key. Better a retryable error than open quota.
    console.error('rate limit check failed', err)
    return { error: 'rate_limited' }
  }
}

// Source of truth: advisor-app/src/categories.js. Deno edge functions can't
// import across the Vite/React boundary, so this is hardcoded — keep it in sync.
const EXPENSE_CATEGORIES = [
  'מזון לבית','אוכל בחוץ ובילויים','פארם','דלק וחניה','מתנות לאירועים ולשמחות',
  'ביגוד והנעלה','תחב״צ','כבישי אגרה','תספורת וקוסמטיקה','תחביבים','סיגריות',
  'חופשה/טיול','עזרת/שמרטף','תיקוני רכב','בריאות','בעלי חיים','דמי כיס/ילדים',
  'יהדות/חגים','ביטוח לאומי',
  'דיור','ועד בית','גז','ארנונה','מים וביוב','חשמל','ביטוחים','החזר הלוואות + חיוב קבוע','מנויים ושירותים',
  'משכנתא','עסקאות בתשלומים','הזמנות מחו״ל',
  'חינוך, חוגים וקייטנות','עמלת פעולות בערוץ ישיר','דמי כרטיס אשראי','ריבית על המינוס','ליווי פיננסי','שונות'
]
// A transfer into savings is an expense line on the statement (money leaving the
// account) but the advisor still needs to see it split out — it is the one
// category the "cashflow excluding savings" figure subtracts back out.
const SAVINGS_CATEGORY = 'הוראת קבע לחסכון'
const ALL_EXPENSE_CATEGORIES = [...EXPENSE_CATEGORIES, SAVINGS_CATEGORY]
const INCOME_CATEGORIES = [
  'שכר','שכר בן/בת זוג','פרילנס','קצבת ילדים','קצבאות','הכנסה מנכס','מזונות','מתנות','השקעות','אחר'
]

const BUSINESS_EXPENSE_CATEGORIES = [
  'משכורת לחשבון הבית','שכירות','ועד בית','חשמל','מים וביוב','ארנונה','גז','עמלות וריביות בנקים','ביטוחים','מנויים ושירותים',
  'רואה חשבון','מקדמות ביטוח לאומי','מקדמות מס הכנסה','מע״מ','החזר הלוואות + חיוב קבוע','עסקאות בתשלומים',
  'סחורה','קידום ממומן','צרכי משרד','שונות','קמפיינים','שיווק','ספקים','משכורות עובדים','פרילנסרים','צילום','עריכה',
  'ביטוח לאומי עובדים','מזומן ללא מעקב','ביט ללא מעקב','קורסים מקצועיים','רכב ונסיעות','אירוח ופגישות','ייעוץ משפטי','ליווי פיננסי'
]
const BUSINESS_INCOME_CATEGORIES = ['סליקה','העברות','ביט','הפקדות מזומן']

const GUIDE = `Category guide (Israeli merchants, names may be Hebrew or English):
- מזון לבית: supermarkets, grocery, minimarket, butcher, greengrocer, bakery (שופרסל, רמי לוי, ויקטורי, יוחננוף, אושר עד, AM:PM)
- אוכל בחוץ ובילויים: restaurants, cafes, fast food, delivery (Wolt, תן ביס, סיבוס), cinema, shows, streaming
- פארם: drugstores (סופר-פארם, Be, ניו פארם). Health funds, clinics, doctors, optics are בריאות
- דלק וחניה: fuel stations (פז, דלק, סונול, דור אלון, טן), parking (פנגו, סלופארק)
- תחב״צ: bus, train, rav-kav, taxis (Gett, Uber, Yango). Toll roads (כביש 6) are כבישי אגרה
- ביגוד והנעלה: clothing and shoes. תחביבים: books, games, gym, sport
- חופשה/טיול: airlines, hotels, booking sites. תיקוני רכב: garages, tyres, vehicle test
- ליווי פיננסי: payments for financial coaching or advisory, single or in installments
- Electronics, furniture and home stores (KSP, באג, איקאה, מחסני חשמל) are שונות
Use the guide only for categories that appear in the allowed list.`

// free-tier availability varies per model; try in order and use the first that answers
const MODELS = ['qwen/qwen3.8-27b']

async function callGroq(key: string, messages: unknown[]) {
  let last = { status: 0, detail: 'no model tried', retryAfter: 0 }
  for (const model of MODELS) {
    const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` },
      body: JSON.stringify({
        model, messages, ...(model.startsWith('qwen/') ? { reasoning_effort: 'none' } : {}), temperature: 0, max_tokens: 4096,
        response_format: { type: 'json_object' },
      }),
    })
    const ai = await res.json()
    const text = ai?.choices?.[0]?.message?.content
    if (res.ok && ai?.choices?.[0]?.finish_reason === 'length') return { truncated: true as const }
    if (res.ok && text) return { text, model }
    last = { status: res.status, detail: ai?.error?.message ?? 'no text in response', retryAfter: Number(res.headers.get('retry-after')) || 0 }
    console.error('groq failed', model, res.status, String(last.detail).slice(0, 200))
    if (res.status !== 429 && res.status !== 404) break   // real error, not "model unavailable"
  }
  return { error: last }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS })

  try {
    const { release, ...limit } = await checkRateLimit(req)
    if (limit.error) return json(limit, limit.error === 'unauthorized' ? 401 : 429)

    const GROQ_KEY = Deno.env.get('GROQ_API_KEY')
    if (!GROQ_KEY) return json({ error: 'not_configured' }, 503)

    const { image, mediaType, monthHint, business } = await req.json()
    const incomeCategories = business === true ? BUSINESS_INCOME_CATEGORIES : INCOME_CATEGORIES
    const expenseCategories = business === true ? [...BUSINESS_EXPENSE_CATEGORIES, SAVINGS_CATEGORY] : ALL_EXPENSE_CATEGORIES
    if (!image) return json({ error: 'missing_image' }, 400)
    if (typeof image !== 'string' || image.length > MAX_IMAGE_CHARS) return json({ error: 'too_large' }, 413)

    const system = `You read a single page of a credit-card/bank statement (photo or scanned PDF page, Hebrew or English) for a Hebrew budget app. Extract every individual transaction line — skip running balances, subtotals, page headers/footers, and the statement's own summary rows.

For each transaction:
1. date: transaction date as YYYY-MM-DD. These are Israeli documents: a comma is a THOUSANDS separator, not a decimal point — "3,770" means 3770, not 3.77. If the year is missing or ambiguous on the page${monthHint ? ` and the advisor has tagged this file as the month ${monthHint}, prefer that month/year` : ''}, use your best judgement from context on the page.
2. desc: short merchant/description in Hebrew if possible
3. amount: the amount actually charged in shekels in this billing cycle, as a positive number (do not use a minus sign). For an installment purchase use this installment's charge, not the full price. For a foreign purchase use the shekel amount charged, not the foreign amount. Never use the running balance as the amount.
   balance: only on a bank current-account page, the account balance printed on the same row (in a phone app it is the smaller number under the amount), as a number with its sign. Copy it exactly, never calculate it. Otherwise null.
4. type: "income" if money entered the account (salary, deposit, transfer in) or "expense" if money left it (purchase, withdrawal, standing order, transfer out). For a refund, cancellation or credit of an earlier purchase set type to "refund". On a bank current-account page never use "refund": a minus sign means "expense", a green or unsigned amount means "income".

5. category: if type is "income", exactly one of [${incomeCategories.join(', ')}]. If type is "expense", exactly one of [${expenseCategories.join(', ')}] — use "${SAVINGS_CATEGORY}" specifically for a standing transfer into a savings/deposit/investment account, not for regular spending.
Credit-card statements often have a branch column (ענף) next to each merchant (for example מזון, מסעדות, אנרגיה, תקשורת, ביטוח, ביגוד, פארם). When it exists, rely on it together with the merchant name.
${business === true ? 'This is a business account. Ad platforms (Facebook, Google Ads, Taboola) are קידום ממומן, software and phone services are מנויים ושירותים, couriers, cleaning, security and repair people are ספקים, fuel, parking, taxis, garages, flights and hotels are רכב ונסיעות, restaurants, cafes, supermarkets and catering are אירוח ופגישות, lawyers and notaries are ייעוץ משפטי.' : GUIDE}

The page may be a screenshot of a bank or card phone app. Dates are DD.MM.YY. Ignore the status bar, tabs, buttons, menus and the current balance shown at the top. Keep the rows in the order they appear from top to bottom. Skip a row that is cut by the edge of the screen or hidden behind the menu so that its amount is not fully visible.

Also report for the page:
- day_balances: when the page prints the balance once per day on its own line (for example "יתרה ליום 22.10.26"), one entry per such line with that date and balance, copied exactly. These lines are not transactions. Otherwise an empty list
- document_type: "card" for a credit-card itemised list of purchases at merchants, "bank" for a current-account (עו״ש) statement or app screen, also when some of its rows are credit-card company charges, null if unclear
- statement_month: "YYYY-MM" of the billing or statement month this page belongs to (for a card page the month of the charge date, not of the purchases), null if the page does not show it or spans several months

Output ONLY a JSON object:
{"document_type":"bank","statement_month":"YYYY-MM","day_balances":[{"date":"YYYY-MM-DD","balance":123.4}],"transactions":[{"date":"YYYY-MM-DD","desc":"...","amount":123.4,"balance":null,"type":"income","category":"..."}],"page_looks_like_statement":true}

If the page is not a statement page with transaction lines (e.g. a cover page, an ad, or unreadable), output {"transactions":[],"page_looks_like_statement":false}.`

    const out = await callGroq(GROQ_KEY, [
      { role: 'system', content: system },
      {
        role: 'user',
        content: [
          { type: 'text', text: 'Extract every transaction line from this statement page.' },
          { type: 'image_url', image_url: { url: `data:${mediaType || 'image/jpeg'};base64,${image}` } },
        ],
      },
    ])
    if ('truncated' in out) return json({ error: 'truncated' }, 422)
    if ('error' in out && out.error.status === 429) {
      await release?.()
      const wait = Math.ceil(out.error.retryAfter) || 20
      return json(wait > MAX_WAIT_SECONDS ? { error: 'daily_limit' } : { error: 'busy', retry_after: wait }, 429)
    }
    if ('error' in out) return json({ error: 'upstream', status: out.error.status }, 502)
    const text = out.text

    let parsed
    try { parsed = JSON.parse(text.replace(/^\s*```(?:json)?|```\s*$/g, '')) } catch { return json({ error: 'bad_json' }, 502) }
    if (!Array.isArray(parsed?.transactions)) return json({ error: 'bad_json' }, 502)

    const toNumber = (value: unknown) => typeof value === 'number' ? value : typeof value === 'string' && value.trim() ? Number(value.replace(/[^\d.\-]/g, '')) : NaN
    const transactions = parsed.transactions
      .filter((t: unknown) => t && Number.isFinite(toNumber((t as { amount?: unknown }).amount)))
      .map((t: { date?: unknown; desc?: unknown; amount: unknown; balance?: unknown; type?: unknown; category?: unknown }) => {
        const kind = String(t.type || '').toLowerCase()
        const refund = kind === 'refund'
        const type = refund || kind === 'income' || kind === 'credit' ? 'income' : 'expense'
        const validCats = type === 'income' ? incomeCategories : expenseCategories
        return {
          date: isDay(t.date) ? t.date : null,
          desc: typeof t.desc === 'string' ? t.desc : '',
          amount: Math.abs(toNumber(t.amount)),
          balance: Number.isFinite(toNumber(t.balance)) ? toNumber(t.balance) : null,
          type,
          refund,
          category: validCats.includes(t.category as string) ? t.category : null,
        }
      })

    const document_type = parsed.document_type === 'bank' || parsed.document_type === 'card' ? parsed.document_type : null
    const statement_month = /^\d{4}-(0[1-9]|1[0-2])$/.test(parsed.statement_month || '') ? parsed.statement_month : null
    const day_balances = (Array.isArray(parsed.day_balances) ? parsed.day_balances : [])
      .filter((d: { date?: unknown; balance?: unknown }) => isDay(d?.date) && Number.isFinite(toNumber(d.balance)))
      .map((d: { date: string; balance: unknown }) => ({ date: d.date, balance: toNumber(d.balance) }))
    return json({ transactions, day_balances, document_type, statement_month, page_looks_like_statement: !!parsed.page_looks_like_statement }, 200)
  } catch (err) {
    console.error('parse-statement', err)
    return json({ error: 'server' }, 500)
  }
})

const isDay = (value: unknown) => typeof value === 'string' && /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(value)

function json(body: unknown, status: number) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, 'Content-Type': 'application/json' },
  })
}
