import { HttpResponse } from "@server/http-response"
import { z } from "zod"

import { directorClient, errorMessage } from "@/lib/director/access"
import { renderReel } from "@/lib/reels/ffmpeg-reel"
import { createAdminClient } from "@/lib/supabase/admin"
import { getSupabaseUrl } from "@/lib/supabase/env"

export const runtime = "nodejs"
export const maxDuration = 300

const MAX_CARDS = 12
const MAX_CARD_BYTES = 12 * 1024 * 1024
const MAX_MUSIC_BYTES = 20 * 1024 * 1024

const bodySchema = z.object({
  entityId: z.string().uuid(),
  /** Story cards already uploaded by the templates (public storage URLs). */
  cardUrls: z.array(z.string().url()).min(1).max(MAX_CARDS),
  /** A track the brand uploaded and is cleared to use. */
  musicUrl: z.string().url().nullable().optional(),
  secondsPerCard: z.number().min(1.2).max(6).optional(),
  motion: z.enum(["push", "still"]).optional(),
  transition: z.enum(["fade", "slide"]).optional(),
})

/** Only files from this project's own public storage: never fetch arbitrary URLs. */
function isOwnStorage(url: string): boolean {
  try {
    const own = new URL(getSupabaseUrl())
    const u = new URL(url)
    return u.protocol === "https:" && u.host === own.host && u.pathname.startsWith("/storage/v1/object/public/entity-assets/")
  } catch {
    return false
  }
}

async function fetchBytes(url: string, limit: number): Promise<Buffer> {
  const response = await fetch(url)
  if (!response.ok) throw new Error(`Couldn't load a card (${response.status}).`)
  const buffer = Buffer.from(await response.arrayBuffer())
  if (buffer.length > limit) throw new Error("A file is too large for a reel.")
  return buffer
}

/** Make a vertical reel from finished Story cards, with an optional music bed. */
export async function POST(request: Request) {
  const parsed = bodySchema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return HttpResponse.json({ error: "Send the cards to put in the reel." }, { status: 400 })
  const { entityId, cardUrls, musicUrl, secondsPerCard, motion, transition } = parsed.data
  if (![...cardUrls, ...(musicUrl ? [musicUrl] : [])].every(isOwnStorage)) {
    return HttpResponse.json({ error: "Cards and music must come from Mad Studio's own storage." }, { status: 400 })
  }
  const access = await directorClient(entityId)
  if (!access.ok) return HttpResponse.json({ error: access.error }, { status: access.status })

  try {
    const cards = await Promise.all(cardUrls.map((url) => fetchBytes(url, MAX_CARD_BYTES)))
    const music = musicUrl ? await fetchBytes(musicUrl, MAX_MUSIC_BYTES) : null
    const mp4 = await renderReel({ cards, music, options: { secondsPerCard, motion, transition } })

    const admin = createAdminClient()
    const path = `media/${entityId}/reel_${Date.now()}.mp4`
    const { error } = await admin.storage.from("entity-assets").upload(path, mp4, { contentType: "video/mp4", upsert: false })
    if (error) throw new Error(error.message)
    const { data: { publicUrl } } = admin.storage.from("entity-assets").getPublicUrl(path)
    return HttpResponse.json({ ok: true, url: publicUrl, seconds: Number((cards.length * (secondsPerCard ?? 2.6) - (cards.length - 1) * 0.45).toFixed(1)) })
  } catch (error) {
    const message = errorMessage(error, "Couldn't make the reel.")
    console.error("[reels/render]", error)
    return HttpResponse.json({ error: message }, { status: 500 })
  }
}
