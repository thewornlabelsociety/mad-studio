/**
 * The creative director: each morning, picks the themes that are due, reads
 * the brand briefing and drafts the day's posts with the brand's AI model
 * (AI_PRIMARY_MODEL, e.g. Claude Sonnet, with its fallbacks). Drafts land in
 * Today to approve, tweak, swap for a new idea, or skip.
 */
import type { SupabaseClient } from "@supabase/supabase-js"
import { z } from "zod"

import { recordOrchestratedCall } from "@/lib/ai/metering"
import { generateObjectWithFallback } from "@/lib/ai/orchestrator"

import { buildBrief, briefToText, engagementScore, type Brief } from "./brief.ts"
import { ADDED_LATER, brandKindOf, defaultThemesFor, type ThemeFormat, type ThemeGoal } from "./defaults.ts"
import { dueThemes, nzDateKey, nzLocalToUtc, pickSlots, type ScheduledTheme } from "./schedule.ts"

export type ThemeRow = ScheduledTheme & {
  entity_id: string
  about: string
  format: ThemeFormat
  template_slug: string | null
  autopilot: "auto" | "approve" | "finish"
  sort_order: number
}

export type DraftSlide = { headline: string; subhead: string; item_id: string | null }

export type DraftRow = {
  id: string
  entity_id: string
  theme_id: string | null
  run_date: string
  status: "ready" | "approved" | "skipped" | "replaced"
  format: string
  title: string
  hook: string
  reason: string
  slides: DraftSlide[]
  caption: string
  hashtags: string[]
  post_at: string | null
  item_ids: string[]
  alternatives: Array<{ title: string; hook: string }>
  model: string | null
  created_at: string
}

const THEME_SELECT =
  "id, entity_id, key, name, goal, about, format, template_slug, every_days, preferred_weekdays, preferred_hour, autopilot, enabled, last_posted_at, sort_order"

/** The brand's themes, creating its starting set the first time. */
export async function ensureThemes(supabase: SupabaseClient, entityId: string): Promise<ThemeRow[]> {
  const { data, error } = await supabase.from("content_themes").select(THEME_SELECT).eq("entity_id", entityId).order("sort_order")
  if (error) throw new Error(error.message)
  const { data: entity, error: entityError } = await supabase.from("entities").select("name, industry").eq("id", entityId).single()
  if (entityError || !entity) throw new Error(entityError?.message ?? "Brand not found.")

  if (data && data.length > 0) {
    // A brand set up before a theme existed gets it once.
    const have = new Set((data as ThemeRow[]).map((t) => t.key))
    const nextOrder = Math.max(...(data as ThemeRow[]).map((t) => t.sort_order)) + 1
    const missing = defaultThemesFor(brandKindOf(entity))
      .filter((seed) => ADDED_LATER.has(seed.key) && !have.has(seed.key))
      .map((seed, n) => ({ ...seed, entity_id: entityId, sort_order: nextOrder + n }))
    if (missing.length === 0) return data as ThemeRow[]
    const { data: added, error: addError } = await supabase
      .from("content_themes")
      .upsert(missing, { onConflict: "entity_id,key", ignoreDuplicates: true })
      .select(THEME_SELECT)
    if (addError) return data as ThemeRow[]
    return [...(data as ThemeRow[]), ...((added ?? []) as ThemeRow[])].sort((a, b) => a.sort_order - b.sort_order)
  }

  const seeds = defaultThemesFor(brandKindOf(entity)).map((seed, n) => ({ ...seed, entity_id: entityId, sort_order: n }))
  const { data: inserted, error: insertError } = await supabase
    .from("content_themes")
    .upsert(seeds, { onConflict: "entity_id,key", ignoreDuplicates: true })
    .select(THEME_SELECT)
  if (insertError) throw new Error(insertError.message)
  return ((inserted ?? []) as ThemeRow[]).sort((a, b) => a.sort_order - b.sort_order)
}

const slideSchema = z.object({
  headline: z.string().min(1).max(90),
  subhead: z.string().max(160),
  item_id: z.string().nullable(),
})

