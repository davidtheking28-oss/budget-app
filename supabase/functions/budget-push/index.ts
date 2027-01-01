import { createClient } from 'jsr:@supabase/supabase-js@2'
import * as webpush from 'jsr:@negrel/webpush@0.5.0'
import { clientDocumentsNotice, clientRequestNotice, meetingConfirmedNotice, meetingEveNotice, meetingInviteNotice, meetingTodayNotice } from './notices.ts'
import { isConnectorToken } from '../_shared/connector.js'

const CORS = {
  'Access-Control-Allow-Origin': 'https://davidtheking28-oss.github.io',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

const admin = createClient(
  Deno.env.get('SUPABASE_URL')!,
  Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
)

async function getVapid() {
  const { data } = await admin.from('app_secrets').select('value').eq('key', 'vapid_keys').maybeSingle()
  if (data?.value) {
    return await webpush.importVapidKeys(JSON.parse(data.value), { extractable: false })
  }
  const keys = await webpush.generateVapidKeys({ extractable: true })
  const exported = await webpush.exportVapidKeys(keys)
  await admin.from('app_secrets').insert({ key: 'vapid_keys', value: JSON.stringify(exported) })
  return keys
}

function ilDate(offsetDays = 0) {
  const d = new Date(Date.now() + offsetDays * 86400000)
  return d.toLocaleDateString('en-CA', { timeZone: 'Asia/Jerusalem' })
}

const atMonth = (series: Record<string, any> | undefined, month: string) => {
  const keys = Object.keys(series || {}).filter((k) => k <= month).sort()
  return keys.length ? series![keys[keys.length - 1]] : undefined
}

function nextRenewal(s: any, from: string) {
  let date = String(s.nextDate || '')
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !['monthly', 'annual', 'weekly'].includes(s.cycle)) return date
  const anchor = Math.max(Number(date.slice(8)), Number(s.anchorDay) || 0)
  for (let i = 0; i < 600 && date < from; i++) {
    const [y, m, d] = date.split('-').map(Number)
    if (s.cycle === 'weekly') { date = new Date(Date.UTC(y, m - 1, d + 7)).toISOString().slice(0, 10); continue }
    const first = new Date(Date.UTC(y, m - 1 + (s.cycle === 'annual' ? 12 : 1), 1))
    const days = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate()
    date = first.toISOString().slice(0, 8) + String(Math.min(anchor, days)).padStart(2, '0')
  }
  return date
}

const fmt = (n: number) => '₪' + Math.round(n).toLocaleString('he-IL')

