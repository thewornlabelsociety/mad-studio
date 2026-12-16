import { HttpResponse } from "@server/http-response"

import { directorClient } from "@/lib/director/access"
import { todayKey } from "@/lib/director/plan"

export const runtime = "nodejs"

/** Today's drafts for a brand (or ?date=YYYY-MM-DD), not counting replaced ones. */
export async function GET(request: Request) {
  const url = new URL(request.url)
  const entityId = url.searchParams.get("entityId") ?? ""
  const date = url.searchParams.get("date") ?? todayKey()
  if (!/^[0-9a-f-]{36}$/i.test(entityId) || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return HttpResponse.json({ error: "entityId is required." }, { status: 400 })
  }
  const access = await directorClient(entityId)
  if (!access.ok) return HttpResponse.json({ error: access.error }, { status: access.status })

  const { data, error } = await access.supabase
    .from("director_drafts")
    .select("*, theme:content_themes(key, name, goal, autopilot, template_slug)")
    .eq("entity_id", entityId)
    .eq("run_date", date)
    .neq("status", "replaced")
    .order("post_at", { ascending: true })
  if (error) return HttpResponse.json({ error: error.message }, { status: 500 })

  // Piece photos for the cards.
  const ids = [...new Set((data ?? []).flatMap((d) => (d.item_ids as string[] | null) ?? []))]
  // FÜDI pieces also carry the eatery and its Instagram, for tagging it on the post.
  const pieces: Record<string, { title: string; image: string | null; place?: string | null; instagram?: string | null; about?: string | null }> = {}
  if (ids.length > 0) {
    const { data: rows } = await access.supabase.from("marketing_entities").select("id, title, description, images, brand, copy_draft").in("id", ids)
    for (const r of rows ?? []) {
      const meta = ((r.copy_draft as { metadata?: { eatery_socials?: { instagram?: unknown } } } | null)?.metadata) ?? null
      const instagram = typeof meta?.eatery_socials?.instagram === "string" ? meta.eatery_socials.instagram : null
      pieces[r.id as string] = {
        title: r.title as string,
        image: ((r.images as string[] | null) ?? [])[0] ?? null,
        place: (r.brand as string | null) ?? null,
        instagram,
        about: typeof r.description === "string" ? r.description.replace(/\s+/g, " ").trim().slice(0, 240) || null : null,
      }
    }
  }
  return HttpResponse.json({ date, drafts: data ?? [], pieces })
}