const draftSchema = z.object({
  theme_key: z.string(),
  title: z.string().min(1).max(90),
  hook: z.string().min(1).max(160),
  angle_note: z.string().max(200),
  slides: z.array(slideSchema).min(1).max(10),
  caption: z.string().min(1).max(600),
  hashtags: z.array(z.string().max(40)).max(10),
  post_time: z.string().regex(/^\d{1,2}:\d{2}$/),
  alternatives: z.array(z.object({ title: z.string().max(90), hook: z.string().max(160) })).max(2),
})

const planSchema = z.object({ drafts: z.array(draftSchema) })

/** Themes that need marketplace sellers' own listings (skipped until one has two or more pieces). */
const NEEDS_SELLER_PIECES = new Set(["seller_spotlight"])

/** Themes whose template needs pieces laid out a particular way. */
const THEME_HINTS: Record<string, string> = {
  this_or_that:
    "Slide 1: an opening line with item_id null. Then 2 to 4 rounds, each two slides in a row: piece A then piece B, the same kind of piece (two jackets, two dresses) in different looks. Last slide: ask people to comment A or B, item_id null.",
  dot_specials: "Slide 1 names this week's dot specials exactly as listed under 'This week's dot specials'. Then pieces wearing those dots. The template works out the prices, so don't put prices in the words. Never say 'certain dots'.",
  seller_spotlight:
    "Feature ONE marketplace seller: only pieces 'sold by marketplace seller' with that same name. Slide 1 names the seller. End by inviting people to shop their pieces and to sell their own on Worn Label.",
  sell_on_wls:
    "A TikTok reel script for people with clothes to sell, 4 to 6 scenes of about 3 seconds, to film on a phone. Each slide is one scene: headline = the on-screen text (3 to 8 words), subhead = what to film (e.g. 'hands folding a jacket into a courier bag', 'scrolling the listing on a phone'). Scene 1 is the hook to a seller: their wardrobe, their side hustle, their stuff earning money. Middle scenes: free to list, shipping and payouts handled, a shop of their own. Last scene: 'Start selling on Worn Label', 'link in bio'. item_id may name a marketplace piece as an example to show; otherwise null. Never name other apps or marketplaces. Don't give the Reseller plan's commission rate; say 'lower commission' if you mention it.",
  three_ways: "Slide 1 is the hero piece. The template styles it three ways; other slides are optional.",
}

/**
 * Worn Label drafts open in the designed templates (The Edit, the editorial card):
 * a title card, then one designed card per piece that already shows the brand,
 * size and price. Slides in between with no piece are dropped, so don't write them.
 */
const WLS_DESIGNED_SLIDES =
  "Slide 1: the title card, item_id null: a headline of 2 to 5 words and a short line under it. Then one slide per piece (2 to 8 pieces): headline is a 1 to 3 word label for that card (e.g. Swimwear, The jacket, Day to night), subhead one short line. No other text-only slides, and no prices or sizes in the slide words (the cards show them). If there are no fitting pieces, write a words-only post: 2 to 5 slides, all item_id null, short lines."

/**
 * FÜDI posts are a real photo from the feed with a short line on it; the photo
 * maker puts the line on the photo. No designed backgrounds.
 */
const FUDI_PHOTO_SLIDES =
  "One photo post: exactly 1 slide (a story may have up to 3 frames, one item each). item_id = the item from 'On FÜDI right now' whose photo it uses (null only if nothing current fits the theme). headline = the line that goes on the photo: 2 to 6 words, a nudge or question, e.g. 'Afternoon drinks, anyone?' or 'Lunch, sorted.'. subhead = empty, or a short where and when from the item, e.g. 'Roost, until 6pm'."

function slideRuleFor(brief: Brief, theme: { key: string; format: ThemeFormat }): string {
  if (brief.kind === "fudi") return FUDI_PHOTO_SLIDES
  return THEME_HINTS[theme.key] ?? (brief.kind === "worn_label" ? WLS_DESIGNED_SLIDES : SLIDE_RULES[theme.format] ?? SLIDE_RULES.carousel)
}

const SLIDE_RULES: Record<ThemeFormat, string> = {
  carousel: "4 to 7 slides. Slide 1 is the hook. The last slide is the call to action.",
  story: "2 to 5 frames, very few words each.",
  reel: "4 to 6 scenes of about 3 seconds. Headline = on-screen text, subhead = what's shown.",
  single: "Exactly 1 slide.",
}

