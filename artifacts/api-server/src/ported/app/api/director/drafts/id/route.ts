import { HttpResponse } from "@server/http-response"
import { z } from "zod"

import { draftClient, errorMessage } from "@/lib/director/access"
import { setDraftStatus } from "@/lib/director/plan"

export const runtime = "nodejs"

const bodySchema = z.object({ status: z.enum(["approved", "skipped", "ready"]) })
type RouteContext = { params: Promise<{ id: string }> }

/** Approve, skip, or bring back a draft. */
export async function PATCH(request: Request, context: RouteContext) {
  const { id } = await context.params
  const parsed = bodySchema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return HttpResponse.json({ error: "status is required." }, { status: 400 })
  const access = await draftClient(id)
  if (!access.ok) return HttpResponse.json({ error: access.error }, { status: access.status })
  try {
    const draft = await setDraftStatus(access.supabase, id, parsed.data.status)
    return HttpResponse.json({ ok: true, draft })
  } catch (error) {
    return HttpResponse.json({ error: errorMessage(error, "Couldn't update the draft.") }, { status: 500 })
  }
}
