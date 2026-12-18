import type { SupabaseClient } from "@supabase/supabase-js"

import { getFudiSupabaseClient } from "@/lib/supabase/fudi-client"
import { fetchInstagramCollaborators, fetchInstagramPermalink } from "@/lib/social/meta-publisher"

/**
 * Instagram collab invites.
 *
 * A venue on the brand's collab list (collab_venues, collab_ok) that is
 * @-tagged in a feed post's caption gets invited as a collaborator when the
 * post goes out. The venue taps accept in Instagram and the post shows on its
 * grid too. Nothing is ever posted from the venue's own account.
 */

export const MAX_COLLABORATORS = 3

/** "@Roost.Bank", "instagram.com/roost.bank/" → "roost.bank"; null if not a handle. */
export function cleanInstagramHandle(raw: unknown): string | null {
  if (typeof raw !== "string") return null
  const handle = raw
    .trim()
    .replace(/^https?:\/\/(www\.)?instagram\.com\//i, "")
    .replace(/^@+/, "")
    .replace(/[/?#].*$/, "")
    .toLowerCase()
  return /^[a-z0-9._]{1,30}$/.test(handle) ? handle : null
}

/** Every @handle in a caption, in order, without repeats. */
export function captionHandles(caption: string | null | undefined): string[] {
  const out: string[] = []
  for (const match of (caption ?? "").matchAll(/(^|[^A-Za-z0-9._@])@([A-Za-z0-9._]{1,30})/g)) {
    const handle = cleanInstagramHandle(match[2]!.replace(/\.+$/, ""))
    if (handle && !out.includes(handle)) out.push(handle)
  }
  return out
}

function isMissingTable(error: { message?: string; code?: string } | null | undefined): boolean {
  if (!error) return false
  const message = String(error.message ?? "").toLowerCase()
  return (
    error.code === "42P01" ||
    error.code === "PGRST205" ||
    (message.includes("collab_") && (message.includes("does not exist") || message.includes("schema cache")))
  )
}

/**
 * The venues to invite on this post: tagged in the caption and on the collab
 * list with a yes. Never the brand's own account. Empty if the tables aren't
 * there yet, so posting carries on as before.
 */
export async function resolveCollaborators(input: {
  supabase: SupabaseClient
  entityId: string
  caption: string | null | undefined
  ownHandle?: string | null
}): Promise<string[]> {
  const own = cleanInstagramHandle(input.ownHandle ?? "")
  const tagged = captionHandles(input.caption).filter((h) => h !== own)
  if (tagged.length === 0) return []
  const { data, error } = await input.supabase
    .from("collab_venues")
    .select("instagram_handle")
    .eq("entity_id", input.entityId)
    .eq("collab_ok", true)
    .in("instagram_handle", tagged)
  if (error) {
    if (!isMissingTable(error)) console.warn("[collab] venue lookup failed:", error.message)
    return []
  }
  const ok = new Set((data ?? []).map((row) => String(row.instagram_handle)))
  return tagged.filter((h) => ok.has(h)).slice(0, MAX_COLLABORATORS)
}

/** Meta turned the collaborators down (bad or private username): post without them. */
export function isCollaboratorRejection(message: string): boolean {
  return /collaborat/i.test(message)
}

export async function recordCollabInvites(input: {
  supabase: SupabaseClient
  entityId: string
  marketingEntityId: string | null
  mediaId: string
  handles: string[]
}): Promise<void> {
  if (input.handles.length === 0) return
  const now = new Date().toISOString()
  const { error } = await input.supabase.from("collab_invites").upsert(
    input.handles.map((handle) => ({
      entity_id: input.entityId,
      marketing_entity_id: input.marketingEntityId,
      media_id: input.mediaId,
      instagram_handle: handle,
      status: "pending",
      invited_at: now,
    })),
    { onConflict: "media_id,instagram_handle", ignoreDuplicates: true }
  )
  if (error && !isMissingTable(error)) console.warn("[collab] invite log failed:", error.message)
}

export type CollabInviteRow = {
  id: string
  media_id: string
  permalink: string | null
  instagram_handle: string
  status: "pending" | "accepted" | "declined" | "unknown"
  invited_at: string
  checked_at: string | null
  nudged_at: string | null
}

/**
 * Ask Instagram whether recent pending invites have been accepted. Checks at
 * most `limit` posts, each no more than once every 10 minutes.
 */
export async function refreshPendingInvites(input: {
  supabase: SupabaseClient
  entityId: string
  accessToken: string
  limit?: number
}): Promise<void> {
  const tenMinutesAgo = new Date(Date.now() - 10 * 60 * 1000).toISOString()
  const { data, error } = await input.supabase
    .from("collab_invites")
    .select("media_id, checked_at, permalink")
    .eq("entity_id", input.entityId)
    .eq("status", "pending")
    .order("invited_at", { ascending: false })
    .limit(50)
  if (error) return
  const mediaIds = [
    ...new Set(
      (data ?? [])
        .filter((row) => !row.checked_at || String(row.checked_at) < tenMinutesAgo)
        .map((row) => String(row.media_id))
    ),
  ].slice(0, input.limit ?? 8)

  const needsLink = new Set((data ?? []).filter((row) => !row.permalink).map((row) => String(row.media_id)))
  for (const mediaId of mediaIds) {
    const now = new Date().toISOString()
    if (needsLink.has(mediaId)) {
      const permalink = await fetchInstagramPermalink({ mediaId, accessToken: input.accessToken })
      if (permalink) await input.supabase.from("collab_invites").update({ permalink }).eq("media_id", mediaId)
    }
    try {
      const collaborators = await fetchInstagramCollaborators({ mediaId, accessToken: input.accessToken })
      for (const c of collaborators) {
        await input.supabase
          .from("collab_invites")
          .update({ status: c.status, checked_at: now })
          .eq("media_id", mediaId)
          .eq("instagram_handle", c.username)
      }
      await input.supabase
        .from("collab_invites")
        .update({ checked_at: now })
        .eq("media_id", mediaId)
        .is("checked_at", null)
    } catch (err) {
      console.warn("[collab] status check failed:", err instanceof Error ? err.message : err)
      await input.supabase.from("collab_invites").update({ checked_at: now }).eq("media_id", mediaId)
    }
  }
}

/**
 * Bring in FÜDI eateries that said yes during onboarding (read-only on FÜDI).
 * Eateries that have since said no are switched off here. Hand-added venues
 * are never touched. Quietly does nothing until FÜDI has the table.
 */
export async function syncFudiCollabVenues(input: {
  supabase: SupabaseClient
  entityId: string
}): Promise<{ ok: boolean; added: number; message?: string }> {
  let fudi: SupabaseClient
  try {
    fudi = getFudiSupabaseClient() as unknown as SupabaseClient
  } catch (err) {
    return { ok: false, added: 0, message: err instanceof Error ? err.message : "FÜDI isn't connected." }
  }

  const { data: yes, error } = await fudi
    .from("eatery_social_collab")
    .select("eatery_id, instagram_handle")
    .eq("collab_consent", true)
    .limit(500)
  if (error) {
    return {
      ok: false,
      added: 0,
      message: isMissingTableFudi(error) ? "FÜDI's eatery Instagram settings aren't switched on yet." : error.message,
    }
  }

  const rows = (yes ?? [])
    .map((row) => ({ eateryId: String(row.eatery_id), handle: cleanInstagramHandle(row.instagram_handle) }))
    .filter((row): row is { eateryId: string; handle: string } => Boolean(row.handle))

  // Names and contact details, where FÜDI lets us read them.
  const details = new Map<string, { name: string | null; phone: string | null; email: string | null }>()
  if (rows.length > 0) {
    const { data: eateries } = await fudi
      .from("eateries")
      .select("id, eatery_name, name, phone, contact_email")
      .in("id", rows.map((r) => r.eateryId))
    for (const e of eateries ?? []) {
      details.set(String(e.id), {
        name: (e.eatery_name as string | null) || (e.name as string | null) || null,
        phone: (e.phone as string | null) || null,
        email: (e.contact_email as string | null) || null,
      })
    }
  }

  const { data: existing } = await input.supabase
    .from("collab_venues")
    .select("instagram_handle, source, collab_ok")
    .eq("entity_id", input.entityId)
  const known = new Map((existing ?? []).map((row) => [String(row.instagram_handle), row]))

  const now = new Date().toISOString()
  let added = 0
  for (const row of rows) {
    const d = details.get(row.eateryId)
    const before = known.get(row.handle)
    if (!before) added += 1
    // A venue you added by hand keeps its own settings.
    if (before && before.source === "manual") continue
    await input.supabase.from("collab_venues").upsert(
      {
        entity_id: input.entityId,
        instagram_handle: row.handle,
        venue_name: d?.name ?? null,
        contact_phone: d?.phone ?? null,
        contact_email: d?.email ?? null,
        collab_ok: true,
        source: "fudi",
        fudi_eatery_id: row.eateryId,
        updated_at: now,
      },
      { onConflict: "entity_id,instagram_handle" }
    )
  }

  const stillYes = new Set(rows.map((r) => r.handle))
  for (const [handle, before] of known) {
    if (before.source === "fudi" && before.collab_ok && !stillYes.has(handle)) {
      await input.supabase
        .from("collab_venues")
        .update({ collab_ok: false, updated_at: now })
        .eq("entity_id", input.entityId)
        .eq("instagram_handle", handle)
    }
  }
  return { ok: true, added }
}

function isMissingTableFudi(error: { message?: string; code?: string }): boolean {
  const message = String(error.message ?? "").toLowerCase()
  return error.code === "42P01" || error.code === "PGRST205" || message.includes("eatery_social_collab")
}

/** The text a venue gets so it knows to go and accept the invite. */
export function collabNudgeText(input: { brandName: string; permalink?: string | null }): string {
  const link = input.permalink ? ` ${input.permalink}` : ""
  return `Hi! ${input.brandName} just posted about you on Instagram and invited you to collab. Instagram doesn't always send a notification, so open the post and tap Accept at the top to have it show on your grid too.${link}`
}
