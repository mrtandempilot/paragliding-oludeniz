export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { outcomeLink, serviceSupabase } from '@/lib/bookings/outcome'

// Evening close-out (Vercel cron, 17:00 UTC = 20:00 Türkiye).
// Every booking whose flight day is today or earlier and is still
// pending/confirmed gets its own Telegram message with one-tap buttons:
// Uçtu · Hava/Ertele · Gelmedi · İptal. Nothing stays open unnoticed.

const SITE = 'https://www.atmosparagliding.com'

function trToday() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Istanbul' }).format(new Date())
}

async function tg(text: string, buttons?: { text: string; url: string }[][]) {
  const token = process.env.TELEGRAM_BOT_TOKEN, chat = process.env.TELEGRAM_CHAT_ID
  if (!token || !chat) throw new Error('TELEGRAM_BOT_TOKEN / TELEGRAM_CHAT_ID not set')
  const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      chat_id: chat, text, disable_web_page_preview: true,
      ...(buttons ? { reply_markup: { inline_keyboard: buttons } } : {}),
    }),
  })
  if (!res.ok) throw new Error(`Telegram ${res.status}: ${await res.text()}`)
}

export async function GET(request: Request) {
  if (request.headers.get('authorization') !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const today = trToday()
  const supabase = serviceSupabase()
  const { data, error } = await supabase
    .from('bookings')
    .select('id,first_name,last_name,flight_date,flight_time,guests,status,phone')
    .lte('flight_date', today)
    .in('status', ['pending', 'confirmed'])
    .order('flight_date', { ascending: true })
    .limit(30)
  if (error) return NextResponse.json({ ok: false, error: error.message }, { status: 500 })

  const open = data || []
  if (!open.length) return NextResponse.json({ ok: true, open: 0 })

  const todays = open.filter(b => b.flight_date === today).length
  const overdue = open.length - todays
  try {
    await tg(
      `🌙 Gün kapanışı — ${today}\n` +
      `${todays ? `Bugün ${todays} uçuş kapatılmayı bekliyor.` : ''}` +
      `${overdue ? `${todays ? '\n' : ''}⚠️ ${overdue} eski uçuş hâlâ açık.` : ''}\n` +
      `Her birinin altındaki butona dokun, açılan sayfada Onayla'ya bas.`,
    )
    for (const b of open) {
      const late = b.flight_date < today ? '⚠️ GEÇMİŞ · ' : ''
      const pend = b.status === 'pending' ? ' · (onaylanmamıştı)' : ''
      await tg(
        `${late}${b.first_name || ''} ${b.last_name || ''}\n${b.flight_date}${b.flight_time ? ' ' + b.flight_time : ''} · ${b.guests || 1} kişi${pend}`,
        [
          [
            { text: '✅ Uçtu', url: outcomeLink(SITE, b.id, 'flown') },
            { text: '🌧 Hava / Ertele', url: outcomeLink(SITE, b.id, 'weather') },
          ],
          [
            { text: '❌ Gelmedi', url: outcomeLink(SITE, b.id, 'no_show') },
            { text: '🚫 İptal', url: outcomeLink(SITE, b.id, 'customer_cancel') },
          ],
        ],
      )
    }
  } catch (e: any) {
    console.error('[daily-close]', e)
    return NextResponse.json({ ok: false, error: e.message }, { status: 500 })
  }
  return NextResponse.json({ ok: true, open: open.length, today: todays, overdue })
}
