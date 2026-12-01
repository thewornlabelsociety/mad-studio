/**
 * The briefing every creative-director step reads: who the brand is, what it
 * has to work with today, what it has posted lately, what's due, what's coming
 * up, the facts it must get right, and what has worked. One briefing, so every
 * draft, rewrite and new idea is consistent and doesn't repeat itself.
 */
import type { SupabaseClient } from "@supabase/supabase-js"

import { brandKindOf, defaultFactsFor, type BrandKind } from "./defaults.ts"
import { shopDotSpecials } from "./dots.ts"
import { nzDateKey, nzSeason, upcomingKeyDates, type KeyDate } from "./schedule.ts"

const DAY_MS = 24 * 60 * 60 * 1000
/** A photo or piece isn't reused within this many days. */
export const REUSE_WINDOW_DAYS = 60
const MAX_CANDIDATES = 40

export type BriefPiece = {
  id: string
  title: string
  brand: string | null
  price: number | null
  wasPrice: number | null
  vibe: string | null
  category: string | null
  size: string | null
  dotColour: string | null
  /** A marketplace seller's piece: their public name. Null = the shop's own stock. */
  seller: string | null
  image: string
  addedDaysAgo: number | null
}

export type BriefPost = { date: string; what: string; channel: string }

export type Brief = {
  entityId: string
  name: string
  kind: BrandKind
  industry: string
  today: string
  weekday: string
  season: string
  tone: string
  tagline: string
  mission: string
  visualVibe: string
  vibes: string[]
  forbiddenWords: string[]
  audiences: string[]
  localContext: string[]
  wants: string[]
  facts: string[]
  /** Worn Label: this week's dot specials from the shop calendar, e.g. "Orange dot: 50% off". */
  dotsThisWeek: string[]
  pieces: BriefPiece[]
  recentPosts: BriefPost[]
  keyDates: KeyDate[]
  lessons: string[]
  /** Published pieces from the last 60 days, best first, with their numbers. */
  performance: { best: string[]; weakest: string[] }
}

type Json = Record<string, unknown>
const obj = (v: unknown): Json => (v && typeof v === "object" && !Array.isArray(v) ? (v as Json) : {})
const str = (v: unknown): string => (typeof v === "string" ? v.trim() : "")
const strs = (v: unknown): string[] =>
  Array.isArray(v) ? v.map((x) => (typeof x === "string" ? x.trim() : str(obj(x).label) || str(obj(x).name))).filter(Boolean) : []
const num = (v: unknown): number | null => {
  const n = typeof v === "number" ? v : typeof v === "string" ? Number(v) : NaN
  return Number.isFinite(n) ? n : null
}

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"]

/** Newest first: higher numeric website ids are newer, then creation time. */
function newestFirst(a: { website_item_id: string | null; created_at: string }, b: { website_item_id: string | null; created_at: string }): number {
  const an = Number(a.website_item_id), bn = Number(b.website_item_id)
  if (Number.isFinite(an) && Number.isFinite(bn) && an !== bn) return bn - an
  return b.created_at.localeCompare(a.created_at)
}

