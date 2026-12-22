"use client"

import { useMemo, useRef, useState, type ReactNode } from "react"
import {
  ArrowLeft,
  ArrowRight,
  Check,
  ImagePlus,
  Loader2,
  RotateCcw,
  Scissors,
  Send,
  Sparkles,
  Trash2,
  X,
} from "lucide-react"
import { toast } from "sonner"

import { requestFinish, type FinishChannel } from "@/components/planner/finish-panel"
import { AnnouncementCard, AnnouncementStory, type Announcement } from "@/components/templates/announcement-slides"
import { CardFieldToggles } from "@/components/templates/card-style-controls"
import { EditItemSlide, EditPhotoSlide } from "@/components/templates/edit-slides"
import { PiecePicker, type PickerOption } from "@/components/templates/piece-picker"
import type { StoryBackground } from "@/lib/brands/story-kit"
import type { VisualPresets } from "@/lib/entities/dna-schema"
import { requestCutout } from "@/lib/media/request-cutout"
import { formatSizeForText } from "@/lib/studio/canvas-size-tag-label"
import { proxiedImageUrl, uploadRenderedPng } from "@/lib/studio/final-artwork"
import { proxiedPhotoUrl, shrinkPhoto, uploadPhoto } from "@/lib/templates/upload-photo"
import { DEFAULT_CARD_FIELDS, pieceType, shortPrice, type CardField } from "@/lib/templates/story-card-style"
import { bakeStoryPng, useKitStories, type KitStory } from "@/lib/templates/use-kit-stories"
import { useRememberedState } from "@/lib/use-remembered-state"
import { cn } from "@/lib/utils"

/** Instagram takes ten slides in a carousel, the title card included. */
const MAX_SLIDES = 10

type Format = "single" | "carousel" | "story" | "reel"

const FORMATS: Array<{ id: Format; label: string; hint: string }> = [
  { id: "single", label: "Single post", hint: "One card on the feed" },
  { id: "carousel", label: "Carousel", hint: "A title card, then swipe through" },
  { id: "story", label: "Story", hint: "Tall 9:16 frames" },
  { id: "reel", label: "Reel", hint: "The cards as a short video" },
]

/** A card after the title: one of your photos, or a piece from the shop. */
type Slide =
  | { kind: "photo"; id: string; url: string; cutoutUrl: string | null; cutout: boolean; headline: string; line: string; backgroundId: string | null }
  | { kind: "piece"; id: string; pieceId: string; label: string; backgroundId: string | null }

type Idea = {
  title: string
  why: string
  format: Format
  headline: string
  line: string
  photo_words: Array<{ headline: string; line: string }>
  pieces: Array<{ item_id: string; label: string }>
  caption: string
  hashtags: string[]
}

type Draft = {
  prompt: string
  format: Format | "auto"
  /** Set once an idea is picked or you choose to build it yourself. */
  building: boolean
  title: { label: string; headline: string; line: string; backgroundId: string | null }
  slides: Slide[]
  backgroundId: string | null
  fields: Record<CardField, boolean>
  caption: string
  hashtags: string[]
}

const EMPTY: Draft = {
  prompt: "",
  format: "auto",
  building: false,
  title: { label: "", headline: "", line: "", backgroundId: null },
  slides: [],
  backgroundId: null,
  fields: { ...DEFAULT_CARD_FIELDS, number: false },
  caption: "",
  hashtags: [],
}

type Props = {
  entityId: string
  entityName: string
  industry?: string | null
  brandIdentity?: { visual_presets?: VisualPresets | null } | null
}

function newId(): string {
  return Math.random().toString(36).slice(2, 10)
}

/**
 * Make a post: say what it's about, add your photos, get ideas, then shape
 * every card (words, colours, cutouts, pieces, order) and send it to the
 * finish panel to pick where and when it goes.
 */
