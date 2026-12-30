import type { SupabaseClient } from "@supabase/supabase-js"

import { nzDateKey, nzLocalToUtc } from "@/lib/director/schedule"
import type { uploadBufferToEntityAssets } from "@/lib/social/ensure-public-media"
import type { renderHoursStoryPng } from "@/lib/templates/hours-story-image"
import { isWornLabelFashionEntity } from "@/lib/templates/wls-daily-story"
import {
  dateFromKey,
  parseWebsiteHours,
  planForDay,
  todayFromWebsite,
  type ShopClosure,
  type WebsiteContact,
} from "@/lib/templates/wls-opening-hours"

/**
 * Today's opening hours go up as a Story every morning at 8am, whether or
 * not anyone opens the app. The every-minute dispatch run calls this: once a
 * day it draws the "Open today" Story on the server and books it for
 * Instagram and Facebook Stories, unless today's hours are already booked
 * (from the Opening hours page, or inside an approved daily Story set).
 *
 * Public holidays are left for the owner: the website gives no holiday hours,
 * so posting the usual ones could be wrong. That covers a holiday's own date
 * when it falls on a weekend (Boxing Day on a Saturday), not only the Monday
 * it's observed on. Days the shop's admin marks closed (its holiday
 * closures, read from the website's public holiday notice, plus any
 * template_settings.shop_closures on the brand) get nothing either, and a
 * closed day's "Back" line skips them.
 */

export const DAILY_HOURS_KIND = "daily_hours_story"

/** How late in the day it still books today's hours (NZ time). */
const LAST_HOUR = 14
const POST_HOUR = 8

/** 8am, or five minutes from now (on a five-minute mark) once 8am is near or gone. */
export function hoursPostTime(key: string, now: Date): Date {
  const planned = nzLocalToUtc(key, POST_HOUR)
  if (planned.getTime() > now.getTime() + 5 * 60 * 1000) return planned
  const next = new Date(now.getTime() + 5 * 60 * 1000)
  next.setUTCSeconds(0, 0)
  next.setUTCMinutes(Math.ceil(next.getUTCMinutes() / 5) * 5)
  return next
}

type Row = { status: string; kind: string | null; includes_hours: string | null }

/** Whether today's hours are already booked or out, so nothing goes up twice. */
export function hoursAlreadyCovered(rows: Row[]): boolean {
  return rows.some((row) => {
    if (row.kind === DAILY_HOURS_KIND) return true // any status: a cancelled one was the owner's choice
    if (row.status === "cancelled") return false
    if (row.kind === "opening_hours_story") return true
    return Boolean(row.kind?.startsWith("daily_story_set")) && row.includes_hours === "true"
  })
}

type ClosureLike = { startsOn?: unknown; endsOn?: unknown; name?: unknown; enabled?: unknown; shopClosed?: unknown }

/** The shop's closures from whatever list it comes in: on and shop-closed ones only, as YYYY-MM-DD ranges. */
export function readClosures(value: unknown): ShopClosure[] {
  if (!Array.isArray(value)) return []
  const day = /^\d{4}-\d{2}-\d{2}$/
  return (value as ClosureLike[]).flatMap((item) => {
    if (!item || typeof item !== "object") return []
    if (item.enabled === false || item.shopClosed === false) return []
    const startsOn = typeof item.startsOn === "string" ? item.startsOn.slice(0, 10) : ""
    const endsOn = typeof item.endsOn === "string" ? item.endsOn.slice(0, 10) : startsOn
    if (!day.test(startsOn) || !day.test(endsOn) || endsOn < startsOn) return []
    return [{ startsOn, endsOn, name: typeof item.name === "string" ? item.name : undefined }]
  })
}

export type WebsiteHours = { contact: WebsiteContact; closures: ShopClosure[] }

async function websiteContact(): Promise<WebsiteHours> {
  const site = (process.env.WLS_WEBSITE_URL?.trim() || "https://www.wornlabelsociety.co.nz").replace(/\/+$/, "")
  const response = await fetch(`${site}/api/website-config`, { signal: AbortSignal.timeout(10_000) })
  if (!response.ok) throw new Error(`The website's hours couldn't be read (${response.status}).`)
  const config = (await response.json().catch(() => null)) as { contact?: Record<string, unknown> } | null
  const contact: Record<string, string> = {}
  for (const [field, value] of Object.entries(config?.contact ?? {})) {
    if (typeof value === "string" && value.trim()) contact[field] = value
  }
  return { contact: contact as WebsiteContact, closures: await websiteClosure(site) }
}

/**
 * The admin's current or coming holiday closure, from the website's public
 * holiday notice (the same one the site's banner shows). It only lists one
 * closure, today's or the next one inside its notice window, which is all a
 * morning Story needs. If it can't be read, the Story goes on without it.
 */
async function websiteClosure(site: string): Promise<ShopClosure[]> {
  try {
    const response = await fetch(`${site}/api/public/holiday-timeout`, { signal: AbortSignal.timeout(10_000) })
    if (!response.ok) return []
    return closuresFromNotice(await response.json().catch(() => null))
  } catch {
    return []
  }
}

/** The public holiday notice as a closure, when it's on and the shop itself is shut. */
export function closuresFromNotice(notice: unknown): ShopClosure[] {
  if (!notice || typeof notice !== "object") return []
  const n = notice as { active?: unknown; upcoming?: unknown; shopClosed?: unknown; startsOn?: unknown; endsOn?: unknown; name?: unknown }
  if (n.active !== true && n.upcoming !== true) return []
  return readClosures([{ startsOn: n.startsOn, endsOn: n.endsOn, name: n.name, shopClosed: n.shopClosed }])
}

