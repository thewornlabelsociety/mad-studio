/**
 * "Make a post": the owner types what they want (e.g. "festival post from my
 * festival rack photos") and gets three ideas to pick from, each with a title
 * card, words for their own photos, matching shop pieces, a caption and tags.
 * Uses the same brand briefing and model as the morning drafts.
 */
import type { SupabaseClient } from "@supabase/supabase-js"
import { z } from "zod"

import { generateObjectWithFallback } from "@/lib/ai/orchestrator"

import { buildBrief, briefToText } from "./brief.ts"
import { meter, systemPrompt } from "./plan.ts"

export const POST_FORMATS = ["single", "carousel", "story", "reel"] as const
export type PostFormat = (typeof POST_FORMATS)[number]

/** Ten slides at most in a carousel, the title card included. */
const MAX_SLIDES = 10

const ideaSchema = z.object({
  title: z.string().min(1).max(60),
  why: z.string().max(160),
  format: z.enum(POST_FORMATS),
  headline: z.string().min(1).max(40),
  line: z.string().max(70),
  photo_words: z.array(z.object({ headline: z.string().max(30), line: z.string().max(60) })).max(MAX_SLIDES),
  pieces: z.array(z.object({ item_id: z.string(), label: z.string().max(24) })).max(MAX_SLIDES),
  caption: z.string().min(1).max(600),
  hashtags: z.array(z.string().max(40)).max(10),
})

const ideasSchema = z.object({ ideas: z.array(ideaSchema).min(1).max(3) })

export type PostIdea = z.infer<typeof ideaSchema>

export type SuggestInput = {
  prompt: string
  /** How many of their own photos the post starts with. */
  photoCount: number
  /** Their pick, or "auto" to let the ideas choose. */
  format: PostFormat | "auto"
  /** Pieces they already picked; the ideas build around these. */
  pieceIds: string[]
}

export async function suggestPosts(
  supabase: SupabaseClient,
  entityId: string,
  input: SuggestInput,
  now: Date = new Date()
): Promise<PostIdea[]> {
  const brief = await buildBrief(supabase, entityId, now)
  const photos = Math.max(0, Math.min(MAX_SLIDES - 1, Math.floor(input.photoCount)))
  const piecesRoom = Math.max(0, MAX_SLIDES - 1 - photos)
  const picked = input.pieceIds.filter((id) => brief.pieces.some((p) => p.id === id))

  const formatRule =
    input.format === "auto"
      ? "Choose the best format for each idea: single (one card), carousel (title card then slides), story (9:16 frames) or reel (the cards as a short video). Make the three ideas different formats where it suits."
      : `Every idea is a ${input.format}.`

  const started = Date.now()
  const { object, model, usage } = await generateObjectWithFallback({
    schema: ideasSchema,
    schemaName: "PostIdeas",
    schemaDescription: "Three different ideas for the post the owner asked for",
    system: systemPrompt(brief),
    prompt: [
      briefToText(brief),
      "",
      "# What the owner wants to post, in their words",
      input.prompt.slice(0, 600),
      "",
      "# How the post is built",
      "A title card first (headline of 2 to 5 words, a short line under it).",
      photos > 0
        ? `Then the owner's own ${photos} photo${photos === 1 ? "" : "s"}, in order. Give photo_words one entry per photo: a 1 to 3 word headline and an optional short line (both may be empty if the photo speaks for itself).`
        : "No photos of their own: photo_words is empty.",
      piecesRoom > 0
        ? `Then up to ${Math.min(8, piecesRoom)} shop pieces that fit the ask, chosen from the pieces in the briefing by their [id]. Each gets a 1 to 3 word label. The cards already show brand, size and price, so never put those in the words.`
        : "No room for shop pieces: pieces is empty.",
      picked.length > 0 ? `The owner already picked these pieces; include them in every idea: ${picked.join(", ")}.` : "",
      formatRule,
      "Write three clearly different ideas (different angle, words and pieces). Title is a short name for the idea; why is one line on why it works.",
    ]
      .filter(Boolean)
      .join("\n"),
    temperature: 0.8,
    maxOutputTokens: 5000,
  })
  await meter(entityId, "Make a post ideas", model, usage, started, { photos, format: input.format })

  const known = new Set(brief.pieces.map((p) => p.id))
  const forced = input.format === "auto" ? null : input.format
  return object.ideas.map((idea) => {
    const seen = new Set<string>()
    const pieces = idea.pieces
      .filter((p) => known.has(p.item_id) && !seen.has(p.item_id) && (seen.add(p.item_id), true))
      .slice(0, piecesRoom)
    const photoWords = Array.from({ length: photos }, (_, n) => idea.photo_words[n] ?? { headline: "", line: "" })
    return {
      ...idea,
      format: forced ?? idea.format,
      photo_words: photoWords,
      pieces,
      hashtags: idea.hashtags.map((tag) => tag.replace(/^#/, "").toLowerCase()).filter(Boolean).slice(0, 8),
    }
  })
}
