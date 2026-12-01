import { HttpResponse } from "@server/http-response"
import { z } from "zod"

import { draftClient, errorMessage } from "@/lib/director/access"
import { reviseDraft } from "@/lib/director/plan"

export const runtime = "nodejs"
export const maxDuration = 90

const bodySchema = z.object({
  instruction: z.string().max(300).optional(),
  fresh: z.boolean().optional(),
}).refine((b) => b.fresh || (b.instruction ?? "").trim().length > 0, { message: "Say what to change." })
type RouteContext = { params: Promise<{ id: string }> }

/** Tweak a draft ("shorter", "more playful") or ask for a new idea. */
export async function POST(request: Request, context: RouteContext) {
  const { id } = await context.params
  const parsed = bodySchema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return HttpResponse.json({ error: "Say what to change." }, { status: 400 })
  const access = await draftClient(id)
  if (!access.ok) return HttpResponse.json({ error: access.error }, { status: access.status })
  try {
    const draft = await reviseDraft(access.supabase, id, parsed.data.instruction ?? "", { fresh: parsed.data.fresh })
    return HttpResponse.json({ ok: true, draft })
  } catch (error) {
    return HttpResponse.json({ error: errorMessage(error, "Couldn't rewrite the draft.") }, { status: 500 })
  }
}