export async function buildBrief(supabase: SupabaseClient, entityId: string, now: Date = new Date()): Promise<Brief> {
  const { data: entity, error } = await supabase
    .from("entities")
    .select("id, name, industry, brand_identity, audience_segments, local_context")
    .eq("id", entityId)
    .single()
  if (error || !entity) throw new Error(error?.message ?? "Brand not found.")

  const identity = obj(entity.brand_identity)
  const kind = brandKindOf({ name: entity.name, industry: entity.industry })
  const since = new Date(now.getTime() - REUSE_WINDOW_DAYS * DAY_MS).toISOString()
  const recentSince = new Date(now.getTime() - 30 * DAY_MS).toISOString()

  const [stockRes, usedDraftsRes, usedPostsRes, postsRes, lessonsRes] = await Promise.all([
    supabase
      .from("marketing_entities")
      .select("id, title, brand, price, images, metrics, website_item_id, status, created_at, published_at")
      .eq("entity_id", entityId)
      .order("created_at", { ascending: false })
      .limit(600),
    supabase
      .from("director_drafts")
      .select("item_ids")
      .eq("entity_id", entityId)
      .in("status", ["ready", "approved"])
      .gte("created_at", since),
    supabase
      .from("scheduled_posts")
      .select("marketing_entity_id")
      .eq("entity_id", entityId)
      .neq("status", "cancelled")
      .gte("scheduled_time", since),
    supabase
      .from("scheduled_posts")
      .select("scheduled_time, platform, payload, caption, status")
      .eq("entity_id", entityId)
      .in("status", ["published", "scheduled"])
      .gte("scheduled_time", recentSince)
      .order("scheduled_time", { ascending: false })
      .limit(40),
    supabase
      .from("campaigns")
      .select("title, ai_takeaway, what_worked, what_didnt_work")
      .eq("entity_id", entityId)
      .or("ai_takeaway.not.is.null,what_worked.not.is.null")
      .order("updated_at", { ascending: false })
      .limit(6),
  ])

  const used = new Set<string>()
  for (const row of usedDraftsRes.data ?? []) for (const id of (row.item_ids as string[] | null) ?? []) used.add(id)
  for (const row of usedPostsRes.data ?? []) if (row.marketing_entity_id) used.add(row.marketing_entity_id as string)

  const rows = (stockRes.data ?? []) as Array<{
    id: string; title: string; brand: string | null; price: number | string | null; images: string[] | null
    metrics: unknown; website_item_id: string | null; status: string; created_at: string; published_at: string | null
  }>
  const pieces: BriefPiece[] = rows
    .filter((r) => {
      const m = obj(r.metrics)
      const availability = str(m.listing_availability)
      const image = (r.images ?? []).find((u) => typeof u === "string" && u.trim())
      if (!image || used.has(r.id)) return false
      // Website stock: only what the shop says is for sale right now.
      if (r.website_item_id) return availability === "available"
      return availability !== "unavailable" && availability !== "sold"
    })
    .sort(newestFirst)
    .slice(0, MAX_CANDIDATES)
    .map((r) => {
      const m = obj(r.metrics)
      const added = Date.parse(r.created_at)
      return {
        id: r.id,
        title: r.title,
        brand: r.brand,
        price: num(r.price),
        wasPrice: num(m.listing_was_price),
        vibe: str(m.listing_vibe) || null,
        category: str(m.listing_category) || null,
        size: str(m.listing_size) || null,
        dotColour: str(m.listing_dot_colour) || null,
        seller: str(m.listing_seller_name) || null,
        image: (r.images ?? []).find((u) => typeof u === "string" && u.trim()) as string,
        addedDaysAgo: Number.isFinite(added) ? Math.floor((now.getTime() - added) / DAY_MS) : null,
      }
    })

  const recentPosts: BriefPost[] = (postsRes.data ?? []).map((p) => {
    const payload = obj(p.payload)
    const what = str(payload.title) || str(payload.draft_kind) || str(p.caption).slice(0, 80) || "post"
    return { date: nzDateKey(new Date(p.scheduled_time as string)), what, channel: String(p.platform) }
  })

  const lessons = (lessonsRes.data ?? [])
    .flatMap((c) => [str(c.ai_takeaway), str(c.what_worked) && `Worked: ${str(c.what_worked)}`, str(c.what_didnt_work) && `Didn't work: ${str(c.what_didnt_work)}`])
    .filter(Boolean)
    .slice(0, 8)

  const performance = rankPerformance(rows, now)

  const ownFacts = strs(identity.director_facts)
  const nzNow = nzDateKey(now)
  return {
    entityId,
    name: entity.name,
    kind,
    industry: str(entity.industry),
    today: nzNow,
    weekday: WEEKDAYS[new Date(`${nzNow}T12:00:00Z`).getUTCDay()],
    season: nzSeason(now),
    tone: str(identity.tone),
    tagline: str(identity.tagline),
    mission: str(identity.core_mission),
    visualVibe: str(identity.visual_vibe),
    vibes: strs(identity.vibes),
    forbiddenWords: strs(identity.forbidden_words),
    audiences: (Array.isArray(entity.audience_segments) ? entity.audience_segments : [])
      .map((s: unknown) => { const o = obj(s); return [str(o.name), str(o.desire) && `wants ${str(o.desire)}`].filter(Boolean).join(": ") })
      .filter(Boolean),
    localContext: strs(entity.local_context),
    wants: strs(identity.wants_list),
    facts: ownFacts.length > 0 ? ownFacts : defaultFactsFor(kind),
    dotsThisWeek: kind === "worn_label"
      ? shopDotSpecials(nzNow).map((d) => `${d.colour.charAt(0)}${d.colour.slice(1).toLowerCase()} dot: ${d.percent}% off`)
      : [],
    pieces,
    recentPosts,
    keyDates: upcomingKeyDates(now, 28),
    lessons,
    performance,
  }
}