function systemPrompt(brief: Brief): string {
  const common = [
    `You are the creative director for "${brief.name}". You plan and write its social posts.`,
    "Write in the brand's own voice to its customers: never as an agency, never about marketing.",
    "Plain NZ English. No emojis. No exclamation-mark spam. Short lines that read well on a phone.",
    "Only use facts from the briefing. Never invent prices, offers, dates, venues or claims.",
    "Don't repeat an angle from the last 30 days. Tie in the season or a coming date when it fits naturally.",
    "Lean into what the best-performing posts have in common (the kind of piece, the angle, the vibe) and steer away from the weakest.",
    "Think about the grid: vary the look across the day's drafts so the feed doesn't show three of the same thing in a row.",
    "Captions: under 450 characters, line breaks allowed, hashtags go in the hashtags list only.",
    "Hashtags: lowercase, no #, specific to NZ and the post, at most 8.",
  ]
  if (brief.kind === "fudi") {
    return [
      ...common,
      "Only feature items by the exact ids listed under 'On FÜDI right now'. Use each item once across all drafts.",
      "Say what the dish, deal or event actually is, from what the item says on FÜDI, and name its venue in the caption, never only FÜDI.",
      "Name the venue exactly as listed. Give a deal's end and an event's date exactly as listed, in plain words (Friday 5pm, Saturday 12 December). If an item has no date, don't give one.",
      "Most posts speak to diners: what's on, where, and why it's worth leaving home for. The 'For venues' theme speaks to venue owners about listing on FÜDI.",
      "Warm, local and hungry, never salesy: no hype words, no countdown pressure.",
      "Every post's job is to get people into the FÜDI app. End each caption with one short line that sends them there, e.g. 'It's on FÜDI. Link in bio.' For venue owners: 'List your venue at fudi.nz.'",
      "When re-sharing someone's post (Spotted on FÜDI), credit the venue by name and never claim the photo as FÜDI's own.",
    ].join("\n")
  }
  return [
    ...common,
    "Only feature pieces by the exact ids listed under 'Pieces available'. Use each piece once across all drafts.",
    "Pieces marked 'shop stock' are the shop's own, in store now. Pieces marked 'sold by marketplace seller' belong to that seller: credit them by name, and never mix the two up. Never present any piece as something the shop wants to buy.",
    "Match each piece to the theme: sale themes use pieces with a 'was' price or this week's dots; a vibe edit uses one vibe; designer drops use known designer labels.",
    "Every piece must fit every part of the post's angle. If it names a kind of piece (skirts, jackets, swimwear), use only that kind: go by the category and title, and never put dresses in a skirts edit or tops in a jeans edit. If it names a season or occasion, each piece must suit it. For summer: light and breezy fabrics and cuts (linen, cotton, silk, slip, floral, mini, maxi, broderie, beach and holiday pieces). Leave out workwear and winter pieces (pencil, tailored, suiting, office, wool, tweed, leather, heavy knit). Pieces on special (a dot or a 'was' price) that fit are welcome in any edit. Use fewer pieces rather than one that doesn't fit.",
    "Write brand names the way the brand does (Levi's, not Levis). Keep it editorial and calm: no hype words, no 'cheap', no countdown pressure.",
  ].join("\n")
}

function slotPrompt(slots: ReturnType<typeof pickSlots<ThemeRow>>, brief: Brief): string {
  return [
    briefToText(brief),
    "",
    "# Today's slots (write one draft per slot, in this order)",
    ...slots.map((s, n) => [
      `${n + 1}. theme_key "${s.theme.key}": ${s.theme.name} (${s.theme.goal}, ${s.theme.format})`,
      `   About: ${s.theme.about}`,
      `   Why today: ${s.why}`,
      `   Slides: ${slideRuleFor(brief, s.theme)}`,
      s.theme.preferred_hour != null ? `   Post at ${s.theme.preferred_hour}:00 unless the brief says otherwise.` : "   Pick the best NZ time for this audience.",
    ].join("\n")),
    "",
    "For each draft: a short internal title, the hook (first line people see), angle_note (one line on why this angle), slides, caption, hashtags, post_time (HH:MM, 24h, NZ), and up to 2 alternative angles (title + hook) for the same slot.",
  ].join("\n")
}