export type DailyHoursResult = {
  entityId: string
  status: "booked" | "covered" | "skipped" | "error"
  detail?: string
  at?: string
}

type Deps = {
  contact: () => Promise<WebsiteHours | WebsiteContact>
  render: typeof renderHoursStoryPng
  upload: typeof uploadBufferToEntityAssets
}

// Loaded when first needed, so the every-minute run doesn't load the drawing code until a morning needs it.
const DEFAULT_DEPS: Deps = {
  contact: websiteContact,
  render: async (input) => (await import("@/lib/templates/hours-story-image")).renderHoursStoryPng(input),
  upload: async (input) => (await import("@/lib/social/ensure-public-media")).uploadBufferToEntityAssets(input),
}

export async function ensureDailyHoursStories(
  admin: SupabaseClient,
  now = new Date(),
  deps: Deps = DEFAULT_DEPS
): Promise<DailyHoursResult[]> {
  const key = nzDateKey(now)
  if (now.getTime() >= nzLocalToUtc(key, LAST_HOUR).getTime()) return []
  const dayStart = nzLocalToUtc(key, 0)
  const dayEnd = new Date(nzLocalToUtc(key, 23, 59).getTime() + 60 * 1000)

  const { data: entities, error } = await admin.from("entities").select("id, name, industry, brand_identity")
  if (error) throw new Error(error.message)

  const results: DailyHoursResult[] = []
  let site: WebsiteHours | null = null
  for (const entity of entities ?? []) {
    if (!isWornLabelFashionEntity({ name: entity.name as string | null, industry: entity.industry as string | null })) continue
    const identity = (entity.brand_identity ?? {}) as {
      template_settings?: Record<string, unknown> & { shop_closures?: unknown }
      visual_presets?: { template_fonts?: { display?: unknown } }
    }
    if (identity.template_settings?.daily_hours_auto === false) {
      results.push({ entityId: entity.id, status: "skipped", detail: "switched off" })
      continue
    }
    try {
      const { data: rows, error: rowsError } = await admin
        .from("scheduled_posts")
        .select("status, kind:payload->>draft_kind, includes_hours:payload->draft_data->>includes_hours")
        .eq("entity_id", entity.id)
        .gte("scheduled_time", dayStart.toISOString())
        .lt("scheduled_time", dayEnd.toISOString())
      if (rowsError) throw new Error(rowsError.message)
      if (hoursAlreadyCovered((rows ?? []) as Row[])) {
        results.push({ entityId: entity.id, status: "covered" })
        continue
      }

      if (!site) {
        const fetched = await deps.contact()
        site = "contact" in fetched ? (fetched as WebsiteHours) : { contact: fetched as WebsiteContact, closures: [] }
      }
      // The admin's closures, plus any set on the brand in Mad Studio.
      const closures = [...site.closures, ...readClosures(identity.template_settings?.shop_closures)]
      const week = { ...parseWebsiteHours(site.contact), closures }
      const plan = planForDay(week, dateFromKey(key))
      if (plan.closure) {
        results.push({ entityId: entity.id, status: "skipped", detail: `${plan.closure.name ?? "Shop closure"}: the shop is closed today` })
        continue
      }
      if (plan.holiday) {
        results.push({ entityId: entity.id, status: "skipped", detail: `${plan.holiday}: the website has no holiday hours` })
        continue
      }
      if (!plan.hours) {
        results.push({ entityId: entity.id, status: "skipped", detail: "the website gives no hours for today" })
        continue
      }

      const today = todayFromWebsite(week, key)
      const display = identity.visual_presets?.template_fonts?.display
      const png = await deps.render({
        brandName: (entity.name as string) || "Worn Label Society",
        today,
        location: week.location,
        displayFontId: typeof display === "string" ? display : null,
      })
      const url = await deps.upload({
        entityId: entity.id,
        buffer: png,
        contentType: "image/png",
        filenameHint: `hours_${key}`,
      })

      // Checked again just before booking, in case another run got there first.
      const { data: again } = await admin
        .from("scheduled_posts")
        .select("status, kind:payload->>draft_kind, includes_hours:payload->draft_data->>includes_hours")
        .eq("entity_id", entity.id)
        .gte("scheduled_time", dayStart.toISOString())
        .lt("scheduled_time", dayEnd.toISOString())
      if (hoursAlreadyCovered((again ?? []) as Row[])) {
        results.push({ entityId: entity.id, status: "covered" })
        continue
      }

      const at = hoursPostTime(key, now)
      const group = `${DAILY_HOURS_KIND}:${key}`
      const payload = (story: boolean) => ({
        title: "Today's hours",
        caption: "",
        media_url: url,
        media_urls: null,
        story_urls: null,
        placement: story ? "story" : undefined,
        draft_kind: DAILY_HOURS_KIND,
        draft_group: group,
        draft_data: { auto: true, today },
      })
      const base = {
        entity_id: entity.id,
        status: "scheduled",
        mode: "scheduled",
        timing_source: "manual",
        scheduled_time: at.toISOString(),
        created_by: null,
      }
      const { error: insertError } = await admin.from("scheduled_posts").insert([
        { ...base, platform: "instagram_story", payload: payload(false) },
        { ...base, platform: "facebook", payload: payload(true) },
      ])
      if (insertError) throw new Error(insertError.message)
      results.push({ entityId: entity.id, status: "booked", at: at.toISOString() })
    } catch (runError) {
      results.push({
        entityId: entity.id,
        status: "error",
        detail: runError instanceof Error ? runError.message : "Couldn't book today's hours.",
      })
    }
  }
  return results
}
