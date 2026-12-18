import type { SupabaseClient } from "@supabase/supabase-js"
import { HttpResponse } from "@server/http-response"
import { z } from "zod"

import { directorClient } from "@/lib/director/access"
import {
  cleanInstagramHandle,
  collabNudgeText,
  refreshPendingInvites,
  syncFudiCollabVenues,
  type CollabInviteRow,
} from "@/lib/social/collab"
import { resolveSocialConnection } from "@/lib/social/outbound-dispatch"
import { createAdminClient } from "@/lib/supabase/admin"

export const runtime = "nodejs"

const UUID = /^[0-9a-f-]{36}$/i

function missingTable(error: { message?: string; code?: string } | null): boolean {
  if (!error) return false
  const message = String(error.message ?? "").toLowerCase()
  return error.code === "42P01" || error.code === "PGRST205" || message.includes("schema cache")
}

/** The brand's collab venues and recent invites (checking pending ones with Instagram first). */
export async function GET(request: Request) {
  const url = new URL(request.url)
  const entityId = url.searchParams.get("entityId") ?? ""
  if (!UUID.test(entityId)) return HttpResponse.json({ error: "entityId is required." }, { status: 400 })
  const access = await directorClient(entityId)
  if (!access.ok) return HttpResponse.json({ error: access.error }, { status: access.status })
  const supabase = access.supabase

  const { data: venues, error } = await supabase
    .from("collab_venues")
    .select("id, instagram_handle, venue_name, collab_ok, source, contact_phone, contact_email, updated_at")
    .eq("entity_id", entityId)
    .order("venue_name", { ascending: true, nullsFirst: false })
  if (missingTable(error)) return HttpResponse.json({ ready: false, venues: [], invites: [] })
  if (error) return HttpResponse.json({ error: error.message }, { status: 500 })

  if (url.searchParams.get("light") === "1") {
    return HttpResponse.json({ ready: true, venues: venues ?? [], invites: [] })
  }

  // Instagram doesn't tell us when a venue accepts, so ask about the pending ones.
  try {
    const admin = createAdminClient()
    const connection = await resolveSocialConnection({ supabase: admin, entityId, platform: "instagram" })
    if (connection) {
      await refreshPendingInvites({ supabase, entityId, accessToken: connection.access_token })
    }
  } catch (err) {
    console.warn("[social/collabs] status refresh skipped:", err instanceof Error ? err.message : err)
  }

  const { data: invites } = await supabase
    .from("collab_invites")
    .select("id, media_id, permalink, instagram_handle, status, invited_at, checked_at, nudged_at")
    .eq("entity_id", entityId)
    .order("invited_at", { ascending: false })
    .limit(40)

  const { data: entity } = await supabase.from("entities").select("name").eq("id", entityId).maybeSingle()
  const brandName = (entity?.name as string | undefined) ?? "We"
  return HttpResponse.json({
    ready: true,
    venues: venues ?? [],
    invites: ((invites ?? []) as CollabInviteRow[]).map((invite) => ({
      ...invite,
      nudge: collabNudgeText({ brandName, permalink: invite.permalink }),
    })),
  })
}

const postSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("save"),
    entityId: z.string().regex(UUID),
    instagramHandle: z.string().min(1).max(120),
    venueName: z.string().max(120).optional().nullable(),
    contactPhone: z.string().max(40).optional().nullable(),
    contactEmail: z.string().max(200).optional().nullable(),
    collabOk: z.boolean().default(true),
  }),
  z.object({ action: z.literal("remove"), entityId: z.string().regex(UUID), id: z.string().regex(UUID) }),
  z.object({ action: z.literal("sync_fudi"), entityId: z.string().regex(UUID) }),
  z.object({ action: z.literal("nudged"), entityId: z.string().regex(UUID), inviteId: z.string().regex(UUID) }),
])

export async function POST(request: Request) {
  const parsed = postSchema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return HttpResponse.json({ error: "That request didn't look right." }, { status: 400 })
  const input = parsed.data
  const access = await directorClient(input.entityId)
  if (!access.ok) return HttpResponse.json({ error: access.error }, { status: access.status })
  const supabase = access.supabase as SupabaseClient

  if (input.action === "save") {
    const handle = cleanInstagramHandle(input.instagramHandle)
    if (!handle) {
      return HttpResponse.json({ error: "That doesn't look like an Instagram handle, e.g. @roost.bank" }, { status: 400 })
    }
    const { data, error } = await supabase
      .from("collab_venues")
      .upsert(
        {
          entity_id: input.entityId,
          instagram_handle: handle,
          venue_name: input.venueName?.trim() || null,
          contact_phone: input.contactPhone?.trim() || null,
          contact_email: input.contactEmail?.trim() || null,
          collab_ok: input.collabOk,
          source: "manual",
          updated_at: new Date().toISOString(),
        },
        { onConflict: "entity_id,instagram_handle" }
      )
      .select("id, instagram_handle, venue_name, collab_ok, source, contact_phone, contact_email, updated_at")
      .single()
    if (missingTable(error)) return HttpResponse.json({ error: "Collabs aren't switched on yet: the database update needs applying." }, { status: 503 })
    if (error) return HttpResponse.json({ error: error.message }, { status: 500 })
    return HttpResponse.json({ ok: true, venue: data })
  }

  if (input.action === "remove") {
    const { error } = await supabase.from("collab_venues").delete().eq("id", input.id).eq("entity_id", input.entityId)
    if (error) return HttpResponse.json({ error: error.message }, { status: 500 })
    return HttpResponse.json({ ok: true })
  }

  if (input.action === "nudged") {
    const { error } = await supabase
      .from("collab_invites")
      .update({ nudged_at: new Date().toISOString() })
      .eq("id", input.inviteId)
      .eq("entity_id", input.entityId)
    if (error) return HttpResponse.json({ error: error.message }, { status: 500 })
    return HttpResponse.json({ ok: true })
  }

  const synced = await syncFudiCollabVenues({ supabase, entityId: input.entityId })
  if (!synced.ok) return HttpResponse.json({ error: synced.message ?? "Couldn't reach FÜDI." }, { status: 502 })
  return HttpResponse.json({ ok: true, added: synced.added })
}