type CleanDraft = z.infer<typeof draftSchema>

/** Keep only listed piece ids, each used once across the day. */
function cleanItems(drafts: CleanDraft[], brief: Brief): CleanDraft[] {
  const known = new Set(brief.pieces.map((p) => p.id))
  const usedToday = new Set<string>()
  return drafts.map((d) => ({
    ...d,
    slides: d.slides.map((s) => {
      if (!s.item_id || !known.has(s.item_id) || usedToday.has(s.item_id)) return { ...s, item_id: null }
      usedToday.add(s.item_id)
      return s
    }),
  }))
}

function postAt(today: string, time: string, theme: ThemeRow, now: Date): string {
  const [h, m] = time.split(":").map(Number)
  const hour = theme.preferred_hour ?? Math.min(Math.max(h, 6), 22)
  let at = nzLocalToUtc(today, hour, theme.preferred_hour != null ? 0 : m)
  // Already past: give it the next round hour today, or the same time tomorrow.
  if (at.getTime() < now.getTime() + 15 * 60 * 1000) {
    const next = new Date(now.getTime() + 60 * 60 * 1000)
    at = next.getTime() < nzLocalToUtc(today, 22).getTime() ? next : new Date(at.getTime() + 24 * 60 * 60 * 1000)
  }
  return at.toISOString()
}

