import { HttpResponse } from "@server/http-response"
import { z } from "zod"

import { recordOrchestratedCall } from "@/lib/ai/metering"
import { generateObjectWithFallback } from "@/lib/ai/orchestrator"
import { parseStudioEntity } from "@/lib/campaigns/entity-dna"
import { createClient } from "@/lib/supabase/server"

export const runtime = "nodejs"
export const maxDuration = 45

const HEX = /^#[0-9a-f]{6}$/i

const groundSchema = z.object({
  id: z.string().max(40),
  name: z.string().max(40),
  color: z.string().regex(HEX),
  text_color: z.string().regex(HEX),
  accent_color: z.string().regex(HEX),
})

const bodySchema = z.object({
  entityId: z.string().uuid(),
  /** What the person wants: the look, the vibe and what the post is about. */
  brief: z.string().trim().min(3).max(1200),
  /** How many cards (1 = a single post, 2+ = a carousel). */
  cards: z.number().int().min(1).max(6),
  /** Ready-made photo backgrounds the card can sit on (id and a short description). */
  backdrops: z.array(z.object({ id: z.string().max(60), name: z.string().max(60), mood: z.string().max(40) })).max(40).default([]),
  /** The brand's current Story backgrounds (this season's), for colour ideas. */
  kit: z.array(groundSchema).max(8).default([]),
})

const cardSchema = z.object({
  style: z.enum(["kit", "editorial"]),
  tag: z.string().max(14),
  kicker: z.string().max(40),
  headline: z.string().min(1).max(60),
  script: z.string().max(40),
  headlineFont: z.enum(["serif", "script"]),
  details: z.array(z.string().max(34)).max(4),
  detailsLayout: z.enum(["lines", "table"]),
  accent: z.enum(["none", "brush", "oval", "arrow"]),
  align: z.enum(["center", "left"]),
  background: z.string().regex(HEX),
  /** A ready-made photo background id from the list, or "none" for plain colour. */
  backdrop: z.string().max(60),
  text: z.string().regex(HEX),
  accent_color: z.string().regex(HEX),
})

const resultSchema = z.object({
  cards: z.array(cardSchema).min(1).max(6),
  caption: z.string().max(1200),
  hashtags: z.array(z.string().max(30)).max(8),
})

export type AnnouncementDesign = z.infer<typeof resultSchema>

function channels(hex: string): number[] {
  const value = Number.parseInt(hex.slice(1), 16)
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255]
}

