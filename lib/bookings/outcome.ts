import crypto from 'crypto'
import { createClient, SupabaseClient } from '@supabase/supabase-js'

// How a booking ended. Kept separate from `status` so the rest of the app
// (which only knows pending/confirmed/completed/cancelled) keeps working.
export type Outcome = 'flown' | 'weather' | 'no_show' | 'customer_cancel' | 'rescheduled' | 'other'

export const OUTCOME_LABELS: Record<Outcome, string> = {
  flown: '✅ Uçtu',
  weather: '🌧 Hava — uçmadı',
  no_show: '❌ Gelmedi',
  customer_cancel: '🚫 Müşteri iptal etti',
  rescheduled: '📅 Başka güne alındı',
  other: '• Diğer',
}

export const OUTCOMES = Object.keys(OUTCOME_LABELS) as Outcome[]

export function serviceSupabase(): SupabaseClient {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
  )
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/

/**
 * Close (or reschedule) a booking and write a history row.
 * - flown → status completed
 * - weather / rescheduled with a new date → stays/becomes confirmed on the new date
 * - weather without a date, no_show, customer_cancel, other → status cancelled
 */
export async function applyOutcome(
  supabase: SupabaseClient,
  id: string,
  outcome: Outcome,
  opts: { newDate?: string | null; note?: string | null; actor?: string } = {},
): Promise<{ ok: true; status: string; flight_date: string } | { ok: false; error: string }> {
  if (!OUTCOMES.includes(outcome)) return { ok: false, error: 'invalid outcome' }
  const newDate = opts.newDate && DATE_RE.test(opts.newDate) ? opts.newDate : null
  if (outcome === 'rescheduled' && !newDate) return { ok: false, error: 'new date required' }

  const { data: b, error: readErr } = await supabase
    .from('bookings').select('id,status,flight_date').eq('id', id).maybeSingle()
  if (readErr) return { ok: false, error: readErr.message }
  if (!b) return { ok: false, error: 'booking not found' }

  const moving = (outcome === 'weather' || outcome === 'rescheduled') && !!newDate
  const status = outcome === 'flown' ? 'completed' : moving ? 'confirmed' : 'cancelled'
  const patch: Record<string, unknown> = moving
    ? { status, flight_date: newDate, rescheduled_from: b.flight_date, outcome: null, closed_at: null }
    : { status, outcome, closed_at: new Date().toISOString() }
  if (opts.note) patch.outcome_note = opts.note

  const { error: upErr } = await supabase.from('bookings').update(patch).eq('id', id)
  if (upErr) return { ok: false, error: upErr.message }

  await logEvent(supabase, {
    booking_id: id, actor: opts.actor || 'admin', from_status: b.status, to_status: status,
    outcome, note: opts.note || null, old_date: b.flight_date, new_date: moving ? newDate : null,
  })
  return { ok: true, status, flight_date: (moving ? newDate : b.flight_date) as string }
}

export async function logEvent(supabase: SupabaseClient, row: Record<string, unknown>) {
  const { error } = await supabase.from('booking_events').insert(row)
  if (error) console.warn('[booking_events] insert failed:', error.message)
}

// ── Signed one-tap links (used from Telegram, no login needed) ──────────────
const LINK_TTL_S = 7 * 24 * 3600

function secret() {
  const s = process.env.CRON_SECRET
  if (!s) throw new Error('CRON_SECRET not set')
  return s
}

export function signOutcome(id: string, outcome: Outcome, exp: number) {
  return crypto.createHmac('sha256', secret()).update(`${id}.${outcome}.${exp}`).digest('base64url')
}

export function outcomeLink(base: string, id: string, outcome: Outcome) {
  const exp = Math.floor(Date.now() / 1000) + LINK_TTL_S
  const sig = signOutcome(id, outcome, exp)
  return `${base}/api/bookings/close?id=${id}&o=${outcome}&exp=${exp}&sig=${sig}`
}

export function verifyOutcome(id: string, outcome: string, exp: string, sig: string) {
  if (!OUTCOMES.includes(outcome as Outcome)) return false
  const e = Number(exp)
  if (!Number.isFinite(e) || e < Date.now() / 1000) return false
  const expected = signOutcome(id, outcome as Outcome, e)
  const a = Buffer.from(expected), b = Buffer.from(sig || '')
  return a.length === b.length && crypto.timingSafeEqual(a, b)
}
