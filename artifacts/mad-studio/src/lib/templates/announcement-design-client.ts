import { readJsonBody } from "@/lib/http/safe-json"

import type { StoryBackground } from "@/lib/brands/story-kit"

/** One card designed from a brief (see /api/ai/announcement-design). */
export type DesignedCard = {
  style: "kit" | "editorial"
  tag: string
  kicker: string
  headline: string
  script: string
  headlineFont: "serif" | "script"
  details: string[]
  detailsLayout: "lines" | "table"
  accent: "none" | "brush" | "oval" | "arrow"
  align: "center" | "left"
  background: string
  /** A background library id, or "none". */
  backdrop: string
  text: string
  accent_color: string
}

export type AnnouncementDesign = {
  cards: DesignedCard[]
  caption: string
  hashtags: string[]
}

/** Ask the API to design announcement cards from a plain-words brief. */
export async function requestAnnouncementDesign(input: {
  entityId: string
  brief: string
  cards: number
  kit: StoryBackground[]
  backdrops?: Array<{ id: string; name: string; mood: string }>
}): Promise<AnnouncementDesign> {
  let response: Response
  try {
    response = await fetch("/api/ai/announcement-design", {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        entityId: input.entityId,
        brief: input.brief,
        cards: input.cards,
        backdrops: input.backdrops ?? [],
        kit: input.kit.map(({ id, name, color, text_color, accent_color }) => ({ id, name, color, text_color, accent_color })),
      }),
    })
  } catch {
    throw new Error("Couldn't reach Mad Studio's server. Check it's running and try again.")
  }

  const parsed = await readJsonBody<Partial<AnnouncementDesign> & { error?: string }>(response)
  if (!parsed.ok) {
    if (response.status === 404) {
      throw new Error("The AI designer isn't on this server yet. Publish the latest version and try again.")
    }
    throw new Error(parsed.error)
  }
  const data = parsed.data
  if (!Array.isArray(data.cards) || data.cards.length === 0) {
    throw new Error("No cards came back. Try describing it another way.")
  }
  return { cards: data.cards, caption: data.caption ?? "", hashtags: data.hashtags ?? [] }
}
