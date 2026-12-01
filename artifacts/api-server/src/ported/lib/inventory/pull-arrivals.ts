import type { SupabaseClient } from "@supabase/supabase-js"

import type { Database, Json } from "@/lib/database.types"
import {
  resolveInventoryIntakeMode,
  type InventoryIntakeMode,
} from "@/lib/inventory/entity-intake"
import {
  classifyWornLabelAvailability,
  withListingSyncMetrics,
  type ListingAvailability,
} from "@/lib/inventory/listing-availability"
import {
  parseAestheticSlugs,
  resolveListingVibe,
} from "@/lib/inventory/listing-vibe"
import { resolveIntakeCaptionDefaultSource } from "@/lib/inventory/intake-caption-default"
import {
  buildArrivalInsertRow,
  buildArrivalReconcilePatch,
  type ArrivalReconcileInput,
} from "@/lib/inventory/reconcile-arrival"
import type { BrandIdentity } from "@/lib/entities/dna-schema"
import { parsePrice } from "@/lib/inventory/types"
import { markdownFromPrices, normalizeDotColour, type ListingMarkdown } from "@/lib/inventory/listing-markdown"
import { listingGenderField } from "@/lib/inventory/listing-garment"
import { metaGraphBase } from "@/lib/social/types"
import { createAdminClient } from "@/lib/supabase/admin"
import { createClient } from "@/lib/supabase/server"

export type PulledArrival = {
  website_item_id: string
  title: string
  brand: string | null
  price: number | null
  currency: string | null
  size: string | null
  description: string | null
  images: string[]
  vibe: string | null
  aesthetic_slugs: string[]
  /** Marketplace category and gender (Worn Label feeds). */
  category?: string | null
  gender?: string | null
  /** Shop markdown: full price and when it was discounted (Worn Label feeds). */
  markdown?: ListingMarkdown
  /** Shop-floor dot colour ("Yellow"); null when the feed has none for this piece. */
  dotColour?: string | null
  /** A marketplace seller's piece: their public name and storefront handle. Null for the shop's own stock; left out by feeds without it. */
  seller?: { name: string; handle: string | null } | null
  availability: ListingAvailability
  listing_url: string | null
}

export type PullNewArrivalsResult = {
  imported: number
  /** Existing rows refreshed from the catalogue. */
  updated: number
  skipped: number
  /**
   * Rows marked unavailable/sold in metrics because they left the catalogue.
   * Records are never deleted on reconcile (preserves creative history).
   * Kept as `pruned` for API backwards compatibility.
   */
  pruned: number
  feedUrl: string
  items: Array<{ id: string; website_item_id: string; title: string }>
  /** Feed responded OK but had zero listings. */
  emptyFeed?: boolean
}

function toReconcileInput(item: PulledArrival): ArrivalReconcileInput {
  return item
}

function defaultArrivalFields(
  partial: Omit<
    PulledArrival,
    "currency" | "size" | "availability" | "listing_url"
  > &
    Partial<
      Pick<PulledArrival, "currency" | "size" | "availability" | "listing_url">
    >
): PulledArrival {
  return {
    ...partial,
    currency: partial.currency ?? "NZD",
    size: partial.size ?? null,
    availability: partial.availability ?? "available",
    listing_url: partial.listing_url ?? null,
  }
}

function stripHtml(input: string): string {
  return input
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, " ")
    .trim()
}

function normalizeBaseUrl(raw: string): string {
  const trimmed = raw.trim()
  if (!trimmed) return ""
  const withProtocol = /^https?:\/\//i.test(trimmed)
    ? trimmed
    : `https://${trimmed}`
  return withProtocol.replace(/\/$/, "")
}

/** Apex + www origins to try (WLS apex is a Replit placeholder; live site is www). */
function storefrontOrigins(websiteUrl: string | null): string[] {
  const base = normalizeBaseUrl(websiteUrl ?? "")
  if (!base) return []

  const origins = [base]
  try {
    const url = new URL(base)
    if (url.hostname.startsWith("www.")) {
      const bare = new URL(base)
      bare.hostname = url.hostname.slice(4)
      origins.push(bare.origin)
    } else {
      const www = new URL(base)
      www.hostname = `www.${url.hostname}`
      origins.unshift(www.origin)
    }
  } catch {
    /* keep base only */
  }

  return Array.from(new Set(origins))
}

function entityEnvSlug(entityName: string | null | undefined): string {
  return (entityName ?? "")
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "_")
    .replace(/^_|_$/g, "")
}

/**
 * True when the brand has its own storefront or a per-brand feed env var.
 * Scheduled pulls use this so brands without a shop never fall through to
 * the global INVENTORY_FEED_URL.
 */
export function hasOwnArrivalFeed(input: {
  websiteUrl: string | null
  entityName?: string | null
}): boolean {
  if (storefrontOrigins(input.websiteUrl).length > 0) return true
  const slugKey = entityEnvSlug(input.entityName)
  return Boolean(slugKey && process.env[`INVENTORY_FEED_URL_${slugKey}`]?.trim())
}