function luminance(hex: string): number {
  const [r, g, b] = channels(hex).map((c) => {
    const s = c / 255
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}

const LIGHT = "#F1EADB"
const DARK = "#252525"

/** Keep the words readable whatever colours came back. */
function readable(card: z.infer<typeof cardSchema>): z.infer<typeof cardSchema> {
  const best = contrast(card.background, LIGHT) >= contrast(card.background, DARK) ? LIGHT : DARK
  const text = contrast(card.background, card.text) >= 4.5 ? card.text : best
  const accent = contrast(card.background, card.accent_color) >= 3 ? card.accent_color : text
  return { ...card, text: text.toUpperCase(), accent_color: accent.toUpperCase(), background: card.background.toUpperCase() }
}

/** Words the brand never uses in its ads. */
const BANNED = /\brails?\b/gi

function clean(text: string): string {
  return text
    .replace(BANNED, "racks")
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, "")
    .replace(/\s{2,}/g, " ")
    .trim()
}

/**
 * Design announcement cards from a plain-words brief: the words, the style
 * (Kit capitals or Editorial serif and script) and the colours. The editor
 * fills its cards from the answer and everything stays editable.
 */
export async function POST(request: Request) {
  try {
    const supabase = await createClient()
    const {
      data: { user },
    } = await supabase.auth.getUser()
    if (!user) {
      return HttpResponse.json({ error: "Unauthorized" }, { status: 401 })
    }

    const parsed = bodySchema.safeParse(await request.json())
    if (!parsed.success) {
      return HttpResponse.json({ error: "Describe the post in a few words first." }, { status: 400 })
    }
    const { entityId, brief, cards: count, kit, backdrops } = parsed.data
    const backdropIds = new Set(backdrops.map((row) => row.id))

    const { data: canEdit, error: accessError } = await supabase.rpc("has_entity_access", {
      ent_id: entityId,
      allowed_roles: ["entity_manager", "creator"],
    })
    if (accessError || !canEdit) {
      return HttpResponse.json({ error: "Forbidden" }, { status: 403 })
    }

    const { data: entityRow, error: entityError } = await supabase
      .from("entities")
      .select("*")
      .eq("id", entityId)
      .single()
    if (entityError || !entityRow) {
      return HttpResponse.json({ error: "Brand not found." }, { status: 404 })
    }
    const entity = parseStudioEntity(entityRow)

    const kitLines = kit.length
      ? kit.map((bg) => `- ${bg.name}: background ${bg.color}, text ${bg.text_color}, accent ${bg.accent_color}`).join("\n")
      : "- (none saved)"

    const started = Date.now()
    const { object, model, usage } = await generateObjectWithFallback({
      schema: resultSchema,
      schemaName: "AnnouncementDesign",
      schemaDescription: "Words, style and colours for Instagram announcement cards",
      temperature: 0.8,
      maxOutputTokens: 2000,
      system: [
        `You design Instagram and Story announcement cards for "${entity.name}".`,
        `Brand voice: ${entity.brand_identity.tone || "laid back, easygoing New Zealand fashion"}. Keep any New Zealand feel subtle.`,
        "Each card is type only (no pictures are generated). You choose:",
        "- style: \"kit\" = clean, letter-spaced sans capitals (modern, bold, sporty, minimal).",
        "  \"editorial\" = a tall serif headline with an optional handwritten script line (elegant, romantic, magazine).",
        "- headlineFont (editorial only matters): \"serif\" or \"script\". Use script only for very short, warm headlines.",
        "- accent (editorial): none, brush (a painted underline), oval (a hand-drawn ring), or arrow.",
        "- align: center or left.",
        "- background, text and accent_color as #RRGGBB hex. Text must be clearly readable on the background.",
        "  Follow the colours the brief asks for. If it doesn't name colours, start from the brand's current backgrounds:",
        kitLines,
        backdrops.length
          ? `- backdrop: optionally put a ready-made photo background behind the words, by id, when it suits the brief (or "none" for plain colour). Use at most one per card and vary them across a carousel. Choices:\n${backdrops.map((row) => `  ${row.id}: ${row.name} (${row.mood})`).join("\n")}`
          : "- backdrop: always \"none\".",
        "Copy rules:",
        "- headline: 1 to 5 words, may use \\n for line breaks (max 3 lines).",
        "- kicker: a short line above the headline, or empty. tag: one short word for the corner (e.g. News, Sale, Event), or empty.",
        "- script: a short signature line (editorial), or empty for kit.",
        "- details: 0 to 4 short lines (under 34 characters each) with the facts: dates, times, prices, where.",
        "- detailsLayout: \"table\" for opening hours, holiday hours, dates or price lists, writing each line as \"label | value\" (e.g. \"25–28 Dec | Closed\", \"Sat | 9am–2pm\"). Otherwise \"lines\".",
        "- Never use emojis. Never use the word \"rail\" or \"rails\" (say racks).",
        "- Only state facts that the brief gives (dates, prices, hours). Don't invent offers, prices or dates.",
        count > 1
          ? `Make exactly ${count} cards that read as one swipeable carousel: card 1 is the cover with the hook, the middle cards carry the detail, and the last card is the call to action. Keep the colours a consistent family across the set.`
          : "Make exactly 1 card.",
        "caption: an Instagram caption in the brand voice, 1 to 4 short lines, no emojis, no hashtags in it. hashtags: up to 8, lowercase, without #.",
      ].join("\n"),
      prompt: `The brief:\n${brief}`,
    })

    try {
      await recordOrchestratedCall({
        entityId,
        agentType: "creative_director",
        agentLabel: "Announcement from a brief",
        model,
        usage,
        durationMs: Date.now() - started,
        summary: `Announcement design · ${count} card${count === 1 ? "" : "s"}`,
        metadata: { cards: count },
      })
    } catch (meterError) {
      console.warn("[ai/announcement-design] metering skipped", meterError)
    }

    const design: AnnouncementDesign = {
      cards: object.cards.slice(0, count).map((card) =>
        readable({
          ...card,
          tag: clean(card.tag),
          kicker: clean(card.kicker),
          headline: clean(card.headline) || "Your headline",
          script: clean(card.script),
          details: card.details.map(clean).filter(Boolean).slice(0, 4),
          backdrop: backdropIds.has(card.backdrop) ? card.backdrop : "none",
        })
      ),
      caption: clean(object.caption),
      hashtags: object.hashtags.map((tag) => tag.replace(/^#/, "").replace(/\s+/g, "").toLowerCase()).filter(Boolean),
    }
    return HttpResponse.json(design)
  } catch (error) {
    console.error("[ai/announcement-design]", error)
    return HttpResponse.json({ error: "Couldn't design the post just now. Try again." }, { status: 500 })
  }
}
