"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { Link, useLocation } from "wouter"
import {
  Check,
  Copy,
  Download,
  CalendarClock,
  Loader2,
  Move,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Scissors,
  Share2,
  Sparkles,
  Wand2,
  X,
} from "lucide-react"
import { toast } from "sonner"

import { isAdjusted } from "@/components/templates/adjustable-layer"
import { FabricPicker, listingFabric, StoryCardStyleMenu } from "@/components/templates/card-style-controls"
import { KitStoryCanvas } from "@/components/templates/kit-story-canvas"
import { Button } from "@/components/ui/button"
import type { VisualPresets } from "@/lib/entities/dna-schema"
import { storyTraitLabel } from "@/lib/brands/story-kit"
import { formatSizeForText } from "@/lib/studio/canvas-size-tag-label"
import { proxiedImageUrl, uploadRenderedPng } from "@/lib/studio/final-artwork"
import {
  isWornLabelFashionEntity,
  WLS_DAILY_STORY_TEMPLATE_NAME,
  assertWlsDailyStoryRenderable,
} from "@/lib/templates/wls-daily-story"
import type { EntityTemplateInstance } from "@/lib/templates/template-schema"
import { buildWlsDailyStoryStudioHandoffHref } from "@/lib/templates/template-handoff"
import {
  bakeStoryPng,
  copyStoryLink,
  shareOrDownloadStory,
  STORY_FIELDS,
  type StoryField,
  storyCardWords,
  useKitStories,
} from "@/lib/templates/use-kit-stories"
import {
  WLS_DAILY_STORY_STUDIO_MAX_FRAMES,
} from "@/lib/templates/wls-daily-story-studio-seed"
import { useStoryCardStyle, type CardField } from "@/lib/templates/story-card-style"
import { cn } from "@/lib/utils"

type Props = {
  entityId: string
  entityName: string
  industry?: string | null
  brandIdentity?: { visual_presets?: VisualPresets | null } | null
  /** Open on this product (from the Today Story feed). */
  initialItemId?: string | null
}

type TemplateState = {
  instance: EntityTemplateInstance
  versionId: string | null
  created: boolean
}

/** Which Card style switch also controls each per-Story line. */
const STORY_FIELD_STYLE: Partial<Record<StoryField, CardField>> = {
  designer: "brand",
  category: "category",
  vibe: "vibe",
  size: "size",
  price: "price",
}