function toRow(d: CleanDraft, theme: ThemeRow, why: string, brief: Brief, model: string, now: Date) {
  return {
    entity_id: brief.entityId,
    theme_id: theme.id,
    run_date: brief.today,
    status: "ready" as const,
    format: theme.format,
    title: d.title,
    hook: d.hook,
    reason: d.angle_note ? `${why}. ${d.angle_note}` : why,
    slides: d.slides,
    caption: d.caption,
    hashtags: d.hashtags.map((t) => t.replace(/^#/, "").toLowerCase()).slice(0, 8),
    post_at: postAt(brief.today, d.post_time, theme, now),
    item_ids: d.slides.map((s) => s.item_id).filter((x): x is string => !!x),
    alternatives: d.alternatives,
    model,
  }
}

async function meter(entityId: string, label: string, model: Parameters<typeof recordOrchestratedCall>[0]["model"], usage: unknown, started: number, metadata: Record<string, unknown>) {
  try {
    await recordOrchestratedCall({ entityId, agentType: "creative_director", agentLabel: label, model, usage, durationMs: Date.now() - started, metadata })
  } catch (error) {
    console.warn("[director] metering skipped", error)
  }
}

export type RunResult = { created: number; due: number; drafts: DraftRow[]; note?: string }

/** Draft today's posts for one brand. Today's unhandled drafts are replaced. */
export async function runDirector(supabase: SupabaseClient, entityId: string, opts: { now?: Date; count?: number } = {}): Promise<RunResult> {
  const now = opts.now ?? new Date()
  const themes = await ensureThemes(supabase, entityId)
  const { data: entity } = await supabase.from("entities").select("brand_identity").eq("id", entityId).single()
  const configured = Number((entity?.brand_identity as Record<string, unknown> | null)?.director_daily_count)
  const count = opts.count ?? (Number.isInteger(configured) && configured > 0 ? Math.min(configured, 6) : 3)

  // A seller spotlight needs a marketplace seller with at least two pieces to show.
  const brief = await buildBrief(supabase, entityId, now)
  const bySeller = new Map<string, number>()
  for (const p of brief.pieces) if (p.seller) bySeller.set(p.seller, (bySeller.get(p.seller) ?? 0) + 1)
  const hasSellerToFeature = [...bySeller.values()].some((n) => n >= 2)
  const due = dueThemes(themes.filter((t) => hasSellerToFeature || !NEEDS_SELLER_PIECES.has(t.key)), now)
  const slots = pickSlots(due, count)
  if (slots.length === 0) return { created: 0, due: 0, drafts: [], note: "Nothing is due today. Change how often themes post, or draft one by hand." }

  const started = Date.now()
  const { object, model, usage } = await generateObjectWithFallback({
    schema: planSchema,
    schemaName: "MorningDrafts",
    schemaDescription: "Today's social post drafts, one per slot",
    system: systemPrompt(brief),
    prompt: slotPrompt(slots, brief),
    temperature: 0.7,
    maxOutputTokens: 6000,
  })
  await meter(entityId, "Morning drafts", model, usage, started, { slots: slots.length })

  const byKey = new Map(slots.map((s) => [s.theme.key, s]))
  const drafts = cleanItems(object.drafts.filter((d) => byKey.has(d.theme_key)), brief)
  const rows = drafts.map((d) => {
    const slot = byKey.get(d.theme_key)!
    return toRow(d, slot.theme, slot.why, brief, `${model.provider}:${model.modelId}`, now)
  })

  await supabase.from("director_drafts").update({ status: "replaced", updated_at: now.toISOString() })
    .eq("entity_id", entityId).eq("run_date", brief.today).eq("status", "ready")
  const { data: inserted, error } = await supabase.from("director_drafts").insert(rows).select("*")
  if (error) throw new Error(error.message)
  return { created: inserted?.length ?? 0, due: due.length, drafts: (inserted ?? []) as DraftRow[] }
}

/** Rewrite one draft: a tweak ("shorter"), a swap of pieces, or a fresh angle. */
export async function reviseDraft(supabase: SupabaseClient, draftId: string, instruction: string, opts: { fresh?: boolean; now?: Date } = {}): Promise<DraftRow> {
  const now = opts.now ?? new Date()
  const { data: draft, error } = await supabase.from("director_drafts").select("*").eq("id", draftId).single()
  if (error || !draft) throw new Error(error?.message ?? "Draft not found.")
  const current = draft as DraftRow
  const { data: themeRow } = current.theme_id
    ? await supabase.from("content_themes").select(THEME_SELECT).eq("id", current.theme_id).single()
    : { data: null }
  const theme = (themeRow ?? {
    id: "", entity_id: current.entity_id, key: "custom", name: current.title, goal: "inspire" as ThemeGoal, about: "",
    format: (current.format as ThemeFormat) ?? "carousel", template_slug: null, every_days: 0, preferred_weekdays: [],
    preferred_hour: null, autopilot: "approve" as const, enabled: true, last_posted_at: null, sort_order: 0,
  }) as ThemeRow

  const brief = await buildBrief(supabase, current.entity_id, now)
  // Its own pieces stay available to it.
  const own = new Set(current.item_ids)
  if (own.size > 0) {
    const { data: ownRows } = await supabase.from("marketing_entities").select("id, title, brand, price, images, metrics").in("id", [...own])
    for (const r of ownRows ?? []) {
      if (!brief.pieces.some((p) => p.id === r.id)) {
        brief.pieces.unshift({ id: r.id, title: r.title, brand: r.brand, price: Number(r.price) || null, wasPrice: null, vibe: null, category: null, size: null, dotColour: null, seller: typeof (r.metrics as Record<string, unknown> | null)?.listing_seller_name === "string" ? String((r.metrics as Record<string, unknown>).listing_seller_name) : null, image: (r.images ?? [])[0] ?? "", addedDaysAgo: null })
      }
    }
  }

  const ask = opts.fresh
    ? `Write a completely different angle for this slot. Don't reuse these: "${current.title}" / "${current.hook}"${current.alternatives.length ? ` or ${current.alternatives.map((a) => `"${a.title}"`).join(", ")}` : ""}. Use different pieces where you can.`
    : `Rewrite this draft. The owner asked: "${instruction.slice(0, 300)}". Keep everything else that works. Keep the same pieces unless asked to change them.`

  const started = Date.now()
  const { object, model, usage } = await generateObjectWithFallback({
    schema: draftSchema,
    schemaName: "RevisedDraft",
    system: systemPrompt(brief),
    prompt: [
      briefToText(brief),
      "",
      `# The slot: theme_key "${theme.key}": ${theme.name} (${theme.goal}, ${theme.format})`,
      `About: ${theme.about || "(custom)"}`,
      `Slides: ${slideRuleFor(brief, theme)}`,
      "",
      "# The current draft",
      JSON.stringify({ title: current.title, hook: current.hook, slides: current.slides, caption: current.caption, hashtags: current.hashtags }, null, 1),
      "",
      `# What to do\n${ask}`,
    ].join("\n"),
    temperature: opts.fresh ? 0.9 : 0.5,
    maxOutputTokens: 2500,
  })
  await meter(current.entity_id, opts.fresh ? "New idea" : "Tweak draft", model, usage, started, { draftId })

  const [clean] = cleanItems([object], brief)
  const reasonBase = current.reason.split(". ")[0]
  const row = toRow(clean, theme, reasonBase, brief, `${model.provider}:${model.modelId}`, now)
  const alternatives = opts.fresh
    ? [{ title: current.title, hook: current.hook }, ...row.alternatives].slice(0, 3)
    : row.alternatives
  const { data: updated, error: updateError } = await supabase
    .from("director_drafts")
    .update({
      title: row.title, hook: row.hook, reason: row.reason, slides: row.slides, caption: row.caption,
      hashtags: row.hashtags, item_ids: row.item_ids, alternatives, model: row.model,
      post_at: current.post_at ?? row.post_at, status: "ready", updated_at: now.toISOString(),
    })
    .eq("id", draftId)
    .select("*")
    .single()
  if (updateError || !updated) throw new Error(updateError?.message ?? "Couldn't save the draft.")
  return updated as DraftRow
}

/** Approve (going to Studio to post) or skip. Approving marks the theme as posted. */
export async function setDraftStatus(supabase: SupabaseClient, draftId: string, status: "approved" | "skipped" | "ready", now: Date = new Date()): Promise<DraftRow> {
  const { data, error } = await supabase
    .from("director_drafts")
    .update({ status, updated_at: now.toISOString() })
    .eq("id", draftId)
    .select("*")
    .single()
  if (error || !data) throw new Error(error?.message ?? "Draft not found.")
  const draft = data as DraftRow
  if (status === "approved" && draft.theme_id) {
    await supabase.from("content_themes").update({ last_posted_at: now.toISOString(), updated_at: now.toISOString() }).eq("id", draft.theme_id)
  }
  return draft
}

export type ThemeStats = { used: number; reach: number; saves: number; clicks: number; avgReach: number | null }

/** How each theme's posts have done in the last 90 days, from the pieces they featured. */
export async function themeStats(supabase: SupabaseClient, entityId: string, now: Date = new Date()): Promise<Record<string, ThemeStats>> {
  const since = new Date(now.getTime() - 90 * 24 * 60 * 60 * 1000).toISOString()
  const { data: drafts } = await supabase
    .from("director_drafts")
    .select("theme_id, item_ids, created_at")
    .eq("entity_id", entityId)
    .eq("status", "approved")
    .gte("created_at", since)
  const rows = (drafts ?? []) as Array<{ theme_id: string | null; item_ids: string[]; created_at: string }>
  const ids = [...new Set(rows.flatMap((d) => d.item_ids ?? []))]
  const metricsById = new Map<string, { metrics: unknown; published_at: string | null }>()
  for (let i = 0; i < ids.length; i += 200) {
    const { data } = await supabase.from("marketing_entities").select("id, metrics, published_at").in("id", ids.slice(i, i + 200))
    for (const r of data ?? []) metricsById.set(r.id as string, { metrics: r.metrics, published_at: r.published_at as string | null })
  }
  const out: Record<string, ThemeStats> = {}
  for (const d of rows) {
    if (!d.theme_id) continue
    const s = (out[d.theme_id] ??= { used: 0, reach: 0, saves: 0, clicks: 0, avgReach: null })
    s.used += 1
    for (const id of d.item_ids ?? []) {
      const m = metricsById.get(id)
      // Only count numbers from after the draft was used.
      if (!m?.published_at || m.published_at < d.created_at) continue
      const e = engagementScore(m.metrics)
      s.reach += e.reach
      s.saves += e.saved
      s.clicks += e.clicks
    }
  }
  for (const s of Object.values(out)) s.avgReach = s.used > 0 && s.reach > 0 ? Math.round(s.reach / s.used) : null
  return out
}

export function todayKey(now: Date = new Date()): string {
  return nzDateKey(now)
}
