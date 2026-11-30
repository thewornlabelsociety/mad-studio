import { timingSafeEqual } from "crypto"
import { HttpResponse } from "@server/http-response"
import type { SupabaseClient } from "@supabase/supabase-js"

import { recordCronHeartbeat } from "@/lib/cron/record-heartbeat"
import { runDirector, todayKey } from "@/lib/director/plan"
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
 * Morning drafts for every brand that has opened its Themes (has theme rows).
 * Run after pull-arrivals so new stock is in the briefing. A brand that
 * already has today's drafts is left alone.
 */
async function runMorning(request: Request) {
  const expected = process.env.CRON_SECRET?.trim()
  if (!expected) return HttpResponse.json({ error: "CRON_SECRET is not configured." }, { status: 500 })
  const header = request.headers.get("authorization") ?? ""
  const provided = header.toLowerCase().startsWith("bearer ") ? header.slice(7).trim() : ""
  if (!provided || !secretsMatch(provided, expected)) return HttpResponse.json({ error: "Unauthorized" }, { status: 401 })

  // The new director tables are not in the generated types yet.
  const admin = createAdminClient() as unknown as SupabaseClient
  const today = todayKey()
  const results: Array<{ entityId: string; ok: boolean; created?: number; skipped?: string; error?: string }> = []
  try {
    const { data: themeRows, error } = await admin.from("content_themes").select("entity_id").eq("enabled", true)
    if (error) throw new Error(error.message)
    const entityIds = [...new Set((themeRows ?? []).map((r) => r.entity_id as string))]

    for (const entityId of entityIds) {
      const { count } = await admin
        .from("director_drafts")
        .select("id", { count: "exact", head: true })
        .eq("entity_id", entityId)
        .eq("run_date", today)
        .neq("status", "replaced")
      if ((count ?? 0) > 0) {
        results.push({ entityId, ok: true, skipped: "already drafted today" })
        continue
      }
      try {
        const result = await runDirector(admin, entityId)
        results.push({ entityId, ok: true, created: result.created, skipped: result.note })
      } catch (runError) {
        results.push({ entityId, ok: false, error: runError instanceof Error ? runError.message : "Drafting failed." })
      }
    }

    const failed = results.filter((r) => !r.ok)
    const created = results.reduce((sum, r) => sum + (r.created ?? 0), 0)
    await recordCronHeartbeat({
      jobName: "director",
      status: failed.length > 0 ? "error" : "ok",
      detail: { brands: results.length, created, failures: failed.map((r) => `${r.entityId}: ${r.error}`) },
    })
    return HttpResponse.json({ ok: failed.length === 0, date: today, created, results })
  } catch (error) {
    const message = error instanceof Error ? error.message : "Morning drafts failed."
    await recordCronHeartbeat({ jobName: "director", status: "error", detail: { message } })
    return HttpResponse.json({ error: message }, { status: 500 })
  }
}

export async function GET(request: Request) {
  return runMorning(request)
}

export async function POST(request: Request) {
  return runMorning(request)
}
