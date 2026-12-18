import { HttpResponse } from "@server/http-response"

import { resolveSocialConnection } from "@/lib/social/outbound-dispatch"
import { metaGraphBase } from "@/lib/social/meta-oauth"
import { createAdminClient } from "@/lib/supabase/admin"

export const runtime = "nodejs"

/**
 * Latest Instagram posts for a brand, for its own website (e.g. the Worn
 * Label home page "Follow along" strip). Public posts only, no tokens out.
 * GET /api/public/instagram-feed?entity=<entity id>&limit=9
 */

export type FeedPost = {
  id: string
  image: string
  permalink: string
  caption: string
  type: "IMAGE" | "VIDEO" | "CAROUSEL_ALBUM"
  timestamp: string
}

type GraphMedia = {
  id: string
  media_type?: string
  media_url?: string
  thumbnail_url?: string
  permalink?: string
  caption?: string
  timestamp?: string
}

const CACHE_MS = 30 * 60 * 1000
const cache = new Map<string, { at: number; body: { username: string | null; posts: FeedPost[] } }>()
const UUID = /^[0-9a-f-]{36}$/i

/** First line of the caption, trimmed for alt text. */
function shortCaption(caption: string | undefined): string {
  const first = (caption ?? "").split(/\n/)[0].trim()
  return first.length > 140 ? `${first.slice(0, 137)}...` : first
}

export function toFeedPosts(rows: GraphMedia[], limit: number): FeedPost[] {
  const posts: FeedPost[] = []
  for (const row of rows) {
    const type = row.media_type === "VIDEO" || row.media_type === "CAROUSEL_ALBUM" ? row.media_type : "IMAGE"
    const image = type === "VIDEO" ? row.thumbnail_url : row.media_url
    if (!image || !row.permalink) continue
    posts.push({
      id: row.id,
      image,
      permalink: row.permalink,
      caption: shortCaption(row.caption),
      type,
      timestamp: row.timestamp ?? "",
    })
    if (posts.length >= limit) break
  }
  return posts
}

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams
  const entityId = params.get("entity")?.trim() ?? ""
  const limit = Math.min(Math.max(Number(params.get("limit")) || 9, 1), 24)
  if (!UUID.test(entityId)) {
    return HttpResponse.json({ error: "Pass ?entity=<entity id>." }, { status: 400 })
  }

  const key = `${entityId}:${limit}`
  const hit = cache.get(key)
  if (hit && Date.now() - hit.at < CACHE_MS) {
    return HttpResponse.json(hit.body, { headers: { "Cache-Control": "public, max-age=900" } })
  }

  try {
    const connection = await resolveSocialConnection({
      supabase: createAdminClient(),
      entityId,
      platform: "instagram",
    })
    if (!connection) {
      return HttpResponse.json({ username: null, posts: [] }, { headers: { "Cache-Control": "public, max-age=300" } })
    }
    const url = new URL(`${metaGraphBase()}/${encodeURIComponent(connection.account_id)}/media`)
    url.searchParams.set("fields", "id,media_type,media_url,thumbnail_url,permalink,caption,timestamp")
    url.searchParams.set("limit", String(Math.min(limit * 2, 50)))
    url.searchParams.set("access_token", connection.access_token)
    const response = await fetch(url, { cache: "no-store" })
    const payload = (await response.json().catch(() => ({}))) as { data?: GraphMedia[]; error?: { message?: string } }
    if (!response.ok || payload.error) {
      throw new Error(payload.error?.message ?? `Instagram returned ${response.status}`)
    }
    const body = { username: connection.account_name ?? null, posts: toFeedPosts(payload.data ?? [], limit) }
    cache.set(key, { at: Date.now(), body })
    return HttpResponse.json(body, { headers: { "Cache-Control": "public, max-age=900" } })
  } catch (error) {
    console.error("[instagram-feed]", error instanceof Error ? error.message : error)
    // A stale feed beats an empty strip on the website.
    if (hit) return HttpResponse.json(hit.body, { headers: { "Cache-Control": "public, max-age=300" } })
    return HttpResponse.json({ username: null, posts: [] }, { status: 502 })
  }
}