/** Candidate catalog / feed URLs for a brand — scoped by intake mode. */
export function resolveArrivalFeedCandidates(input: {
  websiteUrl: string | null
  feedOverride?: string | null
  entityName?: string | null
  intakeMode?: InventoryIntakeMode
}): string[] {
  const candidates: string[] = []
  const mode = input.intakeMode ?? "website"
  const push = (value: string | null | undefined) => {
    const normalized = value?.trim()
    if (!normalized) return
    if (!candidates.includes(normalized)) candidates.push(normalized)
  }

  push(input.feedOverride)

  const slugKey = entityEnvSlug(input.entityName)
  if (slugKey) {
    push(process.env[`INVENTORY_FEED_URL_${slugKey}`])
  }

  if (mode === "food_feed") {
    // Never fall back to the global fashion marketplace URL for food brands.
    push(process.env.INVENTORY_FEED_URL_FUDI)
    push(process.env.FUDI_FEED_URL)
    push(process.env.INVENTORY_FOOD_FEED_URL)
  } else {
    push(process.env.INVENTORY_FEED_URL)
  }

  const customPath = process.env.INVENTORY_NEW_ARRIVALS_PATH?.trim()
  const defaultPaths =
    mode === "food_feed"
      ? [
          "/api/public/menu",
          "/api/public/specials",
          "/api/public/feed",
          "/api/feed",
          "/feed.json",
        ]
      : ["/api/public/marketplace/listings", "/api/public/items"]

  for (const origin of storefrontOrigins(input.websiteUrl)) {
    if (customPath && mode !== "food_feed") {
      const normalizedPath = customPath.startsWith("/")
        ? customPath
        : `/${customPath}`
      push(`${origin}${normalizedPath}`)
    }
    for (const path of defaultPaths) {
      push(`${origin}${path}`)
    }
  }

  return candidates
}

/** A marketplace seller's piece (not the shop's own stock), from the Worn Label feed. */
function sellerFromRecord(record: Record<string, unknown>): { name: string; handle: string | null } | null {
  if (record.sourceProject === "wls_shop") return null
  const name = typeof record.sellerName === "string" ? record.sellerName.trim() : ""
  if (!name) return null
  const handle = typeof record.sellerHandle === "string" && record.sellerHandle.trim() ? record.sellerHandle.trim() : null
  return { name: name.slice(0, 80), handle }
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null
  return value as Record<string, unknown>
}

function stringField(
  record: Record<string, unknown>,
  ...keys: string[]
): string | null {
  for (const key of keys) {
    const value = record[key]
    if (typeof value === "string" && value.trim()) return value.trim()
    if (typeof value === "number" && Number.isFinite(value)) return String(value)
  }
  return null
}

function numberField(
  record: Record<string, unknown>,
  ...keys: string[]
): number | null {
  for (const key of keys) {
    const value = record[key]
    if (typeof value === "number" && Number.isFinite(value)) return value
    if (typeof value === "string") {
      const parsed = parsePrice(value)
      if (parsed != null) return parsed
    }
  }
  return null
}

function collectImages(record: Record<string, unknown>): string[] {
  const urls: string[] = []
  const pushUrl = (value: unknown) => {
    if (typeof value === "string" && /^https?:\/\//i.test(value.trim())) {
      urls.push(value.trim())
    }
  }

  pushUrl(record.photoUrl)
  pushUrl(record.imageUrl)
  pushUrl(record.image)
  pushUrl(record.coverImageUrl)
  pushUrl(record.media_url)
  pushUrl(record.thumbnail_url)

  for (const key of ["images", "photos", "photoUrls", "media"]) {
    const value = record[key]
    if (!Array.isArray(value)) continue
    for (const entry of value) {
      if (typeof entry === "string") {
        pushUrl(entry)
        continue
      }
      const nested = asRecord(entry)
      if (!nested) continue
      pushUrl(nested.src)
      pushUrl(nested.url)
      pushUrl(nested.photoUrl)
      pushUrl(nested.imageUrl)
      pushUrl(nested.media_url)
    }
  }

  return Array.from(new Set(urls)).slice(0, 12)
}

function buildDescription(parts: Array<string | null | undefined>): string | null {
  const cleaned = parts
    .map((part) => (part ? stripHtml(part) : ""))
    .map((part) => part.trim())
    .filter(Boolean)
  if (cleaned.length === 0) return null
  return cleaned.join(" · ").slice(0, 8000)
}

/** @deprecated Use classifyWornLabelAvailability — kept for tests/callers. */
export function isWornLabelListingLive(record: Record<string, unknown>): boolean {
  return classifyWornLabelAvailability(record) === "available"
}

function listingUrlFromRecord(record: Record<string, unknown>): string | null {
  const raw = stringField(
    record,
    "url",
    "listingUrl",
    "listing_url",
    "permalink",
    "publicUrl",
    "public_url"
  )
  return raw && /^https?:\/\//i.test(raw) ? raw : null
}

function currencyFromRecord(record: Record<string, unknown>): string | null {
  const raw = stringField(record, "currency", "currencyCode", "currency_code")
  return raw ? raw.toUpperCase() : "NZD"
}

function wornLabelStableItemId(record: Record<string, unknown>): string | null {
  return (
    stringField(record, "sourceItemId", "source_item_id", "itemId", "item_id") ??
    stringField(record, "id")
  )
}

