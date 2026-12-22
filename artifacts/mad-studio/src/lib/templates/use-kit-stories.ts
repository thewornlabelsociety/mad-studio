"use client"

import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { toPng } from "html-to-image"
import { toast } from "sonner"

import { storyExportFilter } from "@/components/marketing/story-canvas"
import { completeStepsFor } from "@/lib/planner/campaign-progress"
import { storyFontCss } from "@/lib/media/story-fonts"
import { NO_ADJUST, type LayerAdjust } from "@/components/templates/adjustable-layer"
import {
  detectItemTraits,
  pickStoryBackground,
  resolveStoryKit,
  type Rgb,
  type StoryBackground,
  type StoryItemTrait,
} from "@/lib/brands/story-kit"
import { resolveVisualPresets } from "@/lib/brands/visual-presets"
import type { VisualPresets } from "@/lib/entities/dna-schema"
import { currentVibeLabel } from "@/lib/inventory/listing-vibe"
import { pieceType, shortPrice } from "@/lib/templates/story-card-style"
import type { WlsProductSelection } from "@/lib/inventory/wls-product-eligibility"
import { requestCutout } from "@/lib/media/request-cutout"
import { pullNewArrivalsForEntityClient } from "@/lib/studio/pull-new-arrivals-client"
import { hasSeeThroughBackground, sampleItemColour, seeThroughBackground } from "@/lib/media/sample-item-colour"
import { formatCanvasSizeTagLabel } from "@/lib/studio/canvas-size-tag-label"
import { proxiedImageUrl } from "@/lib/studio/final-artwork"
import { formatWlsNzdPrice } from "@/lib/templates/format-wls-nzd-price"
import { buildWlsDailyStoryCanvasModel } from "@/lib/templates/wls-daily-story"
import { useRememberedState } from "@/lib/use-remembered-state"

/** The words a new-arrival Story can show; each can be ticked off per Story. */
export type StoryField = "tag" | "vibe" | "designer" | "category" | "size" | "price"

export const STORY_FIELDS: Array<{ id: StoryField; label: string }> = [
  { id: "tag", label: "New in" },
  { id: "vibe", label: "Vibe" },
  { id: "designer", label: "Brand" },
  { id: "category", label: "Sub category" },
  { id: "size", label: "Size" },
  { id: "price", label: "Price" },
]

export type StoryEdits = {
  vibe?: string
  /** Replaces the brand line, e.g. "No tag" becomes a short title. */
  designer?: string
  sizeLabel?: string
  /** Replaces the sub category from the title, e.g. "Leather Jacket". */
  category?: string
  /** Fields ticked off this Story. Missing means shown. */
  hidden?: Partial<Record<StoryField, boolean>>
  /** A fabric pill, e.g. LEATHER; none until picked. */
  fabric?: string | null
  backgroundId?: string
  /** Hand placement of the cutout. */
  subject?: LayerAdjust
  useCutout?: boolean
}

/** The words a Story card draws, with ticked-off fields left out. */
export function storyCardWords(story: KitStory): {
  tag: string | null
  vibe: string | null
  designer: string | null
  sizeLabel: string | null
  categoryLabel: string | null
  priceLabel: string | null
  fabricLabel: string | null
} {
  return {
    tag: story.show.tag ? "New in" : null,
    vibe: story.show.vibe && story.vibe.trim() ? story.vibe : null,
    designer: story.show.designer && story.designer.trim() ? story.designer : null,
    sizeLabel: story.show.size ? story.sizeLabel : null,
    // Shown when Card style switches them on.
    categoryLabel: story.show.category && story.category.trim() ? story.category : null,
    priceLabel: story.show.price ? shortPrice(story.priceLabel) : null,
    fabricLabel: story.edits.fabric?.trim() || null,
  }
}