export function WlsDailyStoryWorkspace({
  entityId,
  entityName,
  industry = null,
  brandIdentity = null,
  initialItemId = null,
}: Props) {
  const canvasRef = useRef<HTMLDivElement>(null)
  // The Themed edit card look, shared by every Story screen.
  const [cardStyle, setCardStyle] = useStoryCardStyle(entityId)
  const [template, setTemplate] = useState<TemplateState | null>(null)
  const [selectedId, setSelectedId] = useState<string | null>(initialItemId)
  const [studioPickIds, setStudioPickIds] = useState<string[]>([])
  const [busy, setBusy] = useState<string | null>(null)
  const [failure, setFailure] = useState<string | null>(null)
  const [subjectSelected, setSubjectSelected] = useState(false)
  const [, navigate] = useLocation()

  const isWls = isWornLabelFashionEntity({ name: entityName, industry })

  const {
    kit,
    fullKit,
    offColours,
    toggleSetColour,
    eligible,
    excludedCount,
    loading,
    reload,
    stories,
    patch,
    cuttingId,
    cutoutFailed,
    retryCutout,
  } = useKitStories({
    entityId,
    entityName,
    industry,
    brandIdentity,
    isWornLabel: isWls,
    cutoutIds: selectedId ? [selectedId] : [],
  })

  // Keep a valid selection as the list loads or changes.
  useEffect(() => {
    if (eligible.length === 0) return
    if (selectedId && eligible.some((row) => row.marketingEntityId === selectedId)) return
    setSelectedId(eligible[0].marketingEntityId)
  }, [eligible, selectedId])

  useEffect(() => {
    setFailure(null)
    setSubjectSelected(false)
  }, [selectedId])

  const story = selectedId ? stories.get(selectedId) ?? null : null
  const selected = story?.row ?? null

  function toggleStudioPick(marketingEntityId: string) {
    setStudioPickIds((current) => {
      if (current.includes(marketingEntityId)) {
        return current.filter((id) => id !== marketingEntityId)
      }
      if (current.length >= WLS_DAILY_STORY_STUDIO_MAX_FRAMES) {
        toast.error(
          `Select up to ${WLS_DAILY_STORY_STUDIO_MAX_FRAMES} products for one Story sequence.`
        )
        return current
      }
      return [...current, marketingEntityId]
    })
  }

  const studioHandoffHref =
    template && studioPickIds.length > 0
      ? buildWlsDailyStoryStudioHandoffHref({
          entityId,
          templateInstanceId: template.instance.id,
          marketingEntityIds: studioPickIds,
          templateVersion: template.instance.version,
          formulaHookId: template.instance.formula_hook_id ?? null,
        })
      : null

  /** Finds (or first time, creates) the brand's Story template. */
  const fetchTemplate = useCallback(async (): Promise<{ state: TemplateState; message?: string }> => {
    const res = await fetch("/api/templates/wls-daily-story/ensure", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ entityId }),
    })
    const data = (await res.json().catch(() => ({}))) as {
      instance?: EntityTemplateInstance
      latestVersion?: { id?: string } | null
      created?: boolean
      error?: string
      message?: string
    }
    if (!res.ok || !data.instance) {
      throw new Error(data.error || "Could not set up template.")
    }
    const state: TemplateState = {
      instance: data.instance,
      versionId: data.latestVersion?.id ?? null,
      created: Boolean(data.created),
    }
    setTemplate(state)
    return { state, message: data.message }
  }, [entityId])

  const ensureTemplate = useCallback(async () => {
    setBusy("ensure")
    setFailure(null)
    try {
      const { message } = await fetchTemplate()
      toast.success(message || "Template ready.")
      await reload()
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Setup failed.")
    } finally {
      setBusy(null)
    }
  }, [fetchTemplate, reload])

  function gateOk(): boolean {
    if (!selected) return false
    const gate = assertWlsDailyStoryRenderable({
      selection: selected,
      entityId,
      brandName: entityName,
      industry,
    })
    if (!gate.ok) {
      setFailure(gate.detail)
      toast.error(gate.detail)
      return false
    }
    return true
  }

  async function onSaveImage() {
    const node = canvasRef.current
    if (!selected || !node || !gateOk()) return
    setBusy("download")
    try {
      const baked = await bakeStoryPng(node)
      const result = await shareOrDownloadStory({
        ...baked,
        filename: `wls-story-${selected.websiteItemId}.png`,
      })
      if (result === "downloaded") toast.success("Story saved as a 1080×1920 image.")
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Couldn't save the image.")
    } finally {
      setBusy(null)
    }
  }

  async function onSaveDraft() {
    const node = canvasRef.current
    if (!selected || !node || !story?.sourceImage || !gateOk()) return
    setBusy("save")
    setFailure(null)
    try {
      // Set the template up on the way if this visit hasn't yet.
      const ready = template ?? (await fetchTemplate()).state
      const { blob } = await bakeStoryPng(node)
      const renderedUrl = await uploadRenderedPng(blob, entityId)
      const res = await fetch("/api/templates/wls-daily-story/save-draft", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          entityId,
          marketingEntityId: selected.marketingEntityId,
          templateInstanceId: ready.instance.id,
          templateVersionId: ready.versionId,
          sourceImageUrl: story.sourceImage,
          renderedUrl,
        }),
      })
      const data = (await res.json().catch(() => ({}))) as {
        error?: string
        message?: string
      }
      if (!res.ok) throw new Error(data.error || "Save failed.")
      toast.success(data.message || "Draft saved for approval.")
      await reload()
    } catch (error) {
      const message = error instanceof Error ? error.message : "Save failed."
      setFailure(message)
      toast.error(message)
    } finally {
      setBusy(null)
    }
  }

  /**
   * Scheduling happens in Create Studio (Review & schedule). Send the ticked
   * pieces, or this one when none are ticked, there as one Story sequence.
   */
  async function onSchedule() {
    const ids = studioPickIds.length > 0 ? studioPickIds : selectedId ? [selectedId] : []
    if (ids.length === 0) return
    setBusy("schedule")
    try {
      const ready = template ?? (await fetchTemplate()).state
      navigate(
        buildWlsDailyStoryStudioHandoffHref({
          entityId,
          templateInstanceId: ready.instance.id,
          marketingEntityIds: ids,
          templateVersion: ready.instance.version,
          formulaHookId: ready.instance.formula_hook_id ?? null,
        })
      )
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Couldn't open scheduling.")
    } finally {
      setBusy(null)
    }
  }

  if (!isWls) {
    return (
      <div className="border-2 border-mad-black bg-white p-6 font-typewriter text-sm">
        New arrival Stories are only for Worn Label Society. Switch brand in the
        top bar.
      </div>
    )
  }

  const matchedNote = !story
    ? ""
    : story.edits.backgroundId && story.edits.backgroundId !== story.autoBackground.id
      ? "Your pick"
      : story.matched.length
        ? `Matched: ${story.matched.map(storyTraitLabel).join(", ")}`
        : "No colour match, so it rotated"
  const cutting = Boolean(selectedId && cuttingId === selectedId)

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto">
      <header className="flex flex-wrap items-end justify-between gap-3 border-b-2 border-mad-black pb-3">
        <div>
          <p className="font-typewriter text-[10px] uppercase tracking-widest text-mad-black/60">
            Instagram &amp; Facebook Story · 1080×1920
          </p>
          <h1 className="brand-typewriter text-xl">{WLS_DAILY_STORY_TEMPLATE_NAME}</h1>
          <p className="mt-1 max-w-xl text-sm text-mad-black/70">
            Each new arrival is cut out and placed on the background that suits
            it. Check the words, save the image, then add the shop link as a
            sticker on your phone.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="outline"
            className="border-2 border-mad-black"
            disabled={busy != null}
            onClick={() => void ensureTemplate()}
            title="Register this Story template for drafts"
          >
            {busy === "ensure" ? (
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            ) : (
              <Sparkles className="mr-2 h-4 w-4" />
            )}
            {template ? "Refresh template" : "Set up template"}
          </Button>
          {story ? (
            <StoryCardStyleMenu style={cardStyle} onChange={setCardStyle} background={story.background} className="size-9" />
          ) : null}
          <Button
            type="button"
            variant="outline"
            className="border-2 border-mad-black"
            disabled={loading}
            onClick={() => void reload()}
            title="Load the newest arrivals from the shop"
          >
            {loading ? (
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            ) : (
              <RefreshCw className="mr-2 h-4 w-4" />
            )}
            Reload products
          </Button>
        </div>
      </header>

      <div className="grid shrink-0 grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,300px)_300px] lg:items-start">
        <section className="flex flex-col items-center gap-3">
          <div className="relative w-full max-w-[300px] overflow-hidden rounded-lg shadow-lg">
            {story && story.imageUrl ? (
              <KitStoryCanvas
                ref={canvasRef}
                background={story.background}
                brandName={entityName}
                {...storyCardWords(story)}
                cardStyle={cardStyle}
                imageUrl={story.imageUrl}
                subject={story.subject}
                onSubjectChange={(next) => selectedId && patch(selectedId, { subject: next })}
                subjectSelected={subjectSelected}
                onSubjectSelect={setSubjectSelected}
              />
            ) : (
              <div
                className="flex aspect-[9/16] items-center justify-center p-6 text-center font-typewriter text-xs uppercase"
                style={{ background: kit[0].color, color: kit[0].text_color }}
              >
                {loading ? "Loading new arrivals…" : "Pick a new arrival"}
              </div>
            )}
            {cutting ? (
              <div className="absolute inset-x-0 bottom-0 flex items-center justify-center gap-2 bg-black/60 py-2 text-xs text-white">
                <Scissors className="size-3.5" aria-hidden /> Cutting out…
              </div>
            ) : null}
          </div>
          {failure ? (
            <p className="max-w-sm border-2 border-red-700 bg-red-50 px-3 py-2 text-sm text-red-900">
              {failure}
            </p>
          ) : null}
        </section>

        <section className="flex flex-col gap-5" aria-label="Edit this Story">
          <div className="grid gap-2">
            <div className="flex items-baseline justify-between gap-2">
              <h2 className="font-typewriter text-xs uppercase tracking-widest">Colours in this set</h2>
              <span className="text-[11px] text-mad-black/55">
                {offColours.length > 0 ? `${kit.length} of ${fullKit.length} on` : "Tap a colour to leave it out"}
              </span>
            </div>
            <div className="flex flex-wrap gap-2" role="group" aria-label="Colours the set can use">
              {fullKit.map((bg) => {
                const on = !offColours.includes(bg.id)
                return (
                  <button
                    key={bg.id}
                    type="button"
                    onClick={() => toggleSetColour(bg.id)}
                    aria-pressed={on}
                    title={on ? `${bg.name}: on` : `${bg.name}: left out`}
                    className={cn(
                      "flex items-center gap-1.5 rounded-full border py-1 pl-1 pr-2.5 text-xs transition",
                      on ? "border-mad-black/40 bg-white" : "border-dashed border-mad-black/30 bg-transparent text-mad-black/45"
                    )}
                  >
                    <span
                      className={cn("relative size-5 rounded-full border border-black/15", !on && "opacity-35")}
                      style={{ background: bg.color }}
                      aria-hidden
                    >
                      {!on ? <X className="absolute inset-0 m-auto size-3 text-mad-black" /> : null}
                    </span>
                    {bg.name}
                  </button>
                )
              })}
            </div>
          </div>

          <div className="grid gap-2">
            <div className="flex items-baseline justify-between gap-2">
              <h2 className="font-typewriter text-xs uppercase tracking-widest">Background</h2>
              <span className="text-[11px] text-mad-black/55">{matchedNote}</span>
            </div>
            <div className="flex flex-wrap gap-2">
              {kit.map((bg) => {
                const active = bg.id === story?.background.id
                return (
                  <button
                    key={bg.id}
                    type="button"
                    disabled={!story}
                    onClick={() => selectedId && patch(selectedId, { backgroundId: bg.id })}
                    title={bg.name}
                    aria-label={`Use ${bg.name}`}
                    aria-pressed={active}
                    className={cn(
                      "relative size-11 rounded-full border border-black/15 transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mad-black disabled:opacity-40",
                      active && "ring-2 ring-mad-black ring-offset-2"
                    )}
                    style={{ background: bg.color }}
                  >
                    {active ? (
                      <Check className="absolute inset-0 m-auto size-4" style={{ color: bg.text_color }} aria-hidden />
                    ) : null}
                  </button>
                )
              })}
              {story?.edits.backgroundId ? (
                <button
                  type="button"
                  onClick={() => selectedId && patch(selectedId, { backgroundId: undefined })}
                  title="Go back to the matched background"
                  aria-label="Use the matched background"
                  className="flex size-11 items-center justify-center rounded-full border border-dashed border-mad-black/50 text-mad-black/70 hover:text-mad-black"
                >
                  <Wand2 className="size-4" aria-hidden />
                </button>
              ) : null}
            </div>
            <p className="text-xs text-mad-black/60">{story?.background.name ?? ""}</p>
          </div>

          <div className="grid gap-2">
            <h2 className="font-typewriter text-xs uppercase tracking-widest">On the card</h2>
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Words on the card">
              {STORY_FIELDS.map((field) => {
                // Card style can switch a line off for every Story at once.
                const styleField = STORY_FIELD_STYLE[field.id]
                const offEverywhere = styleField ? !cardStyle.fields[styleField] : false
                const on = !offEverywhere && (story?.show[field.id] ?? true)
                return (
                  <button
                    key={field.id}
                    type="button"
                    disabled={!story || offEverywhere}
                    onClick={() =>
                      selectedId &&
                      story &&
                      patch(selectedId, {
                        // Every line as it shows now, with this one switched.
                        hidden: {
                          ...Object.fromEntries(STORY_FIELDS.map((row) => [row.id, !story.show[row.id]])),
                          [field.id]: on,
                        },
                      })
                    }
                    aria-pressed={on}
                    title={
                      offEverywhere
                        ? `${field.label} is off for every Story. Turn it on in Card style (top right).`
                        : on
                          ? `Take ${field.label.toLowerCase()} off the card`
                          : `Put ${field.label.toLowerCase()} on the card`
                    }
                    className={cn(
                      "flex h-8 items-center gap-1 border-2 border-mad-black px-2.5 text-xs font-medium disabled:opacity-40",
                      on ? "bg-mad-black text-mad-white" : "border-dashed text-mad-black/70 hover:bg-[#F4EFE6]"
                    )}
                  >
                    {on ? <Check className="size-3" aria-hidden /> : <Plus className="size-3" aria-hidden />}
                    {field.label}
                  </button>
                )
              })}
            </div>
          </div>

          <div className="grid gap-1.5">
            <span className="font-typewriter text-xs uppercase tracking-widest">Fabric</span>
            <div className="flex items-center gap-2">
              {story ? (
                <FabricPicker
                  value={story.edits.fabric ?? null}
                  suggestion={listingFabric([story.row.title, story.row.description].filter(Boolean).join(" "))}
                  pieceName={story.designer || story.row.title}
                  onChange={(next) => selectedId && patch(selectedId, { fabric: next })}
                />
              ) : null}
              <span className="text-xs text-mad-black/60">A pill under the header, e.g. leather or silk.</span>
            </div>
          </div>

          <label className="grid gap-1.5">
            <span className="font-typewriter text-xs uppercase tracking-widest">Vibe</span>
            <input
              id="story-vibe"
              type="text"
              value={story?.vibe ?? ""}
              maxLength={28}
              disabled={!story}
              onChange={(event) => selectedId && patch(selectedId, { vibe: event.target.value })}
              className="h-10 border-2 border-mad-black bg-white px-3 text-sm uppercase tracking-wider"
            />
            <span className="text-[11px] text-mad-black/55">
              {!story
                ? ""
                : story.vibeFromShop
                  ? "From the shop listing. Change it if you like."
                  : "The listing has no vibe, so this is from the title."}
            </span>
          </label>

          <label className="grid gap-1.5">
            <span className="font-typewriter text-xs uppercase tracking-widest">Sub category</span>
            <input
              id="story-category"
              type="text"
              value={story?.edits.category ?? story?.shopCategory ?? ""}
              maxLength={32}
              disabled={!story}
              onChange={(event) => selectedId && patch(selectedId, { category: event.target.value })}
              className="h-10 border-2 border-mad-black bg-white px-3 text-sm uppercase tracking-wider"
            />
            <span className="flex items-center justify-between gap-2 text-[11px] text-mad-black/55">
              <span>
                {story?.edits.category !== undefined && story.shopCategory
                  ? `From the title: ${story.shopCategory}.`
                  : "The kind of piece, from the shop title. Change it if you like."}
              </span>
              {story?.edits.category !== undefined ? (
                <button
                  type="button"
                  onClick={() => selectedId && patch(selectedId, { category: undefined })}
                  title="Go back to the sub category from the title"
                  aria-label="Use the sub category from the title"
                  className="flex size-6 shrink-0 items-center justify-center text-mad-black/60 hover:text-mad-black"
                >
                  <RotateCcw className="size-3" aria-hidden />
                </button>
              ) : null}
            </span>
          </label>

          <label className="grid gap-1.5">
            <span className="font-typewriter text-xs uppercase tracking-widest">Brand or title</span>
            <input
              id="story-designer"
              type="text"
              value={story?.edits.designer ?? story?.shopDesigner ?? ""}
              maxLength={40}
              disabled={!story}
              onChange={(event) => selectedId && patch(selectedId, { designer: event.target.value })}
              className="h-10 border-2 border-mad-black bg-white px-3 text-sm uppercase tracking-wider"
            />
            <span className="flex items-center justify-between gap-2 text-[11px] text-mad-black/55">
              <span>
                {story?.edits.designer !== undefined
                  ? `The shop says ${story.shopDesigner}.`
                  : "From the shop. Unbranded? Give it a short title instead."}
              </span>
              {story?.edits.designer !== undefined ? (
                <button
                  type="button"
                  onClick={() => selectedId && patch(selectedId, { designer: undefined })}
                  title="Go back to the brand from the shop"
                  aria-label="Use the brand from the shop"
                  className="flex size-6 shrink-0 items-center justify-center text-mad-black/60 hover:text-mad-black"
                >
                  <RotateCcw className="size-3" aria-hidden />
                </button>
              ) : null}
            </span>
          </label>

          <label className="grid gap-1.5">
            <span className="font-typewriter text-xs uppercase tracking-widest">Size</span>
            <input
              id="story-size"
              type="text"
              value={story?.edits.sizeLabel ?? story?.shopSizeLabel ?? ""}
              maxLength={20}
              disabled={!story}
              placeholder={story && !story.shopSizeLabel ? "Not on the listing" : undefined}
              onChange={(event) => selectedId && patch(selectedId, { sizeLabel: event.target.value })}
              className="h-10 border-2 border-mad-black bg-white px-3 text-sm uppercase tracking-wider"
            />
          </label>

          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
            <dt className="text-mad-black/55">Price</dt>
            <dd>{story?.priceLabel ?? "—"}</dd>
          </dl>

          <div className="grid gap-3 text-xs">
            <div className="flex items-start justify-between gap-3">
              <p className="flex items-start gap-1.5 text-mad-black/65">
                <Move className="mt-0.5 size-3.5 shrink-0" aria-hidden />
                Drag the item on the Story to move it. Pull its corner to
                resize, or the dot above it to tilt.
              </p>
              <button
                type="button"
                disabled={!story || !isAdjusted(story.subject)}
                onClick={() => selectedId && patch(selectedId, { subject: undefined })}
                title="Put the item back in the middle"
                aria-label="Reset the item position"
                className="flex size-8 shrink-0 items-center justify-center border-2 border-mad-black/30 hover:border-mad-black disabled:opacity-30"
              >
                <RotateCcw className="size-3.5" aria-hidden />
              </button>
            </div>
            {story?.cutoutUrl ? (
              <label className="flex items-center gap-2 text-sm">
                <input
                  id="story-use-cutout"
                  type="checkbox"
                  checked={story.useCutout}
                  onChange={(event) =>
                    selectedId && patch(selectedId, { useCutout: event.target.checked })
                  }
                />
                Use the cutout
              </label>
            ) : selectedId && cutoutFailed[selectedId] && story?.sourceImage ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="justify-self-start border-2 border-mad-black"
                onClick={() => retryCutout(selectedId)}
              >
                <Scissors className="mr-2 size-3.5" aria-hidden /> Try the cutout again
              </Button>
            ) : null}
          </div>

          <div className="grid gap-2">
            <Button
              type="button"
              className="border-2 border-mad-black bg-mad-black text-mad-white"
              disabled={(!selectedId && studioPickIds.length === 0) || busy != null}
              onClick={() => void onSchedule()}
            >
              {busy === "schedule" ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              ) : (
                <CalendarClock className="mr-2 h-4 w-4" aria-hidden />
              )}
              {studioPickIds.length > 1
                ? `Schedule ${studioPickIds.length} pieces as one Story`
                : "Schedule this Story"}
            </Button>
            <p className="text-[11px] text-mad-black/60">
              Tick up to {WLS_DAILY_STORY_STUDIO_MAX_FRAMES} pieces in the list to post them together.
            </p>
            <Button
              type="button"
              variant="outline"
              className="border-2 border-mad-black"
              disabled={!story?.imageUrl || busy != null}
              onClick={() => void onSaveImage()}
            >
              {busy === "download" ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              ) : typeof navigator !== "undefined" && "share" in navigator ? (
                <Share2 className="mr-2 h-4 w-4" />
              ) : (
                <Download className="mr-2 h-4 w-4" />
              )}
              Save image
            </Button>
            <Button
              type="button"
              variant="outline"
              className="border-2 border-mad-black"
              disabled={!selected?.destinationUrl}
              onClick={() => void copyStoryLink(selected?.destinationUrl ?? null)}
            >
              <Copy className="mr-2 h-4 w-4" />
              Copy shop link
            </Button>
            <Button
              type="button"
              variant="outline"
              className="border-2 border-mad-black"
              disabled={!story?.imageUrl || busy != null}
              onClick={() => void onSaveDraft()}
              title={template ? "Save for approval" : "Set up the template first"}
            >
              {busy === "save" ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              ) : (
                <Save className="mr-2 h-4 w-4" />
              )}
              Save draft
            </Button>
          </div>
        </section>

        <aside className="flex flex-col gap-2 border-2 border-mad-black bg-white p-3">
          <div className="flex items-baseline justify-between gap-2">
            <h2 className="font-typewriter text-xs uppercase tracking-widest">
              New arrivals
            </h2>
            <span className="text-[10px] text-mad-black/50">
              {eligible.length} ready · {excludedCount} can't be used
            </span>
          </div>
          {/* Its own scroll, so a long list doesn't push the page down. */}
          <ul className="max-h-[60vh] space-y-2 overflow-y-auto lg:max-h-[75vh]">
            {eligible.length === 0 ? (
              <li className="text-sm text-mad-black/60">
                {loading
                  ? "Loading…"
                  : "No new arrivals ready. Pull new stock from Today or Library, then reload."}
              </li>
            ) : (
              eligible.map((row) => {
                const id = row.marketingEntityId
                const rowStory = stories.get(id)
                const active = id === selectedId
                const picked = studioPickIds.includes(id)
                const thumb = rowStory?.cutoutUrl ?? row.sourceImageUrls[0]
                return (
                  <li key={id}>
                    <div
                      className={cn(
                        "flex w-full gap-2 border-2 p-2 transition",
                        active
                          ? "border-mad-black bg-[#F4EFE6]"
                          : "border-mad-black/20"
                      )}
                    >
                      <label className="flex shrink-0 cursor-pointer items-center pt-1">
                        <input
                          type="checkbox"
                          checked={picked}
                          onChange={() => toggleStudioPick(id)}
                          className="size-4 border-2 border-mad-black"
                          aria-label={`Include ${row.brand || row.title} in a Create Studio sequence`}
                        />
                      </label>
                      <button
                        type="button"
                        onClick={() => setSelectedId(id)}
                        className="flex min-w-0 flex-1 gap-2 text-left hover:opacity-90"
                      >
                        <div
                          className="h-14 w-11 shrink-0 overflow-hidden"
                          style={{ background: rowStory?.background.color ?? "#E8DCC4" }}
                        >
                          {thumb ? (
                            // Straight from the shop and only when scrolled to:
                            // hundreds of full-size photos through the proxy held
                            // up the selected Story's image.
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                              src={thumb}
                              alt=""
                              loading="lazy"
                              decoding="async"
                              onError={(event) => {
                                const proxied = proxiedImageUrl(thumb, entityId)
                                if (event.currentTarget.src !== new URL(proxied, location.href).href) {
                                  event.currentTarget.src = proxied
                                }
                              }}
                              className={cn(
                                "h-full w-full",
                                rowStory?.cutoutUrl ? "object-contain" : "object-cover"
                              )}
                            />
                          ) : null}
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-medium">
                            {row.brand || entityName}
                          </p>
                          <p className="truncate text-xs text-mad-black/70">
                            {row.title}
                          </p>
                          <p className="font-typewriter text-[10px] uppercase text-mad-black/55">
                            {formatSizeForText(row.size) ? `${formatSizeForText(row.size)} · ` : ""}
                            {rowStory?.priceLabel}
                          </p>
                        </div>
                      </button>
                    </div>
                  </li>
                )
              })
            )}
          </ul>
          {studioHandoffHref ? (
            <Button
              asChild
              className="w-full border-2 border-mad-black bg-mad-black text-mad-white"
            >
              <Link href={studioHandoffHref}>
                <Pencil className="mr-2 h-4 w-4" aria-hidden />
                Edit and schedule {studioPickIds.length} as one Story
              </Link>
            </Button>
          ) : (
            <p className="text-[10px] text-mad-black/50">
              Tick up to {WLS_DAILY_STORY_STUDIO_MAX_FRAMES} pieces to post them
              together as one Story.
            </p>
          )}
        </aside>
      </div>
    </div>
  )
}
