export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { applyOutcome, Outcome, OUTCOME_LABELS, serviceSupabase, verifyOutcome } from '@/lib/bookings/outcome'

// One-tap booking close from the evening Telegram message.
// GET shows a confirmation page (so link previews / accidental taps change
// nothing); the "Onayla" button POSTs back here with the same signed params.

const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!))

function page(title: string, body: string, status = 200) {
  const html = `<!doctype html><html lang="tr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${esc(title)}</title>
<style>body{font-family:system-ui,sans-serif;background:#0f172a;color:#f1f5f9;margin:0;padding:24px;display:flex;justify-content:center}
.c{max-width:420px;width:100%;background:#1e293b;border-radius:16px;padding:22px}h1{font-size:20px;margin:0 0 12px}p{color:#cbd5e1;line-height:1.5}
label{display:block;margin:14px 0 6px;font-size:14px}input{width:100%;box-sizing:border-box;padding:12px;border-radius:10px;border:1px solid #475569;background:#0f172a;color:#f1f5f9;font-size:16px}
button{margin-top:18px;width:100%;padding:14px;border:0;border-radius:12px;background:#f97316;color:#fff;font-size:17px;font-weight:700}a{color:#7dd3fc}</style></head>
<body><div class="c">${body}</div></body></html>`
  return new NextResponse(html, { status, headers: { 'Content-Type': 'text/html; charset=utf-8', 'X-Robots-Tag': 'noindex' } })
}

function params(sp: URLSearchParams | FormData) {
  const g = (k: string) => String(sp.get(k) ?? '')
  return { id: g('id'), o: g('o'), exp: g('exp'), sig: g('sig'), date: g('date'), note: g('note') }
}

export async function GET(request: Request) {
  const p = params(new URL(request.url).searchParams)
  if (!verifyOutcome(p.id, p.o, p.exp, p.sig)) return page('Geçersiz link', '<h1>Link geçersiz ya da süresi dolmuş</h1><p>Admin panelinden kapatabilirsin.</p>', 403)

  const supabase = serviceSupabase()
  const { data: b } = await supabase.from('bookings')
    .select('first_name,last_name,flight_date,flight_time,guests,status,outcome').eq('id', p.id).maybeSingle()
  if (!b) return page('Bulunamadı', '<h1>Rezervasyon bulunamadı</h1>', 404)

  const label = OUTCOME_LABELS[p.o as Outcome]
  const already = b.status === 'completed' || b.status === 'cancelled'
  const needsDate = p.o === 'weather' || p.o === 'rescheduled'
  const hidden = ['id', 'o', 'exp', 'sig'].map(k => `<input type="hidden" name="${k}" value="${esc((p as any)[k])}">`).join('')
  return page('Rezervasyonu kapat', `
    <h1>${esc(label)}</h1>
    <p><b>${esc(b.first_name)} ${esc(b.last_name)}</b><br>${esc(b.flight_date)}${b.flight_time ? ' · ' + esc(b.flight_time) : ''} · ${esc(b.guests)} kişi</p>
    ${already ? `<p>⚠️ Bu rezervasyon zaten kapalı (${esc(b.status)}${b.outcome ? ' / ' + esc(b.outcome) : ''}). Onaylarsan güncellenir.</p>` : ''}
    <form method="post">${hidden}
      ${needsDate ? `<label>Yeni tarih ${p.o === 'weather' ? '(boş bırakırsan "hava yüzünden uçmadı" diye kapanır)' : ''}</label><input type="date" name="date" ${p.o === 'rescheduled' ? 'required' : ''}>` : ''}
      <label>Not (isteğe bağlı)</label><input type="text" name="note" maxlength="300">
      <button type="submit">Onayla</button>
    </form>`)
}

export async function POST(request: Request) {
  const p = params(await request.formData())
  if (!verifyOutcome(p.id, p.o, p.exp, p.sig)) return page('Geçersiz link', '<h1>Link geçersiz ya da süresi dolmuş</h1>', 403)

  const r = await applyOutcome(serviceSupabase(), p.id, p.o as Outcome, {
    newDate: p.date || null, note: p.note || null, actor: 'telegram',
  })
  if (!r.ok) return page('Hata', `<h1>Kaydedilemedi</h1><p>${esc(r.error)}</p>`, 400)
  const moved = r.status === 'confirmed'
  return page('Kaydedildi', `<h1>Kaydedildi ✅</h1><p>${moved ? `Yeni tarih: <b>${esc(r.flight_date)}</b>` : esc(OUTCOME_LABELS[p.o as Outcome])}</p><p><a href="/admin">Admin paneli</a></p>`)
}
