import { HttpResponse } from "@server/http-response"
import { z } from "zod"

import { directorClient, errorMessage } from "@/lib/director/access"
import { POST_FORMATS, suggestPosts } from "@/lib/director/suggest"

export const runtime = "nodejs"
export const maxDuration = 90

const bodySchema = z.object({
  entityId: z.string().uuid(),
  prompt: z.string().trim().min(3).max(600),
  photoCount: z.number().int().min(0).max(20).default(0),
  format: z.enum([...POST_FORMATS, "auto"]).default("auto"),
  pieceIds: z.array(z.string().uuid()).max(10).default([]),
})

/** Make a post: three ideas from what the owner typed. */
export async function POST(request: Request) {
  const parsed = bodySchema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return HttpResponse.json({ error: "Say what the post is about." }, { status: 400 })
  const access = await directorClient(parsed.data.entityId)
  if (!access.ok) return HttpResponse.json({ error: access.error }, { status: access.status })
  try {
    const ideas = await suggestPosts(access.supabase, parsed.data.entityId, parsed.data)
    return HttpResponse.json({ ok: true, ideas })
  } catch (error) {
    return HttpResponse.json({ error: errorMessage(error, "Couldn't come up with ideas.") }, { status: 500 })
  }
}
