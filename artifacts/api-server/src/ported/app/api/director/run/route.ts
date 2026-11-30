import { HttpResponse } from "@server/http-response"
import { z } from "zod"

import { directorClient, errorMessage } from "@/lib/director/access"
import { runDirector } from "@/lib/director/plan"

export const runtime = "nodejs"
export const maxDuration = 120

const bodySchema = z.object({
  entityId: z.string().uuid(),
  count: z.number().int().min(1).max(6).optional(),
})

/** "Draft now": plan today's posts for one brand. */
export async function POST(request: Request) {
  const parsed = bodySchema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return HttpResponse.json({ error: "entityId is required." }, { status: 400 })
  const access = await directorClient(parsed.data.entityId)
  if (!access.ok) return HttpResponse.json({ error: access.error }, { status: access.status })
  try {
    const result = await runDirector(access.supabase, parsed.data.entityId, { count: parsed.data.count })
    return HttpResponse.json({ ok: true, ...result })
  } catch (error) {
    return HttpResponse.json({ error: errorMessage(error, "Couldn't draft today's posts.") }, { status: 500 })
  }
}
