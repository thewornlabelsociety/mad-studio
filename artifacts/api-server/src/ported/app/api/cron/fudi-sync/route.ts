import { timingSafeEqual } from "crypto"
import { HttpResponse } from "@server/http-response"

import { recordCronHeartbeat } from "@/lib/cron/record-heartbeat"
import { syncFudiSupabaseToMarketingEntities } from "@/lib/inventory/fudi-supabase-sync"
import { syncFudiCollabVenues } from "@/lib/social/collab"
import { FUDI_ENTITY_ID } from "@/lib/studio/fudi-platform"
import { createAdminClient } from "@/lib/supabase/admin"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"
export const maxDuration = 300

function secretsMatch(provided: string, expected: string): boolean {
  const a = Buffer.from(provided)
  const b = Buffer.from(expected)
  return a.length === b.length && timingSafeEqual(a, b)
}

/**
 * Morning pull of FÜDI's current deals, events, posts and exchange listings
 * (read-only from the FÜDI app's database), so the director drafts from what's
 * on today. Run before /api/cron/director.
 */
async function runSync(request: Request) {
  const expected = process.env.CRON_SECRET?.trim()
  if (!expected) return HttpResponse.json({ error: "CRON_SECRET is not configured." }, { status: 500 })
  const header = request.headers.get("authorization") ?? ""
  const provided = header.toLowerCase().startsWith("bearer ") ? header.slice(7).trim() : ""
  if (!provided || !secretsMatch(provided, expected)) return HttpResponse.json({ error: "Unauthorized" }, { status: 401 })

  try {
    const result = await syncFudiSupabaseToMarketingEntities({ madAdmin: createAdminClient() })
    // Eateries that said yes to collab invites during FÜDI onboarding.
    const collabs = await syncFudiCollabVenues({
      supabase: createAdminClient() as unknown as Parameters<typeof syncFudiCollabVenues>[0]["supabase"],
      entityId: FUDI_ENTITY_ID,
    }).catch((err: unknown) => ({ ok: false, added: 0, message: err instanceof Error ? err.message : "failed" }))
    const detail = { imported: result.imported, updated: result.updated, skipped: result.skipped, scanned: result.scanned, sources: result.sources, collabVenuesAdded: collabs.added, collabVenues: collabs.ok ? "ok" : (collabs.message ?? "skipped") }
    await recordCronHeartbeat({ jobName: "fudi-sync", status: "ok", detail })
    return HttpResponse.json({ ok: true, ...detail })
  } catch (error) {
    const message = error instanceof Error ? error.message : "FÜDI sync failed."
    await recordCronHeartbeat({ jobName: "fudi-sync", status: "error", detail: { message } })
    return HttpResponse.json({ ok: false, error: message }, { status: 500 })
  }
}

export async function GET(request: Request) {
  return runSync(request)
}

export async function POST(request: Request) {
  return runSync(request)
}