function extractListingAesthetics(record: Record<string, unknown>): {
  vibe: string | null
  aesthetic_slugs: string[]
} {
  const aesthetic_slugs = parseAestheticSlugs(
    record.aestheticSlugs ??
      record.aesthetic_slugs ??
      record.vibes ??
      record.vibeSlugs ??
      record.vibe_slugs
  )
  const labeled =
    stringField(record, "vibe", "aesthetic", "aestheticLabel", "vibeLabel") ??
    null
  return {
    aesthetic_slugs,
    vibe: labeled?.trim() || resolveListingVibe(aesthetic_slugs),
  }
}

/**
 * The listing's page on the Worn Label website: /product/<listing id>.
 * (The listing id, not the shop item id — and the old
 * /marketplace/listings/... address now shows an error page.)
 */
function wornLabelProductUrl(record: Record<string, unknown>): string | null {
  const id = stringField(record, "id")
  return id && /^\d+$/.test(id)
    ? `https://www.wornlabelsociety.co.nz/product/${id}`
    : null
}

/** Worn Label Society `/api/public/marketplace/listings` (array). */
function parseWornLabelListings(payload: unknown): PulledArrival[] {
  const rows = Array.isArray(payload)
    ? payload
    : Array.isArray(asRecord(payload)?.listings)
      ? (asRecord(payload)!.listings as unknown[])
      : []

  return rows
    .map((row) => {
      const record = asRecord(row)
      if (!record) return null

      const itemId = wornLabelStableItemId(record)
      const title =
        stringField(record, "listingTitle", "title", "itemName", "name") ??
        null
      if (!itemId || !title) return null

      const price =
        numberField(
          record,
          "salePrice",
          "listingPrice",
          "discountedPrice",
          "price"
        ) ?? null

      const size = stringField(record, "size")
      const aesthetics = extractListingAesthetics(record)
      const description = buildDescription([
        stringField(record, "listingDescription", "description"),
        stringField(record, "brand")
          ? `Brand: ${stringField(record, "brand")}`
          : null,
        size ? `Size: ${size}` : null,
        stringField(record, "condition")
          ? `Condition: ${stringField(record, "condition")}`
          : null,
        stringField(record, "material")
          ? `Material: ${stringField(record, "material")}`
          : null,
        stringField(record, "category", "subCategory"),
        stringField(record, "colour", "colourPattern", "color"),
        aesthetics.vibe ? `Vibe: ${aesthetics.vibe}` : null,
      ])

      return defaultArrivalFields({
        website_item_id: itemId,
        title: title.slice(0, 500),
        brand: stringField(record, "brand"),
        price,
        currency: currencyFromRecord(record),
        size,
        description,
        images: collectImages(record),
        vibe: aesthetics.vibe,
        aesthetic_slugs: aesthetics.aesthetic_slugs,
        category: stringField(record, "category", "subCategory"),
        gender: listingGenderField(
          stringField(record, "gender", "department"),
          stringField(record, "ageGroup", "age_group")
        ),
        markdown: markdownFromPrices({
          fullPrice: numberField(record, "listingPrice", "price"),
          salePrice: numberField(record, "salePrice", "discountedPrice"),
          discountedAt: stringField(record, "discountedAt"),
        }),
        dotColour: normalizeDotColour(stringField(record, "dotColour", "colorCode", "color_code")),
        seller: sellerFromRecord(record),
        availability: classifyWornLabelAvailability(record),
        listing_url:
          listingUrlFromRecord(record) ?? wornLabelProductUrl(record),
      })
    })
    .filter((item): item is PulledArrival => item != null)
}

/** Worn Label Society `/api/public/items` (`{ items: [...] }`). */
function parseWornLabelItems(payload: unknown): PulledArrival[] {
  const root = asRecord(payload)
  const rows = Array.isArray(root?.items)
    ? (root!.items as unknown[])
    : Array.isArray(payload)
      ? payload
      : []

  return rows
    .map((row) => {
      const record = asRecord(row)
      if (!record) return null

      const id = wornLabelStableItemId(record)
      const title = stringField(record, "itemName", "title", "name")
      if (!id || !title) return null

      const price = numberField(record, "discountedPrice", "price") ?? null
      const size = stringField(record, "size")

      const aesthetics = extractListingAesthetics(record)
      const description = buildDescription([
        stringField(record, "description"),
        stringField(record, "brand")
          ? `Brand: ${stringField(record, "brand")}`
          : null,
        size ? `Size: ${size}` : null,
        stringField(record, "category"),
        stringField(record, "colour", "color"),
        aesthetics.vibe ? `Vibe: ${aesthetics.vibe}` : null,
      ])

      return defaultArrivalFields({
        website_item_id: id,
        title: title.slice(0, 500),
        brand: stringField(record, "brand"),
        price,
        currency: currencyFromRecord(record),
        size,
        description,
        images: collectImages(record),
        vibe: aesthetics.vibe,
        aesthetic_slugs: aesthetics.aesthetic_slugs,
        category: stringField(record, "category", "subCategory"),
        gender: listingGenderField(
          stringField(record, "gender", "department"),
          stringField(record, "ageGroup", "age_group")
        ),
        markdown: markdownFromPrices({
          fullPrice: numberField(record, "price"),
          salePrice: numberField(record, "discountedPrice"),
          discountedAt: stringField(record, "discountedAt"),
        }),
        dotColour: normalizeDotColour(stringField(record, "dotColour", "colorCode", "color_code")),
        availability: classifyWornLabelAvailability(record),
        listing_url: listingUrlFromRecord(record),
      })
    })
    .filter((item): item is PulledArrival => item != null)
}