// Mid-month pace check: a category that is not near its limit yet but, at the current daily rate,
// will finish the month well over it. Needs a week of data and a real share already spent so one
// early lump purchase on day 7 does not read as a trend.
function paceProjection(spent: number, limit: number, day: number, daysInMonth: number) {
  if (!limit || !spent || day < 7) return null
  const pct = (spent / limit) * 100
  if (pct < 30 || pct >= 90) return null
  const projected = (spent / day) * daysInMonth
  return projected >= limit * 1.1 ? projected : null
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS })
  if (isConnectorToken(req)) return new Response(JSON.stringify({ error: 'unauthorized' }), { status: 401, headers: CORS })

  const url = new URL(req.url)
  const vapidKeys = await getVapid()

  if (url.searchParams.get('action') === 'vapid') {
    const publicKey = await webpush.exportApplicationServerKey(vapidKeys)
    return new Response(JSON.stringify({ publicKey }), {
      headers: { ...CORS, 'Content-Type': 'application/json' },
    })
  }

  // Called by advisor-app right after scheduling a for_client meeting, so the client
  // hears about it immediately instead of waiting for the next daily cron pass.
  // Authenticated with the advisor's own session (not the cron secret) — RLS on the
  // user-scoped select below is what proves this caller actually owns the meeting.
  if (url.searchParams.get('action') === 'notify-meeting' && req.method === 'POST') {
    const authHeader = req.headers.get('Authorization') || ''
    if (!authHeader) return new Response(JSON.stringify({ error: 'unauthorized' }), { status: 401, headers: CORS })
    const body = await req.json().catch(() => ({}))
    const meetingId = body?.meetingId
    const confirmed = body?.event === 'confirmed'
    if (!meetingId) return new Response(JSON.stringify({ error: 'meetingId required' }), { status: 400, headers: CORS })

    const userClient = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
      global: { headers: { Authorization: authHeader } },
    })
    const { data: meeting } = await userClient.from('advisor_meetings')
      .select('id,client_id,scheduled_at,notes,for_client,status,requested_by_client')
      .eq('id', meetingId).maybeSingle()
    if (!meeting) return new Response(JSON.stringify({ error: 'not_found' }), { status: 404, headers: CORS })
    const notice = confirmed ? (meeting.status === 'confirmed' ? meetingConfirmedNotice(meeting) : null) : meetingInviteNotice(meeting)
    if (!meeting.for_client || !notice) return new Response(JSON.stringify({ sent: 0 }), { headers: CORS })

    const { data: allSubs } = await admin.from('push_subscriptions').select('*').eq('user_id', meeting.client_id)
    const subs = (allSubs || []).filter((sub) => sub.prefs?.advisor !== false)
    if (!subs.length) return new Response(JSON.stringify({ sent: 0 }), { headers: CORS })

    // Same (user_id, kind, key) tuple the daily cron uses for this same meeting — whichever
    // path runs first wins the insert, so the two can never both send.
    const { data: logged } = await admin.from('push_log')
      .insert({ user_id: meeting.client_id, kind: notice.kind, key: notice.key })
      .select().maybeSingle()
    if (!logged) return new Response(JSON.stringify({ sent: 0, duplicate: true }), { headers: CORS })

    const appServer = await webpush.ApplicationServer.new({
      contactInformation: 'mailto:davidtheking27@gmail.com',
      vapidKeys,
    })
    const payload = JSON.stringify({ title: notice.title, body: notice.body, url: './' })
    let sent = 0
    for (const sub of subs) {
      try {
        const subscriber = appServer.subscribe({ endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } })
        await subscriber.pushTextMessage(payload, {})
        sent++
      } catch (err) {
        const status = (err as { response?: Response })?.response?.status
        if (status === 404 || status === 410) {
          await admin.from('push_subscriptions').delete().eq('endpoint', sub.endpoint)
        }
      }
    }
    if (!sent) await admin.from('push_log').delete().eq('user_id', meeting.client_id).eq('kind', notice.kind).eq('key', notice.key)
    return new Response(JSON.stringify({ sent }), { headers: { ...CORS, 'Content-Type': 'application/json' } })
  }

  if (url.searchParams.get('action') === 'notify-task' && req.method === 'POST') {
    const authHeader = req.headers.get('Authorization') || ''
    if (!authHeader) return new Response(JSON.stringify({ error: 'unauthorized' }), { status: 401, headers: CORS })
    const body = await req.json().catch(() => ({}))
    const taskIds = Array.isArray(body?.taskIds) ? body.taskIds.slice(0, 20) : []
    if (!taskIds.length) return new Response(JSON.stringify({ error: 'taskIds required' }), { status: 400, headers: CORS })

    const userClient = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
      global: { headers: { Authorization: authHeader } },
    })
    const { data: tasks } = await userClient.from('advisor_tasks')
      .select('id,client_id,title,for_client').in('id', taskIds).eq('for_client', true).eq('done', false)
    if (!tasks?.length) return new Response(JSON.stringify({ sent: 0 }), { headers: CORS })

    const clientId = tasks[0].client_id
    const { data: allSubs } = await admin.from('push_subscriptions').select('*').eq('user_id', clientId)
    const subs = (allSubs || []).filter((sub) => sub.prefs?.advisor !== false)
    if (!subs.length) return new Response(JSON.stringify({ sent: 0 }), { headers: CORS })

    const fresh = []
    for (const t of tasks.filter((x) => x.client_id === clientId)) {
      const { data: logged } = await admin.from('push_log')
        .insert({ user_id: clientId, kind: 'advisor_task', key: t.id })
        .select().maybeSingle()
      if (logged) fresh.push(t)
    }
    if (!fresh.length) return new Response(JSON.stringify({ sent: 0, duplicate: true }), { headers: CORS })

    const appServer = await webpush.ApplicationServer.new({
      contactInformation: 'mailto:davidtheking27@gmail.com',
      vapidKeys,
    })
    const payload = JSON.stringify({
      title: 'משימה חדשה מהיועץ 📋',
      body: fresh.length === 1 ? fresh[0].title : `${fresh.length} משימות חדשות מהיועץ`,
      url: './',
    })
    let sent = 0
    for (const sub of subs) {
      try {
        const subscriber = appServer.subscribe({ endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } })
        await subscriber.pushTextMessage(payload, {})
        sent++
      } catch (err) {
        const status = (err as { response?: Response })?.response?.status
        if (status === 404 || status === 410) {
          await admin.from('push_subscriptions').delete().eq('endpoint', sub.endpoint)
        }
      }
    }
    if (!sent) {
      await admin.from('push_log').delete().eq('user_id', clientId).eq('kind', 'advisor_task').in('key', fresh.map((task) => task.id))
    }
    return new Response(JSON.stringify({ sent }), { headers: { ...CORS, 'Content-Type': 'application/json' } })
  }

  if (url.searchParams.get('action') === 'notify-client-request' && req.method === 'POST') {
    const authHeader = req.headers.get('Authorization') || ''
    if (!authHeader) return new Response(JSON.stringify({ error: 'unauthorized' }), { status: 401, headers: CORS })
    const userClient = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
      global: { headers: { Authorization: authHeader } },
    })
    const { data: { user } } = await userClient.auth.getUser()
    if (!user) return new Response(JSON.stringify({ error: 'unauthorized' }), { status: 401, headers: CORS })
    const { data: link } = await userClient.from('advisor_clients')
      .select('id,advisor_id,name,client_email,invited_email')
      .eq('client_id', user.id).eq('status', 'pending').eq('requested_by_client', true)
      .order('created_at', { ascending: false }).limit(1).maybeSingle()
    if (!link) return new Response(JSON.stringify({ sent: 0 }), { headers: { ...CORS, 'Content-Type': 'application/json' } })

    const { data: allSubs } = await admin.from('push_subscriptions').select('*').eq('user_id', link.advisor_id)
    const subs = (allSubs || []).filter((sub) => sub.prefs?.advisor !== false)
    if (!subs.length) return new Response(JSON.stringify({ sent: 0 }), { headers: { ...CORS, 'Content-Type': 'application/json' } })

    const notice = clientRequestNotice(link)
    const { data: logged } = await admin.from('push_log')
      .insert({ user_id: link.advisor_id, kind: notice.kind, key: notice.key })
      .select().maybeSingle()
    if (!logged) return new Response(JSON.stringify({ sent: 0, duplicate: true }), { headers: { ...CORS, 'Content-Type': 'application/json' } })

    const appServer = await webpush.ApplicationServer.new({
      contactInformation: 'mailto:davidtheking27@gmail.com',
      vapidKeys,
    })
    const payload = JSON.stringify({ title: notice.title, body: notice.body, url: notice.url })
    let sent = 0
    for (const sub of subs) {
      try {
        const subscriber = appServer.subscribe({ endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } })
        await subscriber.pushTextMessage(payload, {})
        sent++
      } catch (err) {
        const status = (err as { response?: Response })?.response?.status
        if (status === 404 || status === 410) {
          await admin.from('push_subscriptions').delete().eq('endpoint', sub.endpoint)
        }
      }
    }
    if (!sent) await admin.from('push_log').delete().eq('user_id', link.advisor_id).eq('kind', notice.kind).eq('key', notice.key)
    return new Response(JSON.stringify({ sent }), { headers: { ...CORS, 'Content-Type': 'application/json' } })
  }

  if (url.searchParams.get('action') === 'notify-client-documents' && req.method === 'POST') {
    const authHeader = req.headers.get('Authorization') || ''
    if (!authHeader) return new Response(JSON.stringify({ error: 'unauthorized' }), { status: 401, headers: CORS })
    const userClient = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
      global: { headers: { Authorization: authHeader } },
    })
    const { data: { user } } = await userClient.auth.getUser()
    if (!user) return new Response(JSON.stringify({ error: 'unauthorized' }), { status: 401, headers: CORS })
    const none = () => new Response(JSON.stringify({ sent: 0 }), { headers: { ...CORS, 'Content-Type': 'application/json' } })
    const { count: recent } = await userClient.from('client_documents').select('id', { count: 'exact', head: true })
      .eq('client_id', user.id).gte('created_at', new Date(Date.now() - 15 * 60000).toISOString())
    if (!recent) return none()
    const { data: link } = await userClient.from('advisor_clients')
      .select('id,advisor_id,client_id,name,client_email,invited_email')
      .eq('client_id', user.id).in('status', ['active', 'pending'])
      .order('created_at', { ascending: false }).limit(1).maybeSingle()
    if (!link) return none()

    const { data: allSubs } = await admin.from('push_subscriptions').select('*').eq('user_id', link.advisor_id)
    const subs = (allSubs || []).filter((sub) => sub.prefs?.advisor !== false)
    if (!subs.length) return none()

    const notice = clientDocumentsNotice(link, Math.floor(Date.now() / 600000))
    const { data: logged } = await admin.from('push_log')
      .insert({ user_id: link.advisor_id, kind: notice.kind, key: notice.key })
      .select().maybeSingle()
    if (!logged) return new Response(JSON.stringify({ sent: 0, duplicate: true }), { headers: { ...CORS, 'Content-Type': 'application/json' } })

    const appServer = await webpush.ApplicationServer.new({
      contactInformation: 'mailto:davidtheking27@gmail.com',
      vapidKeys,
    })
    const payload = JSON.stringify({ title: notice.title, body: notice.body, url: notice.url })
    let sent = 0
    for (const sub of subs) {
      try {
        const subscriber = appServer.subscribe({ endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } })
        await subscriber.pushTextMessage(payload, {})
        sent++
      } catch (err) {
        const status = (err as { response?: Response })?.response?.status
        if (status === 404 || status === 410) {
          await admin.from('push_subscriptions').delete().eq('endpoint', sub.endpoint)
        }
      }
    }
    if (!sent) await admin.from('push_log').delete().eq('user_id', link.advisor_id).eq('kind', notice.kind).eq('key', notice.key)
    return new Response(JSON.stringify({ sent }), { headers: { ...CORS, 'Content-Type': 'application/json' } })
  }

  const { data: secretRow } = await admin.from('app_secrets').select('value').eq('key', 'push_cron_secret').maybeSingle()
  if (!secretRow || req.headers.get('x-cron-secret') !== secretRow.value) {
    return new Response(JSON.stringify({ error: 'forbidden' }), { status: 403, headers: CORS })
  }

  const appServer = await webpush.ApplicationServer.new({
    contactInformation: 'mailto:davidtheking27@gmail.com',
    vapidKeys,
  })

  if (url.searchParams.get('action') === 'notify-support') {
    const { id, to } = await req.json().catch(() => ({}))
    const { data: message } = await admin.from('support_messages').select('topic,email,body').eq('id', id).maybeSingle()
    if (!message || !to) return new Response(JSON.stringify({ sent: 0 }), { headers: CORS })
    const { data: mine } = await admin.from('push_subscriptions').select('*').eq('user_id', to)
    const payload = JSON.stringify({
      title: `פניית תמיכה: ${message.topic || 'כללי'}`,
      body: `${message.email ? `${message.email} · ` : ''}${message.body}`.slice(0, 400),
      url: './',
    })
    let sent = 0
    for (const sub of mine || []) {
      try {
        const subscriber = appServer.subscribe({ endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } })
        await subscriber.pushTextMessage(payload, {})
        sent++
      } catch (err) {
        const status = (err as { response?: Response })?.response?.status
        if (status === 404 || status === 410) {
          await admin.from('push_subscriptions').delete().eq('endpoint', sub.endpoint)
        }
      }
    }
    return new Response(JSON.stringify({ sent }), { headers: { ...CORS, 'Content-Type': 'application/json' } })
  }

  if (url.searchParams.get('action') === 'meetings-today') {
    const today = ilDate(0)
    const { data: meetings } = await admin.from('advisor_meetings')
      .select('id,client_id,scheduled_at,notes,status')
      .eq('for_client', true).eq('status', 'confirmed')
      .gte('scheduled_at', new Date().toISOString())
      .lt('scheduled_at', new Date(Date.now() + 86400000).toISOString())
    let sent = 0
    for (const m of meetings || []) {
      const notice = meetingTodayNotice(m, today)
      if (!notice) continue
      const { data: allSubs } = await admin.from('push_subscriptions').select('*').eq('user_id', m.client_id)
      const mine = (allSubs || []).filter((sub) => sub.prefs?.advisor !== false)
      if (!mine.length) continue
      const { data: logged } = await admin.from('push_log')
        .insert({ user_id: m.client_id, kind: notice.kind, key: notice.key })
        .select().maybeSingle()
      if (!logged) continue
      let delivered = 0
      for (const sub of mine) {
        try {
          const subscriber = appServer.subscribe({ endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } })
          await subscriber.pushTextMessage(JSON.stringify({ title: notice.title, body: notice.body, url: './' }), {})
          delivered++
        } catch (err) {
          const status = (err as { response?: Response })?.response?.status
          if (status === 404 || status === 410) {
            await admin.from('push_subscriptions').delete().eq('endpoint', sub.endpoint)
          }
        }
      }
      if (!delivered) await admin.from('push_log').delete().eq('user_id', m.client_id).eq('kind', notice.kind).eq('key', notice.key)
      sent += delivered
    }
    return new Response(JSON.stringify({ sent }), { headers: { ...CORS, 'Content-Type': 'application/json' } })
  }

  const { data: subs } = await admin.from('push_subscriptions').select('*')
  if (!subs?.length) return new Response(JSON.stringify({ sent: 0 }), { headers: CORS })

  const { data: households } = await admin.from('households').select('owner_id,member_id')
  const ownerOf = new Map<string, string>()
  households?.forEach((h) => { if (h.member_id) ownerOf.set(h.member_id, h.owner_id) })

  const byUser = new Map<string, typeof subs>()
  subs.forEach((s) => {
    const arr = byUser.get(s.user_id) || []
    arr.push(s)
    byUser.set(s.user_id, arr)
  })

  const today = ilDate(0)
  const tomorrow = ilDate(1)
  const ym = today.slice(0, 7)
  const isFirstOfMonth = today.slice(8) === '01'
  let sent = 0

  for (const [userId, userSubs] of byUser) {
    const dataId = ownerOf.get(userId) || userId
    const { data: bd } = await admin.from('budget_data').select('transactions,budgets,subscriptions,settings').eq('user_id', dataId).maybeSingle()
    if (!bd) continue
    const tx: any[] = bd.transactions || []
    const prefs = { daily: true, budget: true, renewals: true, monthly: true, advisor: true, ...(userSubs[0].prefs || {}) }
    const notifications: { kind: string; key: string; title: string; body: string; url?: string }[] = []

    if (prefs.daily) {
      const hasToday = tx.some((t) => t.type === 'expense' && t.date === today)
      if (!hasToday) {
        notifications.push({ kind: 'daily', key: today, title: 'תזכורת יומית 📝', body: 'עוד לא נרשמו הוצאות היום — 10 שניות וזה מעודכן' })
      }
    }

    if (prefs.budget && bd.budgets) {
      const spent: Record<string, number> = {}
      tx.forEach((t) => { if (t.type === 'expense' && t.date?.startsWith(ym)) spent[t.cat] = (spent[t.cat] || 0) + t.amount })
      const limits: Record<string, number> = { ...(bd.budgets as Record<string, number>) }
      const settings = bd.settings || {}
      if (settings.planApplied && settings.planApplied < ym) {
        for (const [cat, series] of Object.entries(settings.planHistory?.budgets || {})) {
          const planned = atMonth(series as Record<string, number>, ym)
          if (planned !== undefined) limits[cat] = Number(planned)
        }
      }
      for (const [cat, limit] of Object.entries(limits)) {
        if (!limit || !spent[cat]) continue
        const pct = (spent[cat] / limit) * 100
        if (pct >= 100) {
          notifications.push({ kind: 'budget', key: `${ym}:${cat}:100`, title: 'חריגה מתקציב ⚠️', body: `הוצאת ${fmt(spent[cat])} על ${cat} — מעבר לתקציב של ${fmt(limit)}` })
        } else if (pct >= 90) {
          notifications.push({ kind: 'budget', key: `${ym}:${cat}:90`, title: 'מתקרבים לתקרה 📊', body: `נוצלו ${Math.round(pct)}% מתקציב ${cat} (${fmt(spent[cat])} מתוך ${fmt(limit)})` })
        } else {
          const projected = paceProjection(spent[cat], limit, Number(today.slice(8)), new Date(Number(today.slice(0, 4)), Number(today.slice(5, 7)), 0).getDate())
          if (projected) {
            notifications.push({ kind: 'budget', key: `${ym}:${cat}:pace`, title: 'בקצב הזה תחרוג מהתקציב 🔮', body: `${cat}: צפי ${fmt(projected)} החודש מול תקציב ${fmt(limit)}` })
          }
        }
      }
    }

    if (prefs.renewals && bd.subscriptions) {
      for (const s of bd.subscriptions as any[]) {
        const nextDate = nextRenewal(s, today)
        if (s.active && nextDate === tomorrow) {
          notifications.push({ kind: 'renew', key: `${s.id}:${nextDate}`, title: 'חידוש מנוי מחר 🔄', body: `${s.name} יתחדש מחר ב-${fmt(s.amount)}` })
        }
      }
    }

    if (prefs.advisor) {
      // unbounded on purpose: push_log's per-item key (below) makes each task/meeting/note
      // fire exactly once, ever, the first time this cron runs after it's marked for_client —
      // no date window needed, and none of these existed before today's for_client rollout
      const [tasksRes, meetingsRes, notesRes] = await Promise.all([
        admin.from('advisor_tasks').select('id,title').eq('client_id', userId).eq('for_client', true).eq('done', false),
        admin.from('advisor_meetings').select('id,scheduled_at,notes,status,requested_by_client').eq('client_id', userId).eq('for_client', true).gte('scheduled_at', new Date().toISOString()),
        admin.from('advisor_notes').select('id,body').eq('client_id', userId).eq('for_client', true),
      ])
      for (const t of tasksRes.data || []) {
        notifications.push({ kind: 'advisor_task', key: t.id, title: 'משימה חדשה מהיועץ 📋', body: t.title })
      }
      for (const m of meetingsRes.data || []) {
        const invite = meetingInviteNotice(m)
        if (invite) notifications.push(invite)
        const eve = meetingEveNotice(m, tomorrow)
        if (eve) notifications.push(eve)
        const sameDay = meetingTodayNotice(m, today)
        if (sameDay) notifications.push(sameDay)
      }
      for (const n of notesRes.data || []) {
        notifications.push({ kind: 'advisor_note', key: n.id, title: 'הודעה חדשה מהיועץ ✉️', body: n.body.slice(0, 120) })
      }
      const { data: requests } = await admin.from('advisor_clients').select('id,name,client_email,invited_email').eq('advisor_id', userId).eq('status', 'pending').eq('requested_by_client', true)
      for (const l of requests || []) notifications.push(clientRequestNotice(l))
    }

    if (prefs.monthly && isFirstOfMonth) {
      const prev = new Date(new Date(today).getTime() - 86400000)
      const prevYm = prev.toISOString().slice(0, 7)
      const inc = tx.filter((t) => t.type === 'income' && t.date?.startsWith(prevYm)).reduce((s, t) => s + t.amount, 0)
      const exp = tx.filter((t) => t.type === 'expense' && t.date?.startsWith(prevYm)).reduce((s, t) => s + t.amount, 0)
      const incomeTotal = inc || Number((atMonth(bd.settings?.incomeHistory, prevYm) || bd.settings?.incomeSources || []).reduce((s: number, i: any) => s + (parseFloat(i.amount) || 0), 0))
      const bal = incomeTotal - exp
      notifications.push({
        kind: 'monthly', key: prevYm, title: 'סיכום החודש 🗓️',
        body: bal >= 0 ? `הוצאות ${fmt(exp)}, נשארו ${fmt(bal)} — כל הכבוד!` : `הוצאות ${fmt(exp)} — חריגה של ${fmt(-bal)} מההכנסות`,
      })
    }

    for (const n of notifications) {
      const { data: logged } = await admin.from('push_log')
        .insert({ user_id: userId, kind: n.kind, key: n.key })
        .select().maybeSingle()
      if (!logged) continue
      for (const sub of userSubs) {
        try {
          const subscriber = appServer.subscribe({ endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } })
          await subscriber.pushTextMessage(JSON.stringify({ title: n.title, body: n.body, url: n.url || './' }), {})
          sent++
        } catch (err) {
          const status = (err as { response?: Response })?.response?.status
          if (status === 404 || status === 410) {
            await admin.from('push_subscriptions').delete().eq('endpoint', sub.endpoint)
          }
        }
      }
    }
  }

  return new Response(JSON.stringify({ sent }), { headers: { ...CORS, 'Content-Type': 'application/json' } })
})
