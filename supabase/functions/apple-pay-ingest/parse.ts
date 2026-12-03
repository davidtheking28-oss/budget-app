const CUR = '(?:₪|ILS|NIS|ש"ח|ש״ח|שח|שקלים|שקל)'
const NUM = '([0-9][0-9.,]*[0-9]|[0-9])'
const AMOUNT = new RegExp(`${CUR}\\s*${NUM}|${NUM}\\s*${CUR}`, 'i')
const SKIP = /החזר|זיכוי|בוטל|ביטול|נדח|לא אושר|refund|declined|cancel|credit(?:ed)? to/i
const BALANCE = /יתרה|מסגרת|balance|available/i
const WORDS ='(?:at|in|from|to|on|purchase|payment|paid|spent|you|apple pay|אצל|בסך|סך|של|רכישה|תשלום|חיוב|עסקה|שולם|שילמת|בוצעה|בוצע)'
const SEP = '[:·•,.\\-–—|]'
const LEAD = new RegExp(`^(?:${WORDS}(?=\\s|${SEP}|$)|ב[-־‑]|ב\\s|${SEP})\\s*`, 'i')
const TAIL = new RegExp(`(?:(?:^|\\s)(?:${WORDS}|ב)|\\s*ב[-־‑]|\\s*${SEP})$`, 'i')

export type Notice = { merchant: string; amount: string } | { skip: true } | null

export function parseNotice(text: string): Notice {
  const clean = text.replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '').replace(/\u00a0/g, ' ')
  if (SKIP.test(clean)) return { skip: true }
  const lines = clean.split(/\r?\n/).map(l => l.trim()).filter(Boolean)
  const line = lines.find(l => AMOUNT.test(l) && !BALANCE.test(l))
  if (!line) return null
  const m = line.match(AMOUNT)!
  const amount = m[1] ?? m[2]
  let rest = (line.slice(0, m.index) + ' ' + line.slice(m.index! + m[0].length)).replace(/\s+/g, ' ').trim()
  for (let prev = ''; prev !== rest;) {
    prev = rest
    rest = rest.replace(LEAD, '').replace(TAIL, '').trim()
  }
  return { merchant: rest.slice(0, 80), amount }
}