/** Optional generic / Shopify-style `{ products: [...] }` JSON feeds. */
function parseGenericProductsJson(payload: unknown): PulledArrival[] {
  if (!payload || typeof payload !== "object") return []
  const record = payload as Record<string, unknown>
  const products = Array.isArray(record.products)
    ? (record.products as Array<Record<string, unknown>>)
    : Array.isArray(payload)
      ? (payload as Array<Record<string, unknown>>)
      : []

  return products
    .map((product) => {
      const handle = stringField(product, "handle")
      const id = stringField(product, "id") ?? handle
      const title = stringField(product, "title", "name")
      if (!id || !title) return null

      const variants = Array.isArray(product.variants)
        ? (product.variants as Array<Record<string, unknown>>)
        : []
      const priceRaw = variants[0]
        ? numberField(variants[0], "price")
        : numberField(product, "price")

      const images = collectImages(product)
      const nestedImage = asRecord(product.image)
      if (nestedImage) {
        const src = stringField(nestedImage, "src", "url")
        if (src && !images.includes(src)) images.unshift(src)
      }

      const body = stringField(product, "body_html", "description")
      const aesthetics = extractListingAesthetics(product)

      return defaultArrivalFields({
        website_item_id: handle ?? id,
        title: title.slice(0, 500),
        brand:
          stringField(product, "vendor", "brand", "product_type") ?? null,
        price: priceRaw,
        currency: currencyFromRecord(product),
        size: stringField(product, "size"),
        description: body ? stripHtml(body).slice(0, 8000) : null,
        images: images.slice(0, 12),
        vibe: aesthetics.vibe,
        aesthetic_slugs: aesthetics.aesthetic_slugs,
        availability: "available",
        listing_url: listingUrlFromRecord(product),
      })
    })
    .filter((item): item is PulledArrival => item != null)
}

/** Eatery / app feeds: posts, specials, menu items. */
function parseFoodFeedPayload(payload: unknown): PulledArrival[] {
  const root = asRecord(payload)
  const rows = Array.isArray(root?.posts)
    ? (root!.posts as unknown[])
    : Array.isArray(root?.specials)
      ? (root!.specials as unknown[])
      : Array.isArray(root?.menuItems)
        ? (root!.menuItems as unknown[])
        : Array.isArray(root?.feed)
          ? (root!.feed as unknown[])
          : Array.isArray(root?.items)
            ? (root!.items as unknown[])
            : Array.isArray(payload)
              ? payload
              : []

  return rows.flatMap((row) => {
    const record = asRecord(row)
    if (!record) return []

    const id =
      stringField(record, "id", "postId", "slug", "handle", "sku") ?? null
    const caption = stringField(record, "caption", "body", "text")
    const title =
      stringField(record, "title", "name", "dish", "special") ??
      (caption ? caption.split("\n")[0]?.slice(0, 120) ?? null : null)
    if (!id || !title) return []

    const images = collectImages(record)
    if (images.length === 0) return []

    const arrival = defaultArrivalFields({
      website_item_id: id.startsWith("fudi-") ? id : `fudi-${id}`,
      title: title.slice(0, 500),
      brand: stringField(record, "brand", "venue", "restaurant") ?? "FÜDI",
      price: numberField(record, "price") ?? null,
      description: buildDescription([
        caption,
        stringField(record, "description"),
        stringField(record, "permalink", "url")
          ? `Link: ${stringField(record, "permalink", "url")}`
          : null,
      ]),
      images: images.slice(0, 12),
      vibe: null,
      aesthetic_slugs: [],
      listing_url: listingUrlFromRecord(record),
    })
    return [arrival]
  })
}

function parseArrivalPayload(
  payload: unknown,
  mode: InventoryIntakeMode
): PulledArrival[] {
  if (mode === "food_feed") {
    const food = parseFoodFeedPayload(payload)
    if (food.length > 0) return food
    const generic = parseGenericProductsJson(payload)
    if (generic.length > 0) return generic
    return []
  }

  const listings = parseWornLabelListings(payload)
  if (listings.length > 0) return listings

  const items = parseWornLabelItems(payload)
  if (items.length > 0) return items

  return parseGenericProductsJson(payload)
}

function wornLabelDemoArrivals(): PulledArrival[] {
  return [
    defaultArrivalFields({
      website_item_id: "demo-zimmermann-linen-midi",
      title: "Zimmermann Linen Midi — Sample Size 1",
      brand: "Zimmermann",
      price: 890,
      size: "1",
      description:
        "Archival linen midi in soft bone. Sample size 1, original tags retained. Ideal for ball season styling with clean lines and breathable fabric.",
      images: [
        "https://images.unsplash.com/photo-1515372039744-b8f02a3ae446?auto=format&fit=crop&w=1200&q=80",
      ],
      vibe: "Quiet Luxury",
      aesthetic_slugs: ["quiet-luxury"],
    }),
  ]
}

