import { HttpResponse } from "@server/http-response"

import { directorClient, errorMessage } from "@/lib/director/access"
import { buildBrief, briefToText } from "@/lib/director/brief"

export const runtime = "nodejs"

/** What the creative director reads each morning, for the Brand Brain overview. */
export async function GET(request: Request) {
  const entityId = new URL(request.url).searchParams.get("entityId") ?? ""
  if (!/^[0-9a-f-]{36}$/i.test(entityId)) return HttpResponse.json({ error: "entityId is required." }, { status: 400 })
  const access = await directorClient(entityId)
  if (!access.ok) return HttpResponse.json({ error: access.error }, { status: access.status })
  try {
    const brief = await buildBrief(access.supabase, entityId)
    const sellerPieces = brief.pieces.filter((p) => p.seller).length
    return HttpResponse.json({
      name: brief.name,
      today: brief.today,
      season: brief.season,
      voice: { tone: brief.tone, tagline: brief.tagline, mission: brief.mission, look: brief.visualVibe, vibes: brief.vibes, avoid: brief.forbiddenWords },
      audiences: brief.audiences,
      facts: brief.facts,
      dotsThisWeek: brief.dotsThisWeek,
      keyDates: brief.keyDates,
      wants: brief.wants,
      localContext: brief.localContext,
      stock: { pieces: brief.pieces.length, sellerPieces, shopPieces: brief.pieces.length - sellerPieces },
      recentPosts: brief.recentPosts.length,
      lessons: brief.lessons,
      best: brief.performance.best,
      text: briefToText(brief),
      // FÜDI: what's on now, for the photo maker's photo picker.
      photos: brief.kind === "fudi"
        ? brief.pieces.map((p) => ({ id: p.id, title: p.title, image: p.image, place: p.fudi?.place ?? null, instagram: p.fudi?.instagram ?? null, about: p.fudi?.about ?? null, type: p.fudi?.type ?? null }))
        : [],
    })
  } catch (error) {
    return HttpResponse.json({ error: errorMessage(error, "Couldn't read the briefing.") }, { status: 500 })
  }
}
