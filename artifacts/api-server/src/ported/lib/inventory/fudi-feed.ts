import { z } from "zod"

import { parsePrice } from "@/lib/inventory/types"

export const FUDI_FEED_ITEM_TYPES = [
  "drop",
  "deal",
  "event",
  "marketplace",
] as const

export type FudiFeedItemType = (typeof FUDI_FEED_ITEM_TYPES)[number]

export const fudiFeedItemSchema = z.object({
  id: z.string().min(1).max(200).optional(),
  type: z.enum(FUDI_FEED_ITEM_TYPES),
  title: z.string().min(1).max(500),
  brand: z.string().min(1).max(200),
  description: z.string().max(8000).optional().nullable(),
  price: z.union([z.number(), z.string()]).optional().nullable(),
  images: z.array(z.string().min(1)).max(20).optional().default([]),
  location: z.string().max(500).optional().nullable(),
  target_url: z.string().url().max(2000).optional().nullable(),
})

export const fudiFeedRequestSchema = z.object({
  entity_id: z.string().uuid().optional(),
  entity_slug: z.string().min(1).max(200).optional(),
  sync: z.boolean().optional(),
  mode: z.enum(["pull", "sync"]).optional(),
  item: fudiFeedItemSchema.optional(),
  items: z.array(fudiFeedItemSchema).max(100).optional(),
})

export type FudiFeedItem = z.infer<typeof fudiFeedItemSchema>
export type FudiFeedRequest = z.infer<typeof fudiFeedRequestSchema>

export function fudiFeedWebsiteItemId(item: FudiFeedItem): string {
  const stem =
    item.id ??
    item.title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 48)
  return `fudi-${item.type}-${stem || "item"}`
}

export function fudiFeedCopyDraft(item: FudiFeedItem): Record<string, unknown> {
  return {
    source: "fudi_feed_intake",
    metadata: {
      item_type: item.type,
      location: item.location ?? null,
      target_url: item.target_url ?? null,
    },
  }
}

export function fudiSupabaseWebsiteItemId(input: {
  itemType: FudiFeedItemType
  sourceTable: string
  originalId: string
}): string {
  const stem = `${input.sourceTable}-${input.originalId}`.replace(/[^a-zA-Z0-9_-]+/g, "-")
  return `fudi-${input.itemType}-${stem}`.slice(0, 200)
}

export function fudiSupabaseCopyDraft(input: {
  itemType: FudiFeedItemType
  /** Stored in copy_draft.metadata.item_type when set (e.g. dish, drop, event). */
  metadataItemType?: string
  originalId: string
  sourceTable: string
  location?: string | null
  targetUrl?: string | null
  expiresAt?: string | null
  eventDate?: string | null
  /** The eatery's own social handles, when FÜDI holds them. */
  socials?: EaterySocials | null
}): Record<string, unknown> {
  return {
    source: "fudi_supabase",
    metadata: {
      item_type: input.metadataItemType ?? input.itemType,
      original_id: input.originalId,
      source_table: input.sourceTable,
      location: input.location ?? null,
      target_url: input.targetUrl ?? null,
      expires_at: input.expiresAt ?? null,
      event_date: input.eventDate ?? null,
      eatery_socials: input.socials ?? null,
    },
  }
}

export type EaterySocials = { instagram?: string; facebook?: string; tiktok?: string }

/** A handle without @, spaces or a profile link around it. */
function cleanSocialHandle(raw: string): string {
  return raw
    .trim()
    .replace(/^https?:\/\/(www\.)?(instagram|facebook|tiktok)\.com\//i, "")
    .replace(/^@+/, "")
    .replace(/[/?#].*$/, "")
    .replace(/[^A-Za-z0-9._-]/g, "")
    .slice(0, 50)
}

const SOCIAL_FIELDS: Record<keyof EaterySocials, string[]> = {
  instagram: ["instagram", "instagram_handle", "instagram_username", "instagram_url", "eatery_instagram", "ig_handle"],
  facebook: ["facebook", "facebook_handle", "facebook_page", "facebook_url", "eatery_facebook"],
  tiktok: ["tiktok", "tiktok_handle", "tiktok_username", "tiktok_url", "eatery_tiktok"],
}

/**
 * The eatery's handles from a FÜDI row: on the row itself, under a socials
 * object, or on a joined eatery or venue row. Null when FÜDI holds none.
 */
export function eaterySocialsFromRow(row: Record<string, unknown>): EaterySocials | null {
  const asObj = (v: unknown): Record<string, unknown> | null =>
    v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null
  const places = [row, asObj(row.socials), asObj(row.social_links), asObj(row.eateries), asObj(row.eatery), asObj(row.venue)]
  const out: EaterySocials = {}
  for (const key of Object.keys(SOCIAL_FIELDS) as Array<keyof EaterySocials>) {
    for (const place of places) {
      if (!place) continue
      const field = SOCIAL_FIELDS[key].find((name) => typeof place[name] === "string" && (place[name] as string).trim())
      if (!field) continue
      const handle = cleanSocialHandle(place[field] as string)
      if (handle) {
        out[key] = handle
        break
      }
    }
  }
  return Object.keys(out).length > 0 ? out : null
}

export function isFudiSupabaseSyncRequest(body: {
  sync?: boolean
  mode?: string
  item?: unknown
  items?: unknown[]
}): boolean {
  if (body.item || (body.items && body.items.length > 0)) return false
  if (body.sync === true) return true
  return body.mode === "pull" || body.mode === "sync"
}

export function fudiFeedPrice(item: FudiFeedItem): number | null {
  if (item.price == null) return null
  return parsePrice(item.price)
}

/** Deep link from FÜDI Supabase intake (`copy_draft.metadata.target_url`). */
export function fudiIntakeTargetUrl(
  copyDraft: { metadata?: { target_url?: string | null } | null } | null | undefined
): string | null {
  const url = copyDraft?.metadata?.target_url
  return typeof url === "string" && url.trim() ? url.trim() : null
}
