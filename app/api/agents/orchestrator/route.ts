// 300 is the plan ceiling (Hobby) — see app/api/cron/orchestrator/route.ts
// for the full explanation and the translate-backlog cron that backstops
// this when a run doesn't have time left to finish translating.
export const maxDuration = 300

import { NextResponse } from 'next/server'
import { revalidatePath } from 'next/cache'
import { runOrchestrator } from '@/agents/orchestrator'
import { supabase } from '@/lib/supabase'

export async function POST(request: Request) {
  try {
    const cronSecret = request.headers.get('x-cron-secret')
    const cookie = request.headers.get('cookie') || ''

    if (
      cronSecret !== process.env.CRON_SECRET &&
      !cookie.includes(`admin_session=${process.env.ADMIN_PASSWORD}`)
    ) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    // Automated callers (Hermes on the VPS, other crons) authenticate with the
    // cron secret. They must respect the Content Pilot on/off switch, just like
    // /api/cron/orchestrator does. The admin "Run Now" button (admin cookie)
    // still works when the pilot is off.
    const isAdmin = cookie.includes(`admin_session=${process.env.ADMIN_PASSWORD}`)
    if (!isAdmin) {
      const { data } = await supabase
        .from('settings')
        .select('value')
        .eq('key', 'pilot_enabled')
        .maybeSingle()
      if (data?.value !== 'true') {
        console.log('[API/agents/orchestrator] ContentPilot disabled — skipping automated run')
        return NextResponse.json({ ok: false, reason: 'disabled' })
      }
    }

    // Manual = admin cookie AND the explicit header the Run Now button sends.
    // An automated caller holding the admin cookie still can't bypass the switch.
    const manual = isAdmin && request.headers.get('x-manual-run') === '1'
    const result = await runOrchestrator({ manual })

    // Makale başarıyla yayınlandıysa blog cache'ini anında temizle
    if (result.success && result.article?.slug) {
      revalidatePath('/blog')
      revalidatePath(`/blog/${result.article.slug}`)

      for (const t of result.translations || []) {
        if (t.status === 'ok' && t.slug) {
          const urlSlug = t.slug.replace(`i18n-${t.locale}-`, '')
          revalidatePath(`/${t.locale}/blog`)
          revalidatePath(`/${t.locale}/blog/${urlSlug}`)
        }
      }

      // sitemap.xml has its own 1h ISR cache (app/sitemap.ts) — force fresh.
      revalidatePath('/sitemap.xml')
    }

    const status = result.success ? 200 : 500
    return NextResponse.json(result, { status })
  } catch (err: any) {
    console.error('[API/agents/orchestrator]', err)
    return NextResponse.json({ success: false, error: err.message }, { status: 500 })
  }
}