function fudiDemoArrivals(): PulledArrival[] {
  return [
    defaultArrivalFields({
      website_item_id: "demo-fudi-harvest-flatbread",
      title: "Friday Wood-Fired Harvest Flatbread",
      brand: "FÜDI Tap",
      price: null,
      description:
        "Seasonal roast veg, soft herbs, and blistered dough — tonight's neighborhood special. Tap to view the menu and share with the block.",
      images: [
        "https://images.unsplash.com/photo-1513104890138-7c749659a591?auto=format&fit=crop&w=1200&q=80",
      ],
      vibe: null,
      aesthetic_slugs: [],
    }),
    defaultArrivalFields({
      website_item_id: "demo-fudi-late-bite-bowl",
      title: "Late Bite Chili Crisp Bowl",
      brand: "FÜDI Tap",
      price: null,
      description:
        "Warm grains, chili crisp, soft egg — the after-hours craving drop. Chef's table energy for the feed.",
      images: [
        "https://images.unsplash.com/photo-1546069901-ba9599a7e63c?auto=format&fit=crop&w=1200&q=80",
      ],
      vibe: null,
      aesthetic_slugs: [],
    }),
  ]
}

function foodFeedSkipsInstagramFallback(input: {
  feedOverride?: string | null
}): boolean {
  if (
    process.env.INVENTORY_FOOD_FEED_SKIP_INSTAGRAM === "1" ||
    process.env.INVENTORY_FOOD_FEED_SKIP_INSTAGRAM === "true"
  ) {
    return true
  }
  if (input.feedOverride?.trim()) return true
  return Boolean(
    process.env.FUDI_FEED_URL?.trim() ||
      process.env.INVENTORY_FEED_URL_FUDI?.trim() ||
      process.env.INVENTORY_FOOD_FEED_URL?.trim()
  )
}

async function fetchJsonFeed(url: string): Promise<unknown> {
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), 20_000)
  try {
    const response = await fetch(url, {
      method: "GET",
      headers: {
        Accept: "application/json,text/plain,*/*",
        "User-Agent":
          "Mozilla/5.0 (compatible; MAD-STUDIO-InventorySync/1.0)",
      },
      signal: controller.signal,
      cache: "no-store",
    })
    if (!response.ok) {
      throw new Error(`Feed responded ${response.status}`)
    }
    const contentType = response.headers.get("content-type") ?? ""
    const text = await response.text()
    if (
      contentType.includes("text/html") ||
      text.trimStart().startsWith("<!DOCTYPE") ||
      text.trimStart().startsWith("<html")
    ) {
      throw new Error("Feed returned HTML instead of JSON")
    }
    return JSON.parse(text) as unknown
  } finally {
    clearTimeout(timeout)
  }
}

/** Page sizes to sweep the catalogue with; 100 is the API's cap. */
const CATALOGUE_PAGE_SIZES = [100, 90, 99, 75, 50] as const

/**
 * Worn Label's full shop catalogue (`/api/public/items`), every page. New
 * stock shows here before it gets a marketplace listing, so the listings
 * feed alone misses the latest arrivals.
 *
 * The API's sort order isn't stable (many items tie), so one sweep repeats
 * some items across pages and never returns others. Sweep again with other
 * page sizes until every item the API counts has turned up.
 */
async function fetchWornLabelCatalogue(origin: string): Promise<PulledArrival[]> {
  const byId = new Map<string, PulledArrival>()
  let total = 0
  for (const pageSize of CATALOGUE_PAGE_SIZES) {
    let totalPages = 1
    for (let page = 1; page <= Math.min(totalPages, 30); page += 1) {
      const json = await fetchJsonFeed(
        `${origin}/api/public/items?pageSize=${pageSize}&page=${page}`
      )
      const pages = Number(asRecord(json)?.totalPages)
      if (Number.isFinite(pages) && pages > 0) totalPages = pages
      const count = Number(asRecord(json)?.total)
      if (Number.isFinite(count) && count > total) total = count
      for (const row of parseWornLabelItems(json)) {
        if (!byId.has(row.website_item_id)) byId.set(row.website_item_id, row)
      }
    }
    if (byId.size >= total) break
  }
  if (byId.size < total) {
    throw new Error(`catalogue returned ${byId.size} of ${total} items`)
  }
  return [...byId.values()]
}

async function pullInstagramFeedArrivals(entityId: string): Promise<{
  arrivals: PulledArrival[]
  feedUrl: string
} | null> {
  const admin = createAdminClient()
  const { data: connection } = await admin
    .from("social_connections")
    .select("account_id, account_name, access_token, platform")
    .eq("entity_id", entityId)
    .eq("platform", "instagram")
    .eq("is_active", true)
    .maybeSingle()

  if (!connection?.access_token || !connection.account_id) {
    return null
  }

  const feedUrl = `${metaGraphBase()}/${connection.account_id}/media`
  const query = new URL(feedUrl)
  query.searchParams.set(
    "fields",
    "id,caption,media_type,media_url,permalink,thumbnail_url,timestamp"
  )
  query.searchParams.set("limit", "25")
  query.searchParams.set("access_token", connection.access_token)

  const response = await fetch(query.toString(), {
    method: "GET",
    cache: "no-store",
  })
  if (!response.ok) {
    throw new Error(`Instagram feed responded ${response.status}`)
  }

  const payload = (await response.json()) as {
    data?: Array<Record<string, unknown>>
    error?: { message?: string }
  }
  if (payload.error?.message) {
    throw new Error(payload.error.message)
  }

  const brand = connection.account_name?.trim() || "FÜDI"
  const arrivals = (payload.data ?? []).flatMap((row) => {
    const id = stringField(row, "id")
    if (!id) return []
    const caption = stringField(row, "caption")
    const mediaType = stringField(row, "media_type")?.toUpperCase()
    const mediaUrl = stringField(row, "media_url")
    const thumb = stringField(row, "thumbnail_url")
    const image =
      mediaType === "VIDEO" || mediaType === "REELS"
        ? thumb ?? mediaUrl
        : mediaUrl ?? thumb
    if (!image) return []

    const title =
      caption?.split("\n").map((line) => line.trim()).find(Boolean)?.slice(
        0,
        120
      ) ?? `${brand} feed drop`

    const arrival = defaultArrivalFields({
      website_item_id: `ig-${id}`,
      title,
      brand,
      price: null,
      description: buildDescription([
        caption,
        stringField(row, "permalink")
          ? `Link: ${stringField(row, "permalink")}`
          : null,
      ]),
      images: [image],
      vibe: null,
      aesthetic_slugs: [],
      listing_url: stringField(row, "permalink"),
      availability: "available",
    })
    return [arrival]
  })

  if (arrivals.length === 0) return null

  return {
    arrivals,
    feedUrl: `instagram://media/${connection.account_id}`,
  }
}