/** A post's score: saves and clicks count for more than a passing view. */
export function engagementScore(metrics: unknown): { score: number; reach: number; saved: number; clicks: number; likes: number } {
  const m = obj(metrics)
  const reach = num(m.reach) ?? 0
  const saved = num(m.saved) ?? 0
  const clicks = num(m.clicks) ?? 0
  const likes = num(m.likes) ?? num(m.like_count) ?? 0
  return { score: reach + likes * 3 + saved * 10 + clicks * 15, reach, saved, clicks, likes }
}

function rankPerformance(
  rows: Array<{ title: string; brand: string | null; metrics: unknown; published_at: string | null }>,
  now: Date
): { best: string[]; weakest: string[] } {
  const since = now.getTime() - REUSE_WINDOW_DAYS * DAY_MS
  const scored = rows
    .filter((r) => r.published_at && Date.parse(r.published_at) >= since)
    .map((r) => ({ r, e: engagementScore(r.metrics) }))
    .filter((x) => x.e.reach > 0)
    .sort((a, b) => b.e.score - a.e.score)
  const line = ({ r, e }: (typeof scored)[number]) =>
    `${r.title}${r.brand ? ` (${r.brand})` : ""}: reach ${e.reach}, saves ${e.saved}, clicks ${e.clicks}, posted ${nzDateKey(new Date(r.published_at!))}`
  return {
    best: scored.slice(0, 5).map(line),
    weakest: scored.length >= 8 ? scored.slice(-3).map(line) : [],
  }
}

const list = (items: string[], empty = "(none)") => (items.length ? items.map((x) => `- ${x}`).join("\n") : `- ${empty}`)

/** The briefing as text for the model. Piece ids are the only ids it may use. */
export function briefToText(b: Brief): string {
  const pieces = b.pieces.map((p) => {
    const bits = [
      p.brand, p.category, p.size && `size ${p.size}`, p.vibe && `vibe: ${p.vibe}`,
      p.price != null && `$${p.price}`, p.wasPrice != null && `was $${p.wasPrice}`,
      p.dotColour && `${p.dotColour.toLowerCase()} dot`, p.addedDaysAgo != null && `added ${p.addedDaysAgo}d ago`,
      p.seller ? `sold by marketplace seller ${p.seller}` : "shop stock",
    ].filter(Boolean).join(", ")
    return `- [${p.id}] ${p.title}${bits ? ` (${bits})` : ""}`
  })
  return [
    `# ${b.name}`,
    `Today: ${b.weekday} ${b.today}, NZ ${b.season}.`,
    "",
    "## Voice",
    `Tone: ${b.tone || "(not set)"}`,
    b.tagline && `Tagline: ${b.tagline}`,
    b.mission && `Mission: ${b.mission}`,
    b.visualVibe && `Look: ${b.visualVibe}`,
    b.vibes.length ? `Vibes it shops by: ${b.vibes.join(", ")}` : "",
    `Never use these words: ${b.forbiddenWords.join(", ") || "(none)"}`,
    "",
    "## Audiences",
    list(b.audiences),
    "",
    "## Facts to get right (never contradict, never add offers that aren't here)",
    list(b.facts),
    "",
    b.dotsThisWeek.length ? `## This week's dot specials (in store and online)\n${list(b.dotsThisWeek)}\n` : "",
    "## Local context",
    list(b.localContext),
    b.wants.length ? `\nWants list (pieces the shop is looking for): ${b.wants.join(", ")}` : "",
    "",
    "## Coming up (NZ)",
    list(b.keyDates.map((d) => `${d.name}: ${d.date}, in ${d.daysAway} days`)),
    "",
    `## Pieces available to feature (for sale now, not used in the last ${REUSE_WINDOW_DAYS} days, newest first)`,
    pieces.length ? pieces.join("\n") : "- (none: make text-led posts)",
    "",
    "## Posted in the last 30 days (don't repeat these angles)",
    list(b.recentPosts.map((p) => `${p.date} ${p.channel}: ${p.what}`)),
    "",
    "## What has worked",
    list(b.lessons, "(no campaign notes yet)"),
    "",
    "## Best performing posts, last 60 days (do more like these: same kind of piece, angle, vibe)",
    list(b.performance.best, "(no numbers yet)"),
    b.performance.weakest.length ? `\n## Weakest (avoid repeating these angles)\n${list(b.performance.weakest)}` : "",
  ].filter((line): line is string => typeof line === "string").join("\n")
}
