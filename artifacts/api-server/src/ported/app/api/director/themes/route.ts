import { HttpResponse } from "@server/http-response"
import { z } from "zod"

import { directorClient, errorMessage } from "@/lib/director/access"
import { brandKindOf, defaultFactsFor } from "@/lib/director/defaults"
import { ensureThemes, themeStats } from "@/lib/director/plan"

export const runtime = "nodejs"

async function settings(supabase: Awaited<ReturnType<typeof directorClient>> & { ok: true }, entityId: string) {
  const { data } = await supabase.supabase.from("entities").select("name, industry, brand_identity").eq("id", entityId).single()
  const identity = (data?.brand_identity ?? {}) as Record<string, unknown>
  const own = Array.isArray(identity.director_facts) ? (identity.director_facts as string[]) : []
  const count = Number(identity.director_daily_count)
  return {
    identity,
    facts: own.length > 0 ? own : defaultFactsFor(brandKindOf({ name: data?.name ?? "", industry: data?.industry ?? "" })),
    factsAreDefault: own.length === 0,
    dailyCount: Number.isInteger(count) && count > 0 ? count : 3,
  }
}

/** The brand's themes, facts and drafts-per-day (creates the starting set first time). */
export async function GET(request: Request) {
  const entityId = new URL(request.url).searchParams.get("entityId") ?? ""
  if (!/^[0-9a-f-]{36}$/i.test(entityId)) return HttpResponse.json({ error: "entityId is required." }, { status: 400 })
  const access = await directorClient(entityId)
  if (!access.ok) return HttpResponse.json({ error: access.error }, { status: access.status })
  try {
    const themes = await ensureThemes(access.supabase, entityId)
    const [{ facts, factsAreDefault, dailyCount }, stats] = await Promise.all([
      settings(access, entityId),
      themeStats(access.supabase, entityId).catch(() => ({})),
    ])
    return HttpResponse.json({ themes, facts, factsAreDefault, dailyCount, stats })
  } catch (error) {
    return HttpResponse.json({ error: errorMessage(error, "Couldn't load themes.") }, { status: 500 })
  }
}

const themeSchema = z.object({
  id: z.string().uuid(),
  every_days: z.number().int().min(0).max(90),
  preferred_weekdays: z.array(z.number().int().min(0).max(6)).max(7),
  preferred_hour: z.number().int().min(0).max(23).nullable(),
  autopilot: z.enum(["auto", "approve", "finish"]),
  enabled: z.boolean(),
})

const bodySchema = z.object({
  entityId: z.string().uuid(),
  themes: z.array(themeSchema).max(60).optional(),
  facts: z.array(z.string().trim().min(1).max(400)).max(30).optional(),
  dailyCount: z.number().int().min(1).max(6).optional(),
})

/** Save theme schedules, autopilot levels, facts and drafts per day. */
export async function PUT(request: Request) {
  const parsed = bodySchema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return HttpResponse.json({ error: "Check the theme settings." }, { status: 400 })
  const { entityId, themes, facts, dailyCount } = parsed.data
  const access = await directorClient(entityId)
  if (!access.ok) return HttpResponse.json({ error: access.error }, { status: access.status })
  try {
    const now = new Date().toISOString()
    for (const t of themes ?? []) {
      const { id, ...fields } = t
      const { error } = await access.supabase.from("content_themes").update({ ...fields, updated_at: now }).eq("id", id).eq("entity_id", entityId)
      if (error) throw new Error(error.message)
    }
    if (facts !== undefined || dailyCount !== undefined) {
      const { identity } = await settings(access, entityId)
      const next = { ...identity }
      if (facts !== undefined) next.director_facts = facts
      if (dailyCount !== undefined) next.director_daily_count = dailyCount
      const { error } = await access.supabase.from("entities").update({ brand_identity: next }).eq("id", entityId)
      if (error) throw new Error(error.message)
    }
    const fresh = await ensureThemes(access.supabase, entityId)
    const s = await settings(access, entityId)
    return HttpResponse.json({ ok: true, themes: fresh, facts: s.facts, factsAreDefault: s.factsAreDefault, dailyCount: s.dailyCount })
  } catch (error) {
    return HttpResponse.json({ error: errorMessage(error, "Couldn't save themes.") }, { status: 500 })
  }
}