/**
 * Mark catalogue-missing website intake as unavailable in metrics.
 * Never deletes rows — preserves marketing history and creative assets.
 */
async function markStaleWebsiteIntakeUnavailable(input: {
  admin: ReturnType<typeof createAdminClient>
  entityId: string
  seenWebsiteItemIds: Set<string>
  syncedAt: string
}): Promise<number> {
  let marked = 0
  const { data: staleRows, error: staleError } = await input.admin
    .from("marketing_entities")
    .select("id, website_item_id, metrics")
    .eq("entity_id", input.entityId)
    .not("website_item_id", "is", null)

  if (staleError) {
    throw new Error(staleError.message)
  }

  for (const row of staleRows ?? []) {
    const websiteItemId = row.website_item_id?.trim()
    if (!websiteItemId || input.seenWebsiteItemIds.has(websiteItemId)) continue

    const currentMetrics =
      row.metrics && typeof row.metrics === "object" && !Array.isArray(row.metrics)
        ? ({ ...(row.metrics as Record<string, unknown>) } as Record<
            string,
            unknown
          >)
        : { views: 0, clicks: 0, sales: 0 }

    // Still missing: re-stamp the date once a day, so a sold piece the shop
    // dropped stays hidden rather than coming back after the stale grace.
    if (currentMetrics.listing_availability === "unavailable") {
      const lastSynced = Date.parse(String(currentMetrics.listing_synced_at ?? ""))
      if (
        Number.isFinite(lastSynced) &&
        Date.parse(input.syncedAt) - lastSynced < 24 * 60 * 60 * 1000
      ) {
        continue
      }
      const restamped = { ...currentMetrics, listing_synced_at: input.syncedAt }
      const { error: restampError } = await input.admin
        .from("marketing_entities")
        .update({ metrics: restamped as Json })
        .eq("id", row.id)
      if (restampError) throw new Error(restampError.message)
      continue
    }

    const metrics = withListingSyncMetrics(currentMetrics, {
      availability: "unavailable",
      syncedAt: input.syncedAt,
    })

    const { error: updateError } = await input.admin
      .from("marketing_entities")
      .update({
        metrics: metrics as Json,
        updated_at: input.syncedAt,
      })
      .eq("id", row.id)
    if (updateError) {
      throw new Error(updateError.message)
    }
    marked += 1
  }

  return marked
}

export async function pullNewArrivalsForEntity(input: {
  entityId: string
  feedUrl?: string | null
}): Promise<PullNewArrivalsResult> {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) {
    throw new Error("Unauthorized")
  }

  const { data: canEdit, error: accessError } = await supabase.rpc(
    "has_entity_access",
    {
      ent_id: input.entityId,
      allowed_roles: ["entity_manager", "creator"],
    }
  )
  if (accessError) throw new Error(accessError.message)
  if (!canEdit) {
    throw new Error("You need creator or manager access to pull inventory.")
  }

  return runArrivalPull({
    db: supabase,
    actorUserId: user.id,
    entityId: input.entityId,
    feedUrl: input.feedUrl,
    allowDemo:
      process.env.INVENTORY_USE_DEMO_FEED === "1" ||
      process.env.INVENTORY_USE_DEMO_FEED === "true",
  })
}

/**
 * Pull for scheduled jobs (no signed-in user). Uses the service-role client,
 * never falls back to demo arrivals, and logs activity without a user id.
 */
export async function pullNewArrivalsAsSystem(input: {
  entityId: string
  feedUrl?: string | null
}): Promise<PullNewArrivalsResult> {
  return runArrivalPull({
    db: createAdminClient(),
    actorUserId: null,
    entityId: input.entityId,
    feedUrl: input.feedUrl,
    allowDemo: false,
  })
}

/** How many changed rows a pull saves at once. */
const ARRIVAL_UPDATE_CONCURRENCY = 10

