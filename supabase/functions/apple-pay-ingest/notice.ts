export function expenseNotice(merchant: string, amount: number | null) {
  const who = merchant.trim() || 'Apple Pay'
  if (amount == null) return { title: 'שילמת ב-Apple Pay 💳', body: `${who} · הסכום לא הגיע מהארנק. לחץ כדי להשלים`, url: './' }
  return {
    title: 'נרשמה הוצאה 💳',
    body: `${who} · ₪${Math.ceil(Math.round(amount * 100) / 100).toLocaleString('he-IL')}`,
    url: './',
  }
}

export const setupNotice = {
  title: 'Apple Pay עוד לא מחובר',
  body: 'ודא שיש לך iOS 27, מחק את הקיצור הישן, ובהגדרות ← Apple Pay צור קוד חדש ועקוב אחרי "מדריך עם תמונות"',
  url: './',
}
