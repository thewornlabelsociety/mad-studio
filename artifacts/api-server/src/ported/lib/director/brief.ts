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
/** Older pieces added per category after the newest ones, so every kind of piece is on offer. */
const MAX_PER_CATEGORY_EXTRA = 8

function categoryOf(r: { metrics: unknown }): string {
  return str(obj(r.metrics).listing_category).toLowerCase() || "other"
}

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
  /** FÜDI: what this is (deal, event, post, listing, trail), where, and its dates. */
  fudi?: {
    type: string
    place: string | null
    location: string | null
    endsAt: string | null
    eventDate: string | null
    /** The eatery's Instagram handle, when FÜDI holds it. */
    instagram: string | null
    /** What the post says on FÜDI, e.g. "Favourite snack at Roost: cheesy cauliflower!". */
    about: string | null
  }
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

/** FÜDI item details from the intake's copy_draft.metadata. */
function fudiDetails(r: { brand: string | null; description?: string | null; copy_draft: unknown }): NonNullable<BriefPiece["fudi"]> {
  const m = obj(obj(r.copy_draft).metadata)
  return {
    type: str(m.item_type) || "post",
    place: r.brand,
    location: str(m.location) || null,
    endsAt: str(m.expires_at) || null,
    eventDate: str(m.event_date) || null,
    instagram: str(obj(m.eatery_socials).instagram) || null,
    about: str(r.description).replace(/\s+/g, " ").trim().slice(0, 240) || null,
  }
}

/** Days a FÜDI post, listing or trail stays fresh enough to feature after it comes in. */
const FUDI_FRESH_DAYS: Record<string, number> = { post: 21, listing: 21, drop: 7, dish: 21, trail: 120 }

/**
 * FÜDI only features what's on: deals that haven't ended, events still to
 * come (within three weeks), and recent posts and listings. Never Mad Studio's
 * own promo rows.
 */
function fudiIsCurrent(r: { brand: string | null; copy_draft: unknown; created_at: string }, now: Date): boolean {
  const d = fudiDetails(r)
  if (d.type === "platform_promo") return false
  const t = now.getTime()
  if (d.endsAt) {
    const ends = Date.parse(d.endsAt)
    if (Number.isFinite(ends) && ends < t) return false
  }
  if (d.type === "event") {
    const on = d.eventDate ? Date.parse(d.eventDate) : NaN
    return Number.isFinite(on) && on >= t - DAY_MS / 2 && on <= t + 21 * DAY_MS
  }
  if (d.type === "deal") return Boolean(d.endsAt) || Date.parse(r.created_at) >= t - 7 * DAY_MS
  const days = FUDI_FRESH_DAYS[d.type] ?? 21
  return Date.parse(r.created_at) >= t - days * DAY_MS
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
      .select("id, title, description, brand, price, images, metrics, copy_draft, website_item_id, status, created_at, published_at")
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
    id: string; title: string; description?: string | null; brand: string | null; price: number | string | null; images: string[] | null
    metrics: unknown; copy_draft: unknown; website_item_id: string | null; status: string; created_at: string; published_at: string | null
  }>
  const extraByCategory = new Map<string, number>()
  const pieces: BriefPiece[] = rows
    .filter((r) => {
      const m = obj(r.metrics)
      const availability = str(m.listing_availability)
      const image = (r.images ?? []).find((u) => typeof u === "string" && u.trim())
      if (!image || used.has(r.id)) return false
      if (kind === "fudi") return fudiIsCurrent(r, now)
      // Website stock: only what the shop says is for sale right now.
      if (r.website_item_id) return availability === "available"
      return availability !== "unavailable" && availability !== "sold"
    })
    .sort(newestFirst)
    // The newest pieces, plus older ones from every category: an edit like "summer
    // skirts" needs the skirts on the rail, which are rarely all among the newest.
    .filter((r, i) => {
      if (i < MAX_CANDIDATES) return true
      const c = categoryOf(r)
      const n = extraByCategory.get(c) ?? 0
      if (n >= MAX_PER_CATEGORY_EXTRA) return false
      extraByCategory.set(c, n + 1)
      return true
    })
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
        ...(kind === "fudi" ? { fudi: fudiDetails(r) } : {}),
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
    if (p.fudi) {
      const f = p.fudi
      const bits = [
        f.type, f.place && `at ${f.place}`, f.location, p.price != null && `$${p.price}`,
        f.eventDate && `on ${f.eventDate}`, f.endsAt && `ends ${f.endsAt}`,
        p.addedDaysAgo != null && `came in ${p.addedDaysAgo}d ago`,
      ].filter(Boolean).join(", ")
      const says = f.about ? ` It says: "${f.about.replace(/"/g, "'")}"` : ""
      return `- [${p.id}] ${p.title}${bits ? ` (${bits})` : ""}${says}`
    }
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
    b.kind === "fudi"
      ? "## On FÜDI right now (current deals, upcoming events, recent posts and listings; only feature these, with their real venue and dates)"
      : `## Pieces available to feature (for sale now, not used in the last ${REUSE_WINDOW_DAYS} days, newest first)`,
    pieces.length
      ? pieces.join("\n")
      : b.kind === "fudi"
        ? "- (nothing current: make text-led posts for diners or venues, and don't name a deal, venue, price or time)"
        : "- (none: make text-led posts)",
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