/** All of a brand's website-synced rows, a page at a time. */
async function loadExistingArrivalRows(
  admin: ReturnType<typeof createAdminClient>,
  entityId: string
) {
  const pageSize = 1000
  const rows: Array<{
    id: string
    website_item_id: string | null
    title: string
    brand: string | null
    price: number | string | null
    description: string | null
    images: unknown
    metrics: unknown
  }> = []
  for (let from = 0; ; from += pageSize) {
    const { data, error } = await admin
      .from("marketing_entities")
      .select("id, website_item_id, title, brand, price, description, images, metrics")
      .eq("entity_id", entityId)
      .not("website_item_id", "is", null)
      .order("id", { ascending: true })
      .range(from, from + pageSize - 1)
    if (error) throw new Error(error.message)
    rows.push(...((data ?? []) as typeof rows))
    if (!data || data.length < pageSize) break
  }
  return rows
}

type ExistingArrivalRow = Awaited<
  ReturnType<typeof loadExistingArrivalRows>
>[number]

/** Run tasks with at most `limit` going at once; the first failure throws. */
async function runWithConcurrency(
  tasks: Array<() => Promise<void>>,
  limit: number
): Promise<void> {
  let next = 0
  const workers = Array.from(
    { length: Math.min(limit, tasks.length) },
    async () => {
      while (next < tasks.length) {
        const task = tasks[next]
        next += 1
        await task()
      }
    }
  )
  await Promise.all(workers)
}

