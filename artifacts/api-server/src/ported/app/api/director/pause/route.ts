import { HttpResponse } from "@server/http-response"

import { directorClient, errorMessage } from "@/lib/director/access"

export const runtime = "nodejs"

const ID = /^[0-9a-f-]{36}$/i

/** Is posting paused for this brand? */
export async function GET(request: Request) {
  const entityId = new URL(request.url).searchParams.get("entityId") ?? ""
  if (!ID.test(entityId)) return HttpResponse.json({ error: "entityId is required." }, { status: 400 })
  const access = await directorClient(entityId)
  if (!access.ok) return HttpResponse.json({ error: access.error }, { status: access.status })
  const { data, error } = await access.supabase.from("posting_pauses").select("paused_at").eq("entity_id", entityId).maybeSingle()
  if (error) return HttpResponse.json({ paused: false, available: false })
  return HttpResponse.json({ paused: Boolean(data), pausedAt: (data as { paused_at?: string } | null)?.paused_at ?? null, available: true })
}

/** Pause or resume posting: { entityId, paused }. */
export async function POST(request: Request) {
  const body = (await request.json().catch(() => ({}))) as { entityId?: string; paused?: boolean }
  const entityId = body.entityId ?? ""
  if (!ID.test(entityId) || typeof body.paused !== "boolean") {
    return HttpResponse.json({ error: "entityId and paused are required." }, { status: 400 })
  }
  const access = await directorClient(entityId)
  if (!access.ok) return HttpResponse.json({ error: access.error }, { status: access.status })
  try {
    if (body.paused) {
      const { data: { user } } = await access.supabase.auth.getUser()
      const { error } = await access.supabase
        .from("posting_pauses")
        .upsert({ entity_id: entityId, paused_by: user?.id ?? null }, { onConflict: "entity_id", ignoreDuplicates: true })
      if (error) throw new Error(error.message)
    } else {
      const { error } = await access.supabase.from("posting_pauses").delete().eq("entity_id", entityId)
      if (error) throw new Error(error.message)
    }
    return HttpResponse.json({ paused: body.paused })
  } catch (error) {
    return HttpResponse.json({ error: errorMessage(error, "Couldn't change it.") }, { status: 500 })
  }
}