/** Everything one new arrival Story needs to render and be edited. */
export type KitStory = {
  row: WlsProductSelection
  background: StoryBackground
  autoBackground: StoryBackground
  /** Traits that picked the automatic background; empty when it rotated. */
  matched: StoryItemTrait[]
  /** Everything read from the listing and photo colour, for matching a whole set. */
  traits: StoryItemTrait[]
  vibe: string
  vibeFromShop: boolean
  designer: string
  /** The brand line from the shop, before any edit. */
  shopDesigner: string
  /** The kind of piece, e.g. MAXI SKIRT. */
  category: string
  /** The kind of piece from the shop title, before any edit. */
  shopCategory: string
  sizeLabel: string | null
  shopSizeLabel: string | null
  /** Which words go on the card. */
  show: Record<StoryField, boolean>
  priceLabel: string
  sourceImage: string | null
  cutoutUrl: string | null
  useCutout: boolean
  /** Proxied, same-origin image for the canvas. */
  imageUrl: string | null
  subject: LayerAdjust
  edits: StoryEdits
}

function itemText(row: WlsProductSelection): string {
  return [row.title, row.brand, row.description].filter(Boolean).join(" ")
}

/** The shop's vibe label, else the product type from the title. */
export function defaultStoryVibe(row: WlsProductSelection): string {
  const vibe = row.vibe?.trim()
  if (vibe) return vibe
  const brand = row.brand?.trim()
  const withoutBrand = (
    brand
      ? row.title.replace(
          new RegExp(brand.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "ig"),
          " "
        )
      : row.title
  )
    .replace(/\b(in|by|from|with|size|sz)\b.*$/i, " ")
    .replace(/[^\p{L}\p{N}' ]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
  return withoutBrand.split(" ").slice(0, 3).join(" ") || "New in"
}

function firstImage(row: WlsProductSelection): string | null {
  return row.sourceImageUrls.find((url) => /^https?:\/\//i.test(url)) ?? null
}

const WEBSITE_CHECK_MS = 10 * 60 * 1000
const lastWebsiteCheck = new Map<string, number>()

async function saveStoryState(body: {
  entityId: string
  marketingEntityId: string
  shared?: boolean
  inSet?: boolean
  cutoutUrl?: string
}): Promise<{ sharedAt: string | null }> {
  const res = await fetch("/api/templates/wls-daily-story/story-state", {
    method: "POST",
    credentials: "same-origin",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  })
  const data = (await res.json().catch(() => ({}))) as {
    sharedAt?: string | null
    error?: string
  }
  if (!res.ok) throw new Error(data.error || "Couldn't save the Story.")
  return { sharedAt: data.sharedAt ?? null }
}

/**
 * Stamp pieces as out in today's daily Story set (or clear the stamp), so the
 * next day's set moves on to new pieces. Returns how many failed.
 */
export async function markInStorySet(entityId: string, ids: string[], inSet: boolean): Promise<number> {
  const results = await Promise.allSettled(
    ids.map((marketingEntityId) => saveStoryState({ entityId, marketingEntityId, inSet }))
  )
  return results.filter((result) => result.status === "rejected").length
}

/**
 * New arrival Stories for one brand: loads the products, cuts each one out
 * once (and saves it), reads its colour, and picks its kit background.
 * `cutoutIds` are cut out in order, one at a time.
 */
/** The kit with the colours switched off for this story set left out (never empty). */
export function setColoursKit<T extends { id: string }>(kit: T[], off: string[]): T[] {
  const on = kit.filter((bg) => !off.includes(bg.id))
  return on.length > 0 ? on : kit
}

export function useKitStories(input: {
  entityId: string
  entityName: string
  industry: string | null
  brandIdentity: { visual_presets?: VisualPresets | null } | null
  isWornLabel: boolean
  cutoutIds: string[]
}) {
  const { entityId, entityName, industry, brandIdentity, isWornLabel, cutoutIds } = input
  const [eligible, setEligible] = useState<WlsProductSelection[]>([])
  const [excludedCount, setExcludedCount] = useState(0)
  const [loading, setLoading] = useState(false)
  const [loaded, setLoaded] = useState(false)
  const [cutouts, setCutouts] = useState<Record<string, string>>({})
  const [cutoutFailed, setCutoutFailed] = useState<Record<string, true>>({})
  const [cuttingId, setCuttingId] = useState<string | null>(null)
  const [colours, setColours] = useState<Record<string, Rgb | null>>({})
  // Vibe, background and placement edits per item, kept across visits.
  const [edits, setEdits] = useRememberedState<Record<string, StoryEdits>>(`mad.storyEdits.${entityId}`, {})
  // The last On the card choices carry to every item you haven't set yourself.
  const [lastHidden, setLastHidden] = useRememberedState<Partial<Record<StoryField, boolean>>>(
    `mad.storyFieldsLast.${entityId}`,
    {}
  )
  const [sharedAt, setSharedAt] = useState<Record<string, string | null>>({})
  const sampling = useRef(new Set<string>())

  const fullKit = useMemo(() => {
    const presets = resolveVisualPresets({
      brandName: entityName,
      industry,
      brandIdentity: brandIdentity as never,
    })
    return resolveStoryKit({ presets, isWornLabel })
  }, [entityName, industry, brandIdentity, isWornLabel])
  // Colours left out of the story set (e.g. no mint this week), kept across visits.
  const [offColours, setOffColours] = useRememberedState<string[]>(`mad.storySetOff.${entityId}`, [])
  const kit = useMemo(() => setColoursKit(fullKit, offColours), [fullKit, offColours])
  const toggleSetColour = useCallback(
    (id: string) =>
      setOffColours((current) => {
        if (current.includes(id)) return current.filter((row) => row !== id)
        // Keep at least one colour in the set.
        const stillOn = fullKit.filter((bg) => bg.id !== id && !current.includes(bg.id))
        return stillOn.length > 0 ? [...current, id] : current
      }),
    [fullKit, setOffColours]
  )

  const reload = useCallback(async () => {
    setLoading(true)
    try {
      const res = await fetch(
        `/api/templates/wls-daily-story/eligible?entityId=${encodeURIComponent(entityId)}`,
        { credentials: "same-origin" }
      )
      const data = (await res.json().catch(() => ({}))) as {
        eligible?: WlsProductSelection[]
        excluded?: unknown[]
        error?: string
      }
      if (!res.ok) throw new Error(data.error || "Couldn't load new arrivals.")
      const list = data.eligible ?? []
      setEligible(list)
      setExcludedCount(Array.isArray(data.excluded) ? data.excluded.length : 0)
      setCutouts((current) => {
        const next = { ...current }
        for (const row of list) {
          if (!next[row.marketingEntityId] && row.cutoutUrl) {
            next[row.marketingEntityId] = row.cutoutUrl
          }
        }
        return next
      })
      setSharedAt((current) => {
        const next = { ...current }
        for (const row of list) {
          next[row.marketingEntityId] = row.usage.storySharedAt ?? null
        }
        return next
      })
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Couldn't load new arrivals.")
    } finally {
      setLoading(false)
      setLoaded(true)
    }
  }, [entityId])

  useEffect(() => {
    if (!isWornLabel) return
    let cancelled = false
    void (async () => {
      await reload()
      // Then check the shop, so pieces that have sold drop off on refresh.
      // Quiet, and at most every 10 minutes per brand.
      const last = lastWebsiteCheck.get(entityId) ?? 0
      if (Date.now() - last < WEBSITE_CHECK_MS) return
      lastWebsiteCheck.set(entityId, Date.now())
      try {
        await pullNewArrivalsForEntityClient(entityId)
        if (!cancelled) await reload()
      } catch {
        // A failed check leaves the list as it was.
      }
    })()
    return () => {
      cancelled = true
    }
  }, [isWornLabel, reload, entityId])

  // Cut out the requested products one at a time; keep each cutout on the item.
  const cutoutKey = cutoutIds.join(",")
  useEffect(() => {
    if (cuttingId) return
    const next = eligible.find(
      (row) =>
        cutoutIds.includes(row.marketingEntityId) &&
        !cutouts[row.marketingEntityId] &&
        !cutoutFailed[row.marketingEntityId] &&
        firstImage(row)
    )
    if (!next) return
    const id = next.marketingEntityId
    setCuttingId(id)
    void (async () => {
      try {
        const url = await requestCutout({ imageUrl: firstImage(next)!, entityId, itemId: id })
        setCutouts((current) => ({ ...current, [id]: url }))
        void saveStoryState({ entityId, marketingEntityId: id, cutoutUrl: url }).catch(() => {
          /* the cutout still shows; it just isn't remembered */
        })
      } catch {
        setCutoutFailed((current) => ({ ...current, [id]: true }))
      } finally {
        setCuttingId(null)
      }
    })()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cutoutKey, eligible, cutouts, cutoutFailed, cuttingId, entityId])

  // Check each saved cutout we made. One for a shop photo that was already
  // see-through (Photoroom): switch back to the original, the better image.
  // One that still has its background (an older server cut that didn't
  // work): drop it, so the piece is cut out again.
  const checkedOriginals = useRef(new Set<string>())
  useEffect(() => {
    for (const row of eligible) {
      const id = row.marketingEntityId
      const saved = cutouts[id]
      const source = firstImage(row)
      if (!saved || !source || saved === source || !saved.includes("/cutouts/")) continue
      if (checkedOriginals.current.has(id)) continue
      checkedOriginals.current.add(id)
      const priority = cutoutIds.includes(id)
      void Promise.all([
        hasSeeThroughBackground(proxiedImageUrl(source, entityId), { priority }),
        seeThroughBackground(proxiedImageUrl(saved, entityId), { priority }),
      ]).then(([clear, savedIsCut]) => {
        if (!clear) {
          // Keep it if it's cut out, or if it couldn't be checked.
          if (savedIsCut !== false) return
          setCutouts((current) => {
            if (current[id] !== saved) return current
            const next = { ...current }
            delete next[id]
            return next
          })
          setColours((current) => {
            const next = { ...current }
            delete next[id]
            return next
          })
          sampling.current.delete(id)
          return
        }
        setCutouts((current) => ({ ...current, [id]: source }))
        setColours((current) => {
          const next = { ...current }
          delete next[id]
          return next
        })
        sampling.current.delete(id)
        void saveStoryState({ entityId, marketingEntityId: id, cutoutUrl: source }).catch(() => {
          /* still shown; just not remembered */
        })
      })
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [eligible, cutouts, entityId, cutoutKey])

  // Read each cut-out item's colour for background matching.
  useEffect(() => {
    for (const row of eligible) {
      const id = row.marketingEntityId
      const image = cutouts[id] ?? (cutoutFailed[id] ? firstImage(row) : null)
      if (!image || id in colours || sampling.current.has(id)) continue
      sampling.current.add(id)
      void sampleItemColour(proxiedImageUrl(image, entityId), {
        priority: cutoutIds.includes(id),
      }).then((rgb) => {
        setColours((current) => ({ ...current, [id]: rgb }))
      })
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [eligible, cutouts, cutoutFailed, colours, entityId, cutoutKey])

  const stories = useMemo(() => {
    const out = new Map<string, KitStory>()
    let previousId: string | null = null
    for (const row of eligible) {
      const id = row.marketingEntityId
      const rowEdits = edits[id] ?? {}
      const hidden = rowEdits.hidden ?? lastHidden
      const traits = detectItemTraits({ text: itemText(row), colour: colours[id] ?? null })
      const pick = pickStoryBackground({ kit, traits, previousId })
      const background = kit.find((bg) => bg.id === rowEdits.backgroundId) ?? pick.background
      previousId = background.id

      const sourceImage = firstImage(row)
      const cutoutUrl = cutouts[id] ?? null
      const useCutout = rowEdits.useCutout ?? true
      const shown = useCutout && cutoutUrl ? cutoutUrl : sourceImage
      const model = buildWlsDailyStoryCanvasModel({
        selection: row,
        brandName: entityName,
        imageUrl: shown ?? "",
      })
      const shopSize = model.sizeLabel ? formatCanvasSizeTagLabel(model.sizeLabel) : null
      out.set(id, {
        row,
        background,
        autoBackground: pick.background,
        matched: pick.matched,
        traits,
        // Saved edits may hold an old vibe name; show the current one.
        vibe:
          rowEdits.vibe != null
            ? (currentVibeLabel(rowEdits.vibe) ?? rowEdits.vibe)
            : defaultStoryVibe(row),
        vibeFromShop: Boolean(row.vibe?.trim()),
        designer: rowEdits.designer?.trim() || model.designer,
        shopDesigner: model.designer,
        category: rowEdits.category?.trim() || pieceType(row.title, row.brand) || "",
        shopCategory: pieceType(row.title, row.brand) ?? "",
        sizeLabel: rowEdits.sizeLabel?.trim() || shopSize,
        shopSizeLabel: shopSize,
        show: {
          tag: !hidden.tag,
          vibe: !hidden.vibe,
          designer: !hidden.designer,
          category: !hidden.category,
          size: !hidden.size,
          price: !hidden.price,
        },
        priceLabel: formatWlsNzdPrice(row),
        sourceImage,
        cutoutUrl,
        useCutout,
        imageUrl: shown ? proxiedImageUrl(shown, entityId) : null,
        subject: rowEdits.subject ?? NO_ADJUST,
        edits: rowEdits,
      })
    }
    return out
  }, [eligible, edits, lastHidden, kit, colours, cutouts, entityName, entityId])

  const patch = useCallback((id: string, next: StoryEdits) => {
    setEdits((current) => ({ ...current, [id]: { ...current[id], ...next } }))
    // Ticking a line on or off also sets it for the next items.
    if (next.hidden) setLastHidden(next.hidden)
  }, [setEdits, setLastHidden])

  const retryCutout = useCallback((id: string) => {
    setCutoutFailed((current) => {
      const next = { ...current }
      delete next[id]
      return next
    })
  }, [])

  const markShared = useCallback(
    async (id: string, shared: boolean) => {
      const previous = sharedAt[id] ?? null
      setSharedAt((current) => ({ ...current, [id]: shared ? new Date().toISOString() : null }))
      try {
        const result = await saveStoryState({ entityId, marketingEntityId: id, shared })
        setSharedAt((current) => ({ ...current, [id]: result.sharedAt }))
        if (shared) void completeStepsFor(entityId, "stories")
      } catch (error) {
        setSharedAt((current) => ({ ...current, [id]: previous }))
        toast.error(error instanceof Error ? error.message : "Couldn't save that.")
      }
    },
    [entityId, sharedAt]
  )

  return {
    kit,
    fullKit,
    offColours,
    toggleSetColour,
    eligible,
    excludedCount,
    loading,
    loaded,
    reload,
    stories,
    patch,
    cuttingId,
    cutoutFailed,
    retryCutout,
    sharedAt,
    markShared,
  }
}

/** Bake a rendered Story node to a 1080-wide PNG (link-sticker guide left out). */
export async function bakeStoryPng(node: HTMLElement): Promise<{ dataUrl: string; blob: Blob }> {
  const dataUrl = await toPng(node, {
    // Proxied images differ only by query string; without this they all share one cache entry.
    includeQueryParams: true,
    // Only the fonts this Story uses; embedding every web font made each save take seconds.
    fontEmbedCSS: await storyFontCss(node),
    filter: storyExportFilter,
    pixelRatio: 1080 / Math.max(node.offsetWidth, 1),
    width: node.offsetWidth,
    height: node.offsetHeight,
  })
  const blob = await (await fetch(dataUrl)).blob()
  return { dataUrl, blob }
}

const warmed = new Set<string>()

/**
 * Fetch a Story's photos and fonts ahead of saving, so Save doesn't wait on them.
 * The photo on screen isn't reused by the export; this fills the cache it reads.
 */
export function warmStoryNode(node: HTMLElement): void {
  void storyFontCss(node).catch(() => undefined)
  for (const image of Array.from(node.querySelectorAll("img"))) {
    const src = image.currentSrc || image.src
    if (!src || src.startsWith("data:") || warmed.has(src)) continue
    warmed.add(src)
    void fetch(src, { priority: "low" } as RequestInit)
      .then((response) => response.blob())
      .catch(() => warmed.delete(src))
  }
}

/** True on a phone or tablet (touch screen), where the share sheet beats a download. */
export function onTouchDevice(): boolean {
  return typeof window !== "undefined" && Boolean(window.matchMedia?.("(pointer: coarse)").matches)
}

/** Download several images, a moment apart so the browser keeps them all. */
export async function downloadImages(rows: Array<{ dataUrl: string; filename: string }>): Promise<void> {
  for (const [index, row] of rows.entries()) {
    if (index > 0) await new Promise((resolve) => window.setTimeout(resolve, 300))
    const anchor = document.createElement("a")
    anchor.href = row.dataUrl
    anchor.download = row.filename
    anchor.click()
  }
}

/** Phones refuse a share of more than 10 files ("Permission denied"), or very large ones. */
const MAX_SHARE_FILES = 10
const MAX_SHARE_BYTES = 40 * 1024 * 1024

/** Split files into groups the share sheet will take: up to 10, and not too big together. */
export function shareBatches<T extends { size: number }>(files: T[]): T[][] {
  const out: T[][] = []
  let batch: T[] = []
  let bytes = 0
  for (const file of files) {
    if (batch.length > 0 && (batch.length >= MAX_SHARE_FILES || bytes + file.size > MAX_SHARE_BYTES)) {
      out.push(batch)
      batch = []
      bytes = 0
    }
    batch.push(file)
    bytes += file.size
  }
  if (batch.length > 0) out.push(batch)
  return out
}

function isDomError(error: unknown, name: string): boolean {
  return error instanceof DOMException && error.name === name
}

/**
 * Open the phone's share sheet (Save Image, Save to Files › Dropbox, Instagram).
 * More than 10 Stories go in groups of up to 10, one share sheet per group.
 * Phones only allow a share straight after a tap, and building Stories can
 * take longer than that; then a Save button appears so the next tap opens it.
 */
export async function shareStoryFiles(
  files: File[],
  onShared?: () => void
): Promise<"shared" | "cancelled" | "waiting-for-tap"> {
  const batches = shareBatches(files)
  if (batches.length === 0) return "cancelled"

  let next = 0
  try {
    await navigator.share({ files: batches[0] })
    next = 1
  } catch (error) {
    if (isDomError(error, "AbortError")) return "cancelled"
    if (!isDomError(error, "NotAllowedError")) throw error
  }
  if (next >= batches.length) {
    onShared?.()
    return "shared"
  }

  const promptFor = (index: number) => {
    const batch = batches[index]
    const many = batches.length > 1
    toast(
      many
        ? `Stories ${batches.slice(0, index).reduce((sum, b) => sum + b.length, 0) + 1}–${batches
            .slice(0, index + 1)
            .reduce((sum, b) => sum + b.length, 0)} of ${files.length} are ready`
        : batch.length === 1
          ? "Your Story is ready"
          : `${batch.length} Stories are ready`,
      {
        description: many
          ? `Phones save up to 10 at a time. Tap Save, then Save Image (Photos) or Save to Files (Dropbox). Group ${index + 1} of ${batches.length}.`
          : "Tap Save, then Save Image (Photos) or Save to Files (Dropbox).",
        duration: Infinity,
        action: {
          label: many ? `Save ${index + 1} of ${batches.length}` : "Save",
          onClick: () =>
            void navigator
              .share({ files: batch })
              .then(() => {
                if (index + 1 < batches.length) promptFor(index + 1)
                else onShared?.()
              })
              .catch((error: unknown) => {
                if (isDomError(error, "AbortError")) return
                toast.error(error instanceof Error ? error.message : "Couldn't open the share sheet.")
              }),
        },
      }
    )
  }
  promptFor(next)
  return "waiting-for-tap"
}

/** Phone: open the share sheet (Instagram, Photos). Computer: always download. */
export async function shareOrDownloadStory(
  input: {
    dataUrl: string
    blob: Blob
    filename: string
  },
  onShared?: () => void
): Promise<"shared" | "downloaded" | "cancelled" | "waiting-for-tap"> {
  const file = new File([input.blob], input.filename, { type: "image/png" })
  if (onTouchDevice() && navigator.canShare?.({ files: [file] })) {
    return shareStoryFiles([file], onShared)
  }
  const anchor = document.createElement("a")
  anchor.href = input.dataUrl
  anchor.download = input.filename
  anchor.click()
  return "downloaded"
}

export async function copyStoryLink(url: string | null): Promise<void> {
  if (!url) {
    toast.error("This product has no shop link.")
    return
  }
  try {
    await navigator.clipboard.writeText(url)
    toast.success("Shop link copied. Paste it into a link sticker on the Story.")
  } catch {
    toast.error("Couldn't copy the link.")
  }
}