async function runArrivalPull(input: {
  db: SupabaseClient<Database>
  actorUserId: string | null
  entityId: string
  feedUrl?: string | null
  allowDemo: boolean
}): Promise<PullNewArrivalsResult> {
  const supabase = input.db
  const { data: entity, error: entityError } = await supabase
    .from("entities")
    .select("id, name, website_url, industry, brand_identity")
    .eq("id", input.entityId)
    .maybeSingle()

  if (entityError || !entity) {
    throw new Error(entityError?.message ?? "Brand entity not found.")
  }

  const intakeMode = resolveInventoryIntakeMode({
    name: entity.name,
    industry: entity.industry,
  })

  const brandIdentity =
    entity.brand_identity &&
    typeof entity.brand_identity === "object" &&
    !Array.isArray(entity.brand_identity)
      ? (entity.brand_identity as BrandIdentity)
      : null
  const intakeCaptionDefault =
    resolveIntakeCaptionDefaultSource(brandIdentity)

  let arrivals: PulledArrival[] = []
  let usedFeed = ""
  let emptyFeedUrl: string | null = null
  const errors: string[] = []

  const candidates = resolveArrivalFeedCandidates({
    websiteUrl: entity.website_url,
    feedOverride: input.feedUrl,
    entityName: entity.name,
    intakeMode,
  })
  usedFeed = candidates[0] ?? usedFeed

  for (const feedUrl of candidates) {
    try {
      const json = await fetchJsonFeed(feedUrl)
      const parsed = parseArrivalPayload(json, intakeMode)
      if (parsed.length === 0) {
        emptyFeedUrl ??= feedUrl
        errors.push(`${feedUrl}: empty product list`)
        continue
      }
      arrivals = parsed
      usedFeed = feedUrl
      break
    } catch (error) {
      errors.push(
        `${feedUrl}: ${error instanceof Error ? error.message : "fetch failed"}`
      )
    }
  }

  // Worn Label: add catalogue items that don't have a marketplace listing yet
  // (the newest arrivals). Listings win when both exist — they carry more
  // detail. If the catalogue can't be read, keep what we have but skip the
  // stale-item cleanup so earlier catalogue imports aren't removed.
  let catalogueComplete = true
  if (
    intakeMode !== "food_feed" &&
    /\/api\/public\/marketplace\/listings/i.test(usedFeed)
  ) {
    try {
      const catalogue = await fetchWornLabelCatalogue(new URL(usedFeed).origin)
      const known = new Set(arrivals.map((row) => row.website_item_id))
      arrivals = [
        ...arrivals,
        ...catalogue.filter((row) => !known.has(row.website_item_id)),
      ]
    } catch (error) {
      catalogueComplete = false
      errors.push(
        `catalogue: ${error instanceof Error ? error.message : "fetch failed"}`
      )
    }
  }

  if (
    intakeMode === "food_feed" &&
    arrivals.length === 0 &&
    !foodFeedSkipsInstagramFallback({ feedOverride: input.feedUrl })
  ) {
    try {
      const ig = await pullInstagramFeedArrivals(input.entityId)
      if (ig && ig.arrivals.length > 0) {
        arrivals = ig.arrivals
        usedFeed = ig.feedUrl
      }
    } catch (error) {
      errors.push(
        `instagram: ${error instanceof Error ? error.message : "fetch failed"}`
      )
    }
  }

  if (arrivals.length === 0 && input.allowDemo) {
    if (intakeMode === "food_feed") {
      arrivals = fudiDemoArrivals()
      usedFeed = "demo://fudi-eatery-feed"
    } else {
      arrivals = wornLabelDemoArrivals()
      usedFeed = "demo://worn-label-new-arrivals"
    }
  }

  if (arrivals.length === 0 && emptyFeedUrl) {
    const admin = createAdminClient()
    const now = new Date().toISOString()
    const pruned = await markStaleWebsiteIntakeUnavailable({
      admin,
      entityId: input.entityId,
      seenWebsiteItemIds: new Set(),
      syncedAt: now,
    })
    await supabase.from("activity_logs").insert({
      entity_id: input.entityId,
      user_id: input.actorUserId,
      action: "pulled_new_arrivals",
      details: {
        imported: 0,
        updated: 0,
        skipped: 0,
        pruned,
        marked_unavailable: pruned,
        feed_url: emptyFeedUrl,
        intake_mode: intakeMode,
        empty_feed: true,
        item_ids: [],
      },
    })
    return {
      imported: 0,
      updated: 0,
      skipped: 0,
      pruned,
      feedUrl: emptyFeedUrl,
      items: [],
      emptyFeed: true,
    }
  }

  if (arrivals.length === 0) {
    throw new Error(
      intakeMode === "food_feed"
        ? [
            "Could not load eatery / app feed for this brand.",
            "Set INVENTORY_FEED_URL_FUDI / FUDI_FEED_URL to your app JSON feed, or connect Instagram as a fallback.",
            entity.website_url
              ? `Also tried menu/specials endpoints under ${entity.website_url}.`
              : null,
            errors.slice(0, 3).join(" · "),
          ]
            .filter(Boolean)
            .join(" ")
        : [
            "Could not load new arrivals from the brand website.",
            entity.website_url
              ? `Tried public catalog endpoints under ${entity.website_url} (including www).`
              : "No website_url is set on this brand.",
            "Optional: set INVENTORY_FEED_URL to a JSON catalog URL.",
            errors.slice(0, 3).join(" · "),
          ]
            .filter(Boolean)
            .join(" ")
    )
  }

  const admin = createAdminClient()
  const now = new Date().toISOString()
  let imported = 0
  let updated = 0
  let skipped = 0
  let pruned = 0
  const inserted: Array<{ id: string; website_item_id: string; title: string }> =
    []

  const shouldReconcileIntake =
    catalogueComplete &&
    !usedFeed.startsWith("demo://") &&
    !usedFeed.startsWith("instagram://")
  if (shouldReconcileIntake) {
    pruned = await markStaleWebsiteIntakeUnavailable({
      admin,
      entityId: input.entityId,
      seenWebsiteItemIds: new Set(arrivals.map((row) => row.website_item_id)),
      syncedAt: now,
    })
  }

  // Every existing row for this brand in one go, instead of one lookup per
  // item — a full shop is hundreds of items, and Replit drops a request that
  // takes too long ("Failed to fetch").
  const existingByItemId = new Map<string, ExistingArrivalRow>()
  for (const row of await loadExistingArrivalRows(admin, input.entityId)) {
    if (row.website_item_id) existingByItemId.set(row.website_item_id, row)
  }

  const updates: Array<() => Promise<void>> = []
  const insertedItemIds = new Set<string>()
  for (const item of arrivals) {
    const incoming = toReconcileInput(item)
    const existing = existingByItemId.get(item.website_item_id)

    if (existing) {
      const { patch, changed } = buildArrivalReconcilePatch({
        existing: {
          id: existing.id,
          title: existing.title,
          brand: existing.brand,
          price: existing.price == null ? null : Number(existing.price),
          description: existing.description,
          images: existing.images,
          metrics: existing.metrics,
        },
        incoming,
        syncedAt: now,
      })

      if (!changed) {
        skipped += 1
        continue
      }

      updates.push(async () => {
        const { error: updateError } = await admin
          .from("marketing_entities")
          .update({
            ...(patch.title !== undefined ? { title: patch.title } : {}),
            ...(patch.brand !== undefined ? { brand: patch.brand } : {}),
            ...(patch.price !== undefined ? { price: patch.price } : {}),
            ...(patch.description !== undefined
              ? { description: patch.description }
              : {}),
            ...(patch.images !== undefined ? { images: patch.images } : {}),
            metrics: patch.metrics as Json,
            updated_at: patch.updated_at,
          })
          .eq("id", existing.id)
        if (updateError) {
          throw new Error(updateError.message)
        }
      })
      updated += 1
      continue
    }

    // The same item twice in the feed only gets one row.
    if (insertedItemIds.has(item.website_item_id)) continue
    insertedItemIds.add(item.website_item_id)

    const { data, error } = await admin
      .from("marketing_entities")
      .insert(
        buildArrivalInsertRow({
          entityId: input.entityId,
          incoming,
          syncedAt: now,
          intakeCaptionDefault,
        }) as never
      )
      .select("id, website_item_id, title")
      .single()

    if (error) {
      throw new Error(error.message)
    }

    imported += 1
    if (data) inserted.push(data)
  }

  // Save changed rows several at a time.
  await runWithConcurrency(updates, ARRIVAL_UPDATE_CONCURRENCY)

  try {
    const { syncDailyQueueFromIntake } = await import("@/lib/today/daily-queue")
    await syncDailyQueueFromIntake(supabase, input.entityId)
  } catch (queueError) {
    console.warn("[pull-new-arrivals] daily_queue sync skipped:", queueError)
  }

  await supabase.from("activity_logs").insert({
    entity_id: input.entityId,
    user_id: input.actorUserId,
    action: "pulled_new_arrivals",
    details: {
      imported,
      updated,
      skipped,
      pruned,
      marked_unavailable: pruned,
      feed_url: usedFeed,
      intake_mode: intakeMode,
      item_ids: inserted.map((row) => row.id),
    },
  })

  return {
    imported,
    updated,
    skipped,
    pruned,
    feedUrl: usedFeed,
    items: inserted,
  }
}
