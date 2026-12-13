export const dynamic = 'force-dynamic'
export const maxDuration = 60

import { NextResponse } from 'next/server'
import { cookies } from 'next/headers'
import { createClient } from '@supabase/supabase-js'

// Nightly snapshot of Google Search Console + GA4 into Supabase
// (settings.key = 'google_data_snapshot'), so the numbers can be read from
// the database by any tool/session without needing Google API access.
// Auth: Vercel cron (Bearer CRON_SECRET) or a logged-in admin opening the URL.

const SNAPSHOT_KEY = 'google_data_snapshot'

function admin() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    { global: { fetch: (u, o) => fetch(u, { ...o, cache: 'no-store' }) } }
  )
}

function authorized(request: Request) {
  if (request.headers.get('authorization') === `Bearer ${process.env.CRON_SECRET}`) return true
  try {
    return cookies().get('admin_session')?.value === process.env.ADMIN_PASSWORD
  } catch {
    return false
  }
}

async function accessToken(): Promise<string> {
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: process.env.GOOGLE_ADS_CLIENT_ID || '',
      client_secret: process.env.GOOGLE_ADS_CLIENT_SECRET || '',
      refresh_token: process.env.GOOGLE_SEO_REFRESH_TOKEN || '',
      grant_type: 'refresh_token',
    }),
    cache: 'no-store',
  })
  const data: any = await res.json().catch(() => ({}))
  if (!data.access_token) throw new Error(`Google OAuth: ${data.error_description || data.error || res.status}`)
  return data.access_token
}

const day = (offset: number) => new Date(Date.now() - offset * 86400000).toISOString().slice(0, 10)

async function gfetch(token: string, url: string, body?: any) {
  const res = await fetch(url, {
    method: body ? 'POST' : 'GET',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
    cache: 'no-store',
  })
  const data: any = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data?.error?.message || `HTTP ${res.status}`)
  return data
}

async function gsc(token: string) {
  const sites = (await gfetch(token, 'https://searchconsole.googleapis.com/webmasters/v3/sites')).siteEntry || []
  const configured = (process.env.GSC_SITE_URL || '').trim()
  // Snapshot every property that belongs to the current or old domain, plus the configured one.
  const wanted = sites
    .map((s: any) => s.siteUrl as string)
    .filter((u: string) => u === configured || /atmosparagliding|paragliding-oludeniz/.test(u))

  // GSC data lags ~2-3 days: current = last 28 days ending 3 days ago, previous = the 28 before that.
  const cur = { startDate: day(30), endDate: day(3) }
  const prev = { startDate: day(58), endDate: day(31) }
  const props: any[] = []
  for (const site of wanted) {
    const base = `https://searchconsole.googleapis.com/webmasters/v3/sites/${encodeURIComponent(site)}/searchAnalytics/query`
    const p: any = { site, is_configured: site === configured }
    try {
      const [tCur, tPrev, daily, queries, pages, countries] = await Promise.all([
        gfetch(token, base, { ...cur }),
        gfetch(token, base, { ...prev }),
        gfetch(token, base, { ...cur, dimensions: ['date'] }),
        gfetch(token, base, { ...cur, dimensions: ['query'], rowLimit: 30 }),
        gfetch(token, base, { ...cur, dimensions: ['page'], rowLimit: 30 }),
        gfetch(token, base, { ...cur, dimensions: ['country'], rowLimit: 10 }),
      ])
      p.totals = tCur.rows?.[0] || null
      p.totals_prev = tPrev.rows?.[0] || null
      p.daily = daily.rows || []
      p.top_queries = queries.rows || []
      p.top_pages = pages.rows || []
      p.top_countries = countries.rows || []
    } catch (e: any) {
      p.error = e.message
    }
    props.push(p)
  }
  return { configured_site: configured, all_properties: sites, window: cur, prev_window: prev, properties: props }
}

async function ga4(token: string) {
  const id = process.env.GA4_PROPERTY_ID
  if (!id) throw new Error('GA4_PROPERTY_ID missing')
  const url = `https://analyticsdata.googleapis.com/v1beta/properties/${id}:runReport`
  const range = [{ startDate: '28daysAgo', endDate: 'yesterday' }, { startDate: '56daysAgo', endDate: '29daysAgo' }]
  const [byChannel, daily, pages] = await Promise.all([
    gfetch(token, url, {
      dateRanges: range,
      dimensions: [{ name: 'sessionDefaultChannelGroup' }],
      metrics: [{ name: 'sessions' }, { name: 'activeUsers' }, { name: 'engagedSessions' }, { name: 'keyEvents' }],
    }),
    gfetch(token, url, {
      dateRanges: [range[0]],
      dimensions: [{ name: 'date' }],
      metrics: [{ name: 'sessions' }, { name: 'activeUsers' }],
      orderBys: [{ dimension: { dimensionName: 'date' } }],
    }),
    gfetch(token, url, {
      dateRanges: [range[0]],
      dimensions: [{ name: 'pagePath' }],
      metrics: [{ name: 'screenPageViews' }, { name: 'sessions' }],
      limit: 20,
      orderBys: [{ metric: { metricName: 'screenPageViews' }, desc: true }],
    }),
  ])
  const flat = (r: any) =>
    (r.rows || []).map((row: any) => ({
      dims: row.dimensionValues.map((d: any) => d.value),
      vals: row.metricValues.map((m: any) => Number(m.value)),
    }))
  return {
    property_id: id,
    metrics_order: { by_channel: ['sessions', 'activeUsers', 'engagedSessions', 'keyEvents'], daily: ['sessions', 'activeUsers'], pages: ['views', 'sessions'] },
    by_channel: flat(byChannel), // dims: [channel, dateRange] (date_range_0 = last 28d, date_range_1 = previous 28d)
    daily: flat(daily),
    top_pages: flat(pages),
  }
}

export async function GET(request: Request) {
  if (!authorized(request)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const snapshot: any = { fetched_at: new Date().toISOString() }
  try {
    const token = await accessToken()
    const [g, a] = await Promise.allSettled([gsc(token), ga4(token)])
    snapshot.gsc = g.status === 'fulfilled' ? g.value : { error: (g as any).reason?.message }
    snapshot.ga4 = a.status === 'fulfilled' ? a.value : { error: (a as any).reason?.message }
  } catch (e: any) {
    snapshot.error = e.message
  }

  const db = admin()
  const value = JSON.stringify(snapshot)
  const { data: existing } = await db.from('settings').select('id').eq('key', SNAPSHOT_KEY).maybeSingle()
  const save = existing
    ? await db.from('settings').update({ value }).eq('key', SNAPSHOT_KEY)
    : await db.from('settings').insert({ key: SNAPSHOT_KEY, value })

  return NextResponse.json({
    ok: !snapshot.error && !snapshot.gsc?.error && !snapshot.ga4?.error,
    saved: !save.error,
    save_error: save.error?.message,
    error: snapshot.error,
    gsc_error: snapshot.gsc?.error,
    ga4_error: snapshot.ga4?.error,
    gsc_configured_site: snapshot.gsc?.configured_site,
    gsc_properties: snapshot.gsc?.properties?.map((p: any) => ({ site: p.site, clicks: p.totals?.clicks, impressions: p.totals?.impressions, error: p.error })),
    fetched_at: snapshot.fetched_at,
  })
}