export function MakePostWorkspace({ entityId, entityName, industry = null, brandIdentity = null }: Props) {
  // Kept on this device, so leaving the page keeps the post you're making.
  const [draft, setDraft] = useRememberedState<Draft>(`mad.makePost.${entityId}`, EMPTY)
  const d: Draft = { ...EMPTY, ...draft, fields: { ...EMPTY.fields, ...draft.fields } }
  const update = (patch: Partial<Draft>) => setDraft((current) => ({ ...EMPTY, ...current, ...patch }))
  const setSlides = (next: (slides: Slide[]) => Slide[]) =>
    setDraft((current) => ({ ...EMPTY, ...current, slides: next(current.slides ?? []) }))

  const [ideas, setIdeas] = useState<Idea[] | null>(null)
  const [thinking, setThinking] = useState(false)
  const [uploading, setUploading] = useState(0)
  const [cutting, setCutting] = useState<string | null>(null)
  const [sending, setSending] = useState(false)
  const photoInput = useRef<HTMLInputElement | null>(null)
  const feedNodes = useRef<Record<string, HTMLDivElement | null>>({})
  const storyNodes = useRef<Record<string, HTMLDivElement | null>>({})

  const pieceIds = d.slides.flatMap((slide) => (slide.kind === "piece" ? [slide.pieceId] : []))
  const { kit, eligible, stories, cutoutFailed } = useKitStories({
    entityId,
    entityName,
    industry,
    brandIdentity,
    isWornLabel: true,
    cutoutIds: pieceIds,
  })

  const background = kit.find((bg) => bg.id === d.backgroundId) ?? kit[0]
  const bgFor = (id: string | null) => kit.find((bg) => bg.id === id) ?? background
  const format: Format = d.format === "auto" ? "carousel" : d.format
  const tall = format === "story" || format === "reel"

  const options: PickerOption[] = useMemo(
    () =>
      eligible.flatMap((row) => {
        if (pieceIds.includes(row.marketingEntityId)) return []
        const story = stories.get(row.marketingEntityId)
        if (!story) return []
        const image = story.cutoutUrl ?? row.sourceImageUrls[0] ?? null
        return [
          {
            id: row.marketingEntityId,
            brand: story.designer,
            title: row.title,
            detail: [formatSizeForText(row.size), shortPrice(story.priceLabel), row.vibe].filter(Boolean).join(" · "),
            thumb: image ? proxiedImageUrl(image, entityId) : null,
            searchText: [row.title, row.brand, row.description, row.category, row.vibe, row.size].filter(Boolean).join(" "),
          },
        ]
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [eligible, stories, pieceIds.join(), entityId]
  )

  const titleCard: Announcement = {
    tag: d.title.label,
    kicker: "",
    headline: d.title.headline || "Your title",
    details: d.title.line.trim() ? [d.title.line.trim()] : [],
    style: "kit",
  }

  const photoCount = d.slides.filter((slide) => slide.kind === "photo").length
  const room = MAX_SLIDES - 1 - d.slides.length

  async function addPhotos(files: FileList | null) {
    const list = Array.from(files ?? []).slice(0, Math.max(0, room))
    if (files && files.length > list.length) toast.message(`A post takes ${MAX_SLIDES} cards, so ${list.length} of those were added.`)
    if (list.length === 0) return
    setUploading(list.length)
    try {
      for (const file of list) {
        const url = await uploadPhoto(await shrinkPhoto(file), entityId)
        setSlides((slides) => [
          ...slides,
          { kind: "photo", id: newId(), url, cutoutUrl: null, cutout: false, headline: "", line: "", backgroundId: null },
        ])
        setUploading((n) => n - 1)
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Couldn't upload that photo.")
    } finally {
      setUploading(0)
      if (photoInput.current) photoInput.current.value = ""
    }
  }

  function addPiece(pieceId: string, label = "") {
    if (room <= 0) {
      toast.message(`A post takes ${MAX_SLIDES} cards. Take one out to add another.`)
      return
    }
    setSlides((slides) => [...slides, { kind: "piece", id: newId(), pieceId, label, backgroundId: null }])
  }

  function patchSlide(id: string, patch: Partial<Slide>) {
    setSlides((slides) => slides.map((slide) => (slide.id === id ? ({ ...slide, ...patch } as Slide) : slide)))
  }

  function move(id: string, by: -1 | 1) {
    setSlides((slides) => {
      const index = slides.findIndex((slide) => slide.id === id)
      const to = index + by
      if (index < 0 || to < 0 || to >= slides.length) return slides
      const next = [...slides]
      ;[next[index], next[to]] = [next[to], next[index]]
      return next
    })
  }

  async function toggleCutout(slide: Extract<Slide, { kind: "photo" }>) {
    if (slide.cutout) return patchSlide(slide.id, { cutout: false })
    if (slide.cutoutUrl) return patchSlide(slide.id, { cutout: true })
    setCutting(slide.id)
    try {
      const cutoutUrl = await requestCutout({ imageUrl: slide.url, entityId })
      patchSlide(slide.id, { cutoutUrl, cutout: true })
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Couldn't cut that photo out.")
    } finally {
      setCutting(null)
    }
  }

  async function getIdeas() {
    if (d.prompt.trim().length < 3) {
      toast.message("Say a few words about the post first.")
      return
    }
    setThinking(true)
    setIdeas(null)
    try {
      const response = await fetch("/api/make/suggest", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ entityId, prompt: d.prompt.trim(), photoCount, format: d.format, pieceIds }),
      })
      const payload = (await response.json().catch(() => ({}))) as { ideas?: Idea[]; error?: string }
      if (!response.ok || !payload.ideas?.length) throw new Error(payload.error ?? "Couldn't come up with ideas.")
      setIdeas(payload.ideas)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Couldn't come up with ideas.")
    } finally {
      setThinking(false)
    }
  }

  /** Fill the post from an idea: your photos keep their order and get its words; its pieces follow. */
  function applyIdea(idea: Idea) {
    setDraft((current) => {
      const base = { ...EMPTY, ...current }
      let photoIndex = 0
      const photos = base.slides.flatMap((slide) => {
        if (slide.kind !== "photo") return []
        const words = idea.photo_words[photoIndex++] ?? { headline: "", line: "" }
        return [{ ...slide, headline: words.headline, line: words.line }]
      })
      const kept = new Set(idea.pieces.map((p) => p.item_id))
      // Pieces you picked yourself stay, the idea's join them.
      const ownPieces = base.slides.filter((slide) => slide.kind === "piece" && !kept.has(slide.pieceId))
      const ideaPieces: Slide[] = idea.pieces.map((p) => ({ kind: "piece", id: newId(), pieceId: p.item_id, label: p.label, backgroundId: null }))
      return {
        ...base,
        building: true,
        format: idea.format,
        title: { ...base.title, headline: idea.headline, line: idea.line, label: base.title.label },
        slides: [...photos, ...ownPieces, ...ideaPieces].slice(0, MAX_SLIDES - 1),
        caption: idea.caption,
        hashtags: idea.hashtags,
      }
    })
    setIdeas(null)
  }

  function startOver() {
    setDraft(EMPTY)
    setIdeas(null)
  }

  /** Every card in posting order: the title, then the slides. */
  const order = ["title", ...d.slides.map((slide) => slide.id)]
  const waitingFor = d.slides.filter((slide) => {
    if (slide.kind !== "piece") return false
    const story = stories.get(slide.pieceId)
    return !story || (!story.cutoutUrl && !cutoutFailed[slide.pieceId])
  }).length

  async function bake(nodes: Record<string, HTMLDivElement | null>, ids: string[]): Promise<string[]> {
    const urls: string[] = []
    for (const id of ids) {
      const node = nodes[id]
      if (!node) continue
      const { blob } = await bakeStoryPng(node)
      urls.push(await uploadRenderedPng(blob, entityId))
    }
    return urls
  }

  async function send() {
    if (sending) return
    setSending(true)
    try {
      const feedIds = format === "single" ? order.slice(0, 1) : order
      const urls = await bake(feedNodes.current, feedIds)
      if (urls.length === 0) throw new Error("The cards aren't ready yet.")
      let storyFrames: string[] | null = null
      const story = async () => (storyFrames ??= await bake(storyNodes.current, order))
      const channels: FinishChannel[] =
        format === "story" ? ["instagram_story", "facebook_story"] : format === "reel" ? [] : ["instagram_feed", "facebook"]
      const caption = d.caption.trim() || d.title.headline.trim() || d.prompt.trim()
      await requestFinish({
        entityId,
        kind: `make_${format}`,
        title: d.title.headline.trim() || "Post",
        urls,
        caption,
        story,
        hour: 11,
        channels,
        tags: d.hashtags,
        reel: format === "reel",
        onStudio: () => toast.message("Everything this post needs is on this page."),
      })
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Couldn't get the post ready.")
    } finally {
      setSending(false)
    }
  }

  /** One card, in the shape asked for. */
  function card(id: string, story: boolean, ref: (node: HTMLDivElement | null) => void): ReactNode {
    if (id === "title") {
      const bg = bgFor(d.title.backgroundId)
      return story ? (
        <AnnouncementStory ref={ref} background={bg} brandName={entityName} announcement={titleCard} />
      ) : (
        <AnnouncementCard ref={ref} background={bg} brandName={entityName} announcement={titleCard} />
      )
    }
    const slide = d.slides.find((s) => s.id === id)
    if (!slide) return null
    const bg = bgFor(slide.backgroundId)
    if (slide.kind === "photo") {
      if (slide.cutout && slide.cutoutUrl) {
        return (
          <EditItemSlide
            ref={ref}
            story={story}
            background={bg}
            brandName={entityName}
            editLabel={d.fields.tag ? d.title.label : ""}
            showWordmark={d.fields.logo}
            imageUrl={proxiedPhotoUrl(slide.cutoutUrl, entityId)}
            designer={slide.headline || null}
            categoryLabel={slide.line || null}
            sizeLabel={null}
            priceLabel={null}
          />
        )
      }
      return (
        <EditPhotoSlide
          ref={ref}
          story={story}
          background={bg}
          brandName={entityName}
          photoUrl={proxiedPhotoUrl(slide.url, entityId)}
          headline={slide.headline}
          line={slide.line}
        />
      )
    }
    const kitStory: KitStory | undefined = stories.get(slide.pieceId)
    if (!kitStory) return <div ref={ref} className="aspect-[4/5] animate-pulse bg-mad-black/10" />
    const ready = Boolean(kitStory.cutoutUrl) || Boolean(cutoutFailed[slide.pieceId])
    const f = d.fields
    return (
      <EditItemSlide
        ref={ref}
        story={story}
        background={bg}
        brandName={entityName}
        editLabel={f.tag ? d.title.label : ""}
        showWordmark={f.logo}
        eyebrow={slide.label || null}
        imageUrl={ready ? kitStory.imageUrl : null}
        designer={f.brand ? kitStory.designer : null}
        categoryLabel={f.category ? pieceType(kitStory.row.title, kitStory.row.brand) : null}
        vibeLabel={f.vibe ? kitStory.vibe : null}
        sizeLabel={f.size ? kitStory.sizeLabel : null}
        priceLabel={f.price ? shortPrice(kitStory.priceLabel) : null}
        wasLabel={f.price && f.was && kitStory.row.wasPrice != null ? `$${kitStory.row.wasPrice}` : null}
      />
    )
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto pb-10">
      <header className="flex flex-wrap items-end justify-between gap-3 border-b-2 border-mad-black pb-3">
        <div>
          <h1 className="brand-typewriter text-xl">Make a post</h1>
          <p className="mt-1 max-w-xl text-sm text-mad-black/70">
            Say what it&apos;s about and add your photos. Pick an idea, change anything you like, then choose where and when it goes.
          </p>
        </div>
        {d.building || d.slides.length > 0 || d.prompt ? (
          <button type="button" onClick={startOver} className="flex h-8 items-center gap-1.5 border-2 border-mad-black/40 px-2.5 text-xs hover:border-mad-black">
            <RotateCcw className="size-3.5" aria-hidden /> Start a new post
          </button>
        ) : null}
      </header>

      {/* 1. What it's about */}
      <section aria-labelledby="make-what" className="grid gap-3 border-2 border-mad-black bg-white p-4">
        <h2 id="make-what" className="font-typewriter text-xs font-bold uppercase tracking-widest">
          1. What&apos;s the post?
        </h2>
        <textarea
          value={d.prompt}
          onChange={(event) => update({ prompt: event.target.value })}
          rows={3}
          maxLength={600}
          placeholder="e.g. Festival post from my festival rack: bright, fun pieces for summer festivals"
          className="w-full resize-y border-2 border-mad-black p-2 text-sm"
        />

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => photoInput.current?.click()}
            disabled={uploading > 0 || room <= 0}
            className="flex h-9 items-center gap-2 border-2 border-mad-black bg-white px-3 text-sm hover:bg-[#F4EFE6] disabled:opacity-50"
          >
            {uploading > 0 ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <ImagePlus className="size-4" aria-hidden />}
            {uploading > 0 ? `Uploading ${uploading}…` : "Add photos"}
          </button>
          <input
            ref={photoInput}
            type="file"
            accept="image/*"
            multiple
            className="hidden"
            onChange={(event) => void addPhotos(event.target.files)}
          />
          <PiecePicker label="piece" adding quiet addText="Add shop pieces" options={options} onPick={(id) => addPiece(id)} />
          <span className="text-xs text-mad-black/60">
            {photoCount} photo{photoCount === 1 ? "" : "s"}, {pieceIds.length} piece{pieceIds.length === 1 ? "" : "s"}
          </span>
        </div>

        <div className="grid gap-1.5">
          <p className="text-xs text-mad-black/70">What kind of post?</p>
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Kind of post">
            {[{ id: "auto" as const, label: "Let the ideas choose", hint: "" }, ...FORMATS].map((option) => (
              <button
                key={option.id}
                type="button"
                onClick={() => update({ format: option.id })}
                aria-pressed={d.format === option.id}
                title={option.hint || undefined}
                className={cn(
                  "h-8 border-2 border-mad-black px-3 text-xs",
                  d.format === option.id ? "bg-mad-black text-mad-white" : "bg-white hover:bg-[#F4EFE6]"
                )}
              >
                {option.label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void getIdeas()}
            disabled={thinking || uploading > 0}
            className="flex h-10 items-center gap-2 border-2 border-mad-black bg-mad-black px-4 font-typewriter text-xs font-bold uppercase tracking-wider text-mad-white hover:bg-mad-vermillion disabled:opacity-50"
          >
            {thinking ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Sparkles className="size-4" aria-hidden />}
            {thinking ? "Thinking…" : ideas ? "More ideas" : "Get ideas"}
          </button>
          {!d.building ? (
            <button
              type="button"
              onClick={() => update({ building: true, title: { ...d.title, headline: d.title.headline || d.prompt.trim().slice(0, 40) } })}
              className="text-xs underline underline-offset-2 hover:text-mad-black"
            >
              Skip, I&apos;ll make it myself
            </button>
          ) : null}
        </div>

        {/* The photos you've added, before an idea is picked. */}
        {!d.building && d.slides.length > 0 ? (
          <ul className="flex flex-wrap gap-2">
            {d.slides.map((slide) => (
              <li key={slide.id} className="relative size-20 overflow-hidden border border-mad-black/20 bg-[#F4EFE6]">
                {slide.kind === "photo" ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={proxiedPhotoUrl(slide.url, entityId)} alt="" className="size-full object-cover" />
                ) : (
                  <PieceThumb story={stories.get(slide.pieceId)} entityId={entityId} />
                )}
                <button
                  type="button"
                  onClick={() => setSlides((slides) => slides.filter((s) => s.id !== slide.id))}
                  aria-label="Take this out"
                  className="absolute right-0.5 top-0.5 flex size-5 items-center justify-center rounded-full bg-white/90 shadow"
                >
                  <X className="size-3" aria-hidden />
                </button>
              </li>
            ))}
          </ul>
        ) : null}
      </section>

      {/* Ideas to pick from */}
      {ideas ? (
        <section aria-labelledby="make-ideas" className="grid gap-2">
          <h2 id="make-ideas" className="font-typewriter text-xs font-bold uppercase tracking-widest">
            Pick an idea
          </h2>
          <ul className="grid gap-3 md:grid-cols-3">
            {ideas.map((idea, index) => (
              <li key={index} className="flex flex-col gap-2 border-2 border-mad-black bg-white p-3">
                <p className="font-typewriter text-[10px] uppercase tracking-widest text-mad-black/60">
                  {FORMATS.find((f) => f.id === idea.format)?.label} · {1 + photoCount + idea.pieces.length} cards
                </p>
                <p className="text-sm font-semibold">{idea.title}</p>
                <p className="text-xs text-mad-black/70">{idea.why}</p>
                <p className="border-l-2 border-mad-lime pl-2 text-xs">
                  <span className="font-semibold">{idea.headline}</span>
                  {idea.line ? <span className="text-mad-black/70"> · {idea.line}</span> : null}
                </p>
                <p className="line-clamp-4 whitespace-pre-line text-xs text-mad-black/80">{idea.caption}</p>
                <button
                  type="button"
                  onClick={() => applyIdea(idea)}
                  className="mt-auto flex h-9 items-center justify-center gap-1.5 border-2 border-mad-black bg-mad-black text-xs font-medium text-mad-white hover:bg-mad-vermillion"
                >
                  Use this <ArrowRight className="size-3.5" aria-hidden />
                </button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {/* 2. Make it your own */}
      {d.building ? (
        <section aria-labelledby="make-build" className="grid gap-4 border-2 border-mad-black bg-white p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 id="make-build" className="font-typewriter text-xs font-bold uppercase tracking-widest">
              2. Make it your own
            </h2>
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Kind of post">
              {FORMATS.map((option) => (
                <button
                  key={option.id}
                  type="button"
                  onClick={() => update({ format: option.id })}
                  aria-pressed={format === option.id}
                  title={option.hint}
                  className={cn(
                    "h-8 border-2 border-mad-black px-3 text-xs",
                    format === option.id ? "bg-mad-black text-mad-white" : "bg-white hover:bg-[#F4EFE6]"
                  )}
                >
                  {option.label}
                </button>
              ))}
            </div>
          </div>

          <div className="grid gap-3 md:grid-cols-2">
            <div className="grid gap-2">
              <p className="text-xs font-semibold">Title card</p>
              <input
                value={d.title.headline}
                onChange={(event) => update({ title: { ...d.title, headline: event.target.value } })}
                maxLength={60}
                placeholder="Headline, e.g. Festival ready"
                className="h-9 border-2 border-mad-black px-2 text-sm"
              />
              <input
                value={d.title.line}
                onChange={(event) => update({ title: { ...d.title, line: event.target.value } })}
                maxLength={80}
                placeholder="A line under it (optional)"
                className="h-9 border-2 border-mad-black px-2 text-sm"
              />
              <input
                value={d.title.label}
                onChange={(event) => update({ title: { ...d.title, label: event.target.value } })}
                maxLength={24}
                placeholder="Small label on every card (optional)"
                className="h-9 border-2 border-mad-black px-2 text-sm"
              />
            </div>
            <div className="grid content-start gap-2">
              <p className="text-xs font-semibold">Colour for every card</p>
              <Swatches kit={kit} value={background?.id ?? null} onPick={(id) => setDraft((current) => ({
                ...EMPTY,
                ...current,
                backgroundId: id,
                // A new colour for the whole post resets cards set one by one.
                title: { ...EMPTY.title, ...current.title, backgroundId: null },
                slides: (current.slides ?? []).map((slide) => ({ ...slide, backgroundId: null })),
              }))} />
              <p className="mt-1 text-xs font-semibold">On the shop piece cards</p>
              <CardFieldToggles value={d.fields} onToggle={(field) => update({ fields: { ...d.fields, [field]: !d.fields[field] } })} />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => photoInput.current?.click()}
              disabled={uploading > 0 || room <= 0}
              className="flex h-8 items-center gap-1.5 border-2 border-mad-black bg-white px-2.5 text-xs hover:bg-[#F4EFE6] disabled:opacity-50"
            >
              {uploading > 0 ? <Loader2 className="size-3.5 animate-spin" aria-hidden /> : <ImagePlus className="size-3.5" aria-hidden />}
              Add photos
            </button>
            <PiecePicker label="piece" adding quiet addText="Add a shop piece" options={options} onPick={(id) => addPiece(id)} />
            <span className="text-xs text-mad-black/60">
              {1 + d.slides.length} of {MAX_SLIDES} cards
              {format === "single" ? " · a single post uses the first card" : ""}
              {waitingFor > 0 ? ` · cutting out ${waitingFor}…` : ""}
            </span>
          </div>

          <ol className="flex gap-3 overflow-x-auto pb-2">
            {order.map((id, index) => {
              const slide = d.slides.find((s) => s.id === id) ?? null
              const muted = format === "single" && index > 0
              return (
                <li key={id} className={cn("flex shrink-0 flex-col gap-2", tall ? "w-[180px]" : "w-[210px]")}>
                  <div className={cn("overflow-hidden rounded-sm shadow-md", muted && "opacity-40")}>
                    {card(id, tall, (node) => {
                      ;(tall ? storyNodes : feedNodes).current[id] = node
                    })}
                  </div>
                  <div className="flex items-center gap-1">
                    <span className="font-typewriter text-[10px] text-mad-black/60">{index + 1}</span>
                    <span className="flex-1" />
                    {slide ? (
                      <>
                        <IconButton label="Move earlier" onClick={() => move(id, -1)} disabled={index <= 1}>
                          <ArrowLeft className="size-3" aria-hidden />
                        </IconButton>
                        <IconButton label="Move later" onClick={() => move(id, 1)} disabled={index >= order.length - 1}>
                          <ArrowRight className="size-3" aria-hidden />
                        </IconButton>
                        <IconButton label="Take this card out" onClick={() => setSlides((slides) => slides.filter((s) => s.id !== id))}>
                          <Trash2 className="size-3" aria-hidden />
                        </IconButton>
                      </>
                    ) : null}
                  </div>
                  <Swatches
                    small
                    kit={kit}
                    value={(slide ? bgFor(slide.backgroundId) : bgFor(d.title.backgroundId))?.id ?? null}
                    onPick={(bg) => (slide ? patchSlide(id, { backgroundId: bg }) : update({ title: { ...d.title, backgroundId: bg } }))}
                  />
                  {slide?.kind === "photo" ? (
                    <div className="grid gap-1">
                      <input
                        value={slide.headline}
                        onChange={(event) => patchSlide(id, { headline: event.target.value })}
                        maxLength={30}
                        placeholder="Words on it"
                        className="h-7 border border-mad-black/40 px-1.5 text-xs"
                      />
                      <input
                        value={slide.line}
                        onChange={(event) => patchSlide(id, { line: event.target.value })}
                        maxLength={60}
                        placeholder="Small line"
                        className="h-7 border border-mad-black/40 px-1.5 text-xs"
                      />
                      <button
                        type="button"
                        onClick={() => void toggleCutout(slide)}
                        disabled={cutting === id}
                        aria-pressed={slide.cutout}
                        className={cn(
                          "flex h-7 items-center justify-center gap-1 border text-[11px]",
                          slide.cutout ? "border-mad-black bg-mad-black text-mad-white" : "border-mad-black/40 hover:border-mad-black"
                        )}
                      >
                        {cutting === id ? <Loader2 className="size-3 animate-spin" aria-hidden /> : <Scissors className="size-3" aria-hidden />}
                        {slide.cutout ? "Cut out on colour" : "Cut it out"}
                      </button>
                    </div>
                  ) : slide?.kind === "piece" ? (
                    <input
                      value={slide.label}
                      onChange={(event) => patchSlide(id, { label: event.target.value })}
                      maxLength={24}
                      placeholder="Label, e.g. The jacket"
                      className="h-7 border border-mad-black/40 px-1.5 text-xs"
                    />
                  ) : null}
                </li>
              )
            })}
          </ol>

          {/* The other shape, kept ready off screen: the feed post and its Story go out together. */}
          <div aria-hidden className="pointer-events-none fixed -left-[10000px] top-0 flex gap-2">
            {order.map((id) => (
              <div key={id} className={tall ? "w-[210px]" : "w-[180px]"}>
                {card(id, !tall, (node) => {
                  ;(tall ? feedNodes : storyNodes).current[id] = node
                })}
              </div>
            ))}
          </div>

          <div className="grid gap-2">
            <p className="text-xs font-semibold">Caption</p>
            <textarea
              value={d.caption}
              onChange={(event) => update({ caption: event.target.value })}
              rows={4}
              maxLength={2000}
              placeholder="What the post says"
              className="w-full resize-y border-2 border-mad-black p-2 text-sm"
            />
            {d.hashtags.length > 0 ? (
              <p className="text-xs text-mad-black/60">{d.hashtags.map((tag) => `#${tag}`).join(" ")}</p>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center gap-3 border-t-2 border-mad-black/10 pt-3">
            <button
              type="button"
              onClick={() => void send()}
              disabled={sending || waitingFor > 0 || uploading > 0}
              className="flex h-10 items-center gap-2 border-2 border-mad-black bg-mad-black px-4 font-typewriter text-xs font-bold uppercase tracking-wider text-mad-white hover:bg-mad-vermillion disabled:opacity-50"
            >
              {sending ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Send className="size-4" aria-hidden />}
              {sending ? "Getting it ready…" : "3. Choose where and when"}
            </button>
            <p className="text-xs text-mad-black/60">
              {format === "reel"
                ? "The reel is made from your cards as the next step opens."
                : format === "story"
                  ? "Set to go to Instagram and Facebook Stories; you can add the feed too."
                  : "You can add it as a Story or a reel too in the next step."}
            </p>
          </div>
        </section>
      ) : null}
    </div>
  )
}

function Swatches({
  kit,
  value,
  onPick,
  small = false,
}: {
  kit: StoryBackground[]
  value: string | null
  onPick: (id: string) => void
  small?: boolean
}) {
  return (
    <div className="flex flex-wrap gap-1" role="group" aria-label="Background colour">
      {kit.map((bg) => (
        <button
          key={bg.id}
          type="button"
          onClick={() => onPick(bg.id)}
          title={bg.name}
          aria-label={`Use ${bg.name}`}
          aria-pressed={bg.id === value}
          className={cn(
            "flex items-center justify-center rounded-full border border-black/15",
            small ? "size-5" : "size-7",
            bg.id === value && "ring-2 ring-mad-black ring-offset-1"
          )}
          style={{ background: bg.color }}
        >
          {bg.id === value && !small ? <Check className="size-3.5" style={{ color: bg.text_color }} aria-hidden /> : null}
        </button>
      ))}
    </div>
  )
}

function IconButton({ label, onClick, disabled = false, children }: { label: string; onClick: () => void; disabled?: boolean; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      title={label}
      aria-label={label}
      className="inline-flex size-6 items-center justify-center border border-mad-black/40 hover:border-mad-black disabled:opacity-30"
    >
      {children}
    </button>
  )
}

function PieceThumb({ story, entityId }: { story: KitStory | undefined; entityId: string }) {
  const image = story?.cutoutUrl ?? story?.row.sourceImageUrls[0] ?? null
  if (!image) return null
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={proxiedImageUrl(image, entityId)} alt="" className="size-full object-contain" />
}
