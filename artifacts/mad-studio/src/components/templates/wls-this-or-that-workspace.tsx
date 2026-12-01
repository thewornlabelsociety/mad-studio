"use client"

import { useEffect, useMemo, useRef, useState } from "react"
import { ArrowRight, ArrowRightLeft, Check, Loader2, Plus, RefreshCw, Share2, Shuffle, X } from "lucide-react"
import { toast } from "sonner"

import { useSlidesOut } from "@/components/planner/day-draft-target"
import { bakeStoryFrames } from "@/components/planner/finish-panel"
import { PiecePicker, type PickerOption } from "@/components/templates/piece-picker"
import { ThisOrThatRound, ThisOrThatTitle, type ThisOrThatSide } from "@/components/templates/this-or-that-slides"
import { Button } from "@/components/ui/button"
import type { VisualPresets } from "@/lib/entities/dna-schema"
import { formatSizeForText } from "@/lib/studio/canvas-size-tag-label"
import { proxiedImageUrl, uploadRenderedPng } from "@/lib/studio/final-artwork"
import { bakeStoryPng, shareOrDownloadStory, useKitStories, type KitStory } from "@/lib/templates/use-kit-stories"
import { isWornLabelFashionEntity } from "@/lib/templates/wls-daily-story"
import { useRememberedState } from "@/lib/use-remembered-state"
import { cn } from "@/lib/utils"

const MAX_ROUNDS = 5
const START_ROUNDS = 3

type Props = {
  entityId: string
  entityName: string
  industry?: string | null
  brandIdentity?: { visual_presets?: VisualPresets | null } | null
}

type Words = { kicker: string; headline: string; line: string }
const DEFAULT_TITLE: Words = { kicker: "Shall we play", headline: "This or that", line: "Swipe, then comment A or B" }
const DEFAULT_END: Words = { kicker: "Your picks", headline: "Tell us", line: "Comment A or B for every round" }

type Pair = [string, string]

function money(value: number | null | undefined): string | null {
  if (value == null || !Number.isFinite(Number(value))) return null
  const n = Number(value)
  return Number.isInteger(n) ? `$${n}` : `$${n.toFixed(2)}`
}

/** Pairs like for like: the same kind of piece, two different looks, newest first. */
export function suggestPairs(rows: Array<{ id: string; category: string | null; vibe: string | null }>, rounds: number): Pair[] {
  const byKind = new Map<string, typeof rows>()
  for (const row of rows) {
    const kind = (row.category ?? "").trim().toLowerCase() || "other"
    byKind.set(kind, [...(byKind.get(kind) ?? []), row])
  }
  const pairs: Pair[] = []
  const used = new Set<string>()
  // Take one pair per kind in turn, so rounds aren't all tops.
  let progress = true
  while (pairs.length < rounds && progress) {
    progress = false
    for (const group of byKind.values()) {
      if (pairs.length >= rounds) break
      const free = group.filter((row) => !used.has(row.id))
      if (free.length < 2) continue
      const first = free[0]
      const second = free.find((row) => row !== first && (row.vibe ?? "") !== (first.vibe ?? "")) ?? free[1]
      pairs.push([first.id, second.id])
      used.add(first.id)
      used.add(second.id)
      progress = true
    }
  }
  return pairs
}

/** This or that: an opening card, rounds of two pieces side by side, and a closing card. */
export function WlsThisOrThatWorkspace({ entityId, entityName, industry = null, brandIdentity = null }: Props) {
  const out = useSlidesOut(entityId)
  const isWls = isWornLabelFashionEntity({ name: entityName, industry })
  const draftKey = `mad.thisOrThat.${entityId}`
  const [pairs, setPairs] = useRememberedState<Pair[]>(`${draftKey}.pairs`, [])
  const [title, setTitle] = useRememberedState<Words>(`${draftKey}.title`, DEFAULT_TITLE)
  const [end, setEnd] = useRememberedState<Words>(`${draftKey}.end`, DEFAULT_END)
  const [showPrice, setShowPrice] = useRememberedState<boolean>(`${draftKey}.showPrice`, false)
  const [backgroundId, setBackgroundId] = useRememberedState<string | null>(`${draftKey}.background`, null)
  const [directorCaption, setDirectorCaption] = useRememberedState<string>(`${draftKey}.directorCaption`, "")
  const [sending, setSending] = useState(false)
  const [savingStory, setSavingStory] = useState<number | null>(null)
  const slideNodes = useRef<Array<HTMLDivElement | null>>([])
  const storyNodes = useRef<Array<HTMLDivElement | null>>([])

  const pieceIds = useMemo(() => [...new Set(pairs.flat())], [pairs])
  const { kit, eligible, loaded, loading, reload, stories, cutoutFailed } = useKitStories({
    entityId,
    entityName,
    industry,
    brandIdentity,
    isWornLabel: isWls,
    cutoutIds: pieceIds,
  })
  const background = kit.find((bg) => bg.id === backgroundId) ?? kit[0]

  // Pieces that have sold since: take their round out.
  useEffect(() => {
    if (!loaded || loading || eligible.length === 0) return
    const inStock = new Set(eligible.map((row) => row.marketingEntityId))
    const kept = pairs.filter(([a, b]) => inStock.has(a) && inStock.has(b))
    if (kept.length !== pairs.length) setPairs(kept)
  }, [loaded, loading, eligible, pairs, setPairs])

  function suggest(rounds = START_ROUNDS) {
    const rows = eligible
      .filter((row) => row.sourceImageUrls.length > 0 || row.cutoutUrl)
      .map((row) => ({ id: row.marketingEntityId, category: row.category ?? null, vibe: row.vibe ?? null }))
    const next = suggestPairs(rows, rounds)
    if (next.length === 0) toast.message("Not enough pieces with photos to pair up yet.")
    setPairs(next)
  }

  // First visit with nothing chosen: pair some up.
  const suggested = useRef(false)
  useEffect(() => {
    if (suggested.current || !loaded || loading || pairs.length > 0 || eligible.length < 2) return
    suggested.current = true
    suggest()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded, loading, pairs.length, eligible.length])

  const side = (story: KitStory | undefined): ThisOrThatSide => ({
    imageUrl: story && (story.cutoutUrl || cutoutFailed[story.row.marketingEntityId]) ? story.imageUrl : null,
    designer: story?.designer ?? "",
    detail: story ? [story.category, story.sizeLabel].filter(Boolean).join(" · ") || null : null,
    price: story ? money(story.row.price) : null,
  })

  const rounds = pairs.map(([a, b]) => ({ a: stories.get(a), b: stories.get(b) }))
  const waiting = rounds.some((r) => !r.a || !r.b || (!r.a.cutoutUrl && !cutoutFailed[r.a.row.marketingEntityId]) || (!r.b.cutoutUrl && !cutoutFailed[r.b.row.marketingEntityId]))

  const options: PickerOption[] = useMemo(
    () =>
      eligible.flatMap((row) => {
        if (pieceIds.includes(row.marketingEntityId)) return []
        const story = stories.get(row.marketingEntityId)
        const image = story?.cutoutUrl ?? row.sourceImageUrls[0] ?? null
        return [
          {
            id: row.marketingEntityId,
            brand: story?.designer ?? row.brand ?? "",
            title: row.title,
            detail: [formatSizeForText(row.size), money(row.price), row.vibe].filter(Boolean).join(" · "),
            thumb: image ? proxiedImageUrl(image, entityId) : null,
            searchText: [row.title, row.brand, row.description, row.category, row.vibe, row.size].filter(Boolean).join(" "),
          },
        ]
      }),
    [eligible, pieceIds, stories, entityId]
  )

  function setSide(round: number, index: 0 | 1, id: string) {
    setPairs(pairs.map((pair, n) => (n === round ? ((index === 0 ? [id, pair[1]] : [pair[0], id]) as Pair) : pair)))
  }

  function addRound(id: string) {
    const partner = options.find((option) => option.id !== id)
    if (!partner) return
    setPairs([...pairs, [id, partner.id]])
  }

  function caption(): string {
    if (directorCaption.trim()) return directorCaption.trim()
    const lines = rounds.map((r, n) => `Round ${n + 1}: A ${r.a?.designer ?? ""} or B ${r.b?.designer ?? ""}`)
    return [
      "Shall we play this or that?",
      "",
      ...lines,
      "",
      "Comment your picks, A or B for every round. Every piece is on our racks right now: shop through the link in bio or come see them in store.",
    ].join("\n")
  }

  async function sendToStudio() {
    setSending(true)
    try {
      const urls: string[] = []
      for (const node of slideNodes.current.slice(0, rounds.length + 2)) {
        if (!node) continue
        const { blob } = await bakeStoryPng(node)
        urls.push(await uploadRenderedPng(blob, entityId))
      }
      if (urls.length < 3) throw new Error("Add a round first.")
      await out.sendOut({
        urls,
        caption: caption(),
        story: () => bakeStoryFrames(storyNodes.current.slice(0, rounds.length), entityId),
      })
      setSending(false)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Couldn't prepare the slides.")
      setSending(false)
    }
  }

  async function saveStory(index: number) {
    const node = storyNodes.current[index]
    if (!node) return
    setSavingStory(index)
    try {
      const baked = await bakeStoryPng(node)
      const result = await shareOrDownloadStory({ ...baked, filename: `wls-this-or-that-${index + 1}.png` })
      if (result === "downloaded") toast.success("Story image saved. Add a poll sticker in the middle.")
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Couldn't save the image.")
    } finally {
      setSavingStory(null)
    }
  }

  if (!isWls) {
    return (
      <div className="border-2 border-mad-black bg-white p-6 font-typewriter text-sm">
        This or that is only for Worn Label Society. Switch brand in the top bar.
      </div>
    )
  }

  const wordsFields = (label: string, value: Words, onChange: (next: Words) => void) => (
    <fieldset className="grid gap-1.5">
      <legend className="font-typewriter text-xs uppercase tracking-widest">{label}</legend>
      <input value={value.kicker} maxLength={30} onChange={(e) => onChange({ ...value, kicker: e.target.value })} aria-label={`${label}: small line`} className="h-9 border-2 border-mad-black/40 bg-white px-2 text-sm" />
      <input value={value.headline} maxLength={30} onChange={(e) => onChange({ ...value, headline: e.target.value })} aria-label={`${label}: headline`} className="h-9 border-2 border-mad-black bg-white px-2 text-sm" />
      <input value={value.line} maxLength={50} onChange={(e) => onChange({ ...value, line: e.target.value })} aria-label={`${label}: bottom line`} className="h-9 border-2 border-mad-black/40 bg-white px-2 text-sm" />
    </fieldset>
  )

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto">
      <header className="flex flex-wrap items-end justify-between gap-3 border-b-2 border-mad-black pb-3">
        <div>
          <p className="font-typewriter text-[10px] uppercase tracking-widest text-mad-black/60">Carousel and Stories · get people talking</p>
          <h1 className="brand-typewriter text-xl">This or that</h1>
          <p className="mt-1 max-w-xl text-sm text-mad-black/70">
            An opening card, then two pieces side by side for each round, and a closing card. The Stories stack the pair with room
            for a poll sticker.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={showPrice} onChange={(e) => setShowPrice(e.target.checked)} className="size-4 accent-black" />
            Show prices
          </label>
          <div className="flex items-center gap-1.5" role="group" aria-label="Background">
            {kit.map((bg) => (
              <button
                key={bg.id}
                type="button"
                onClick={() => setBackgroundId(bg.id)}
                title={bg.name}
                aria-label={`Use ${bg.name}`}
                aria-pressed={bg.id === background.id}
                className={cn("relative size-8 rounded-full border border-black/15", bg.id === background.id && "ring-2 ring-mad-black ring-offset-2")}
                style={{ background: bg.color }}
              >
                {bg.id === background.id ? <Check className="absolute inset-0 m-auto size-3.5" style={{ color: bg.text_color }} aria-hidden /> : null}
              </button>
            ))}
          </div>
          <Button type="button" variant="outline" className="border-2 border-mad-black" disabled={loading} onClick={() => void reload()}>
            {loading ? <Loader2 className="mr-2 size-4 animate-spin" /> : <RefreshCw className="mr-2 size-4" />}
            Reload
          </Button>
          <Button data-auto-send
            type="button"
            className="border-2 border-mad-black bg-mad-black text-mad-white"
            disabled={rounds.length === 0 || waiting || sending}
            onClick={() => void sendToStudio()}
            title={waiting ? "Waiting for cutouts" : "Open the carousel in Studio"}
          >
            {sending ? <Loader2 className="mr-2 size-4 animate-spin" /> : <ArrowRight className="mr-2 size-4" />}
            {sending ? "Preparing slides…" : out.label}
          </Button>
        </div>
      </header>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,320px)_minmax(0,1fr)]">
        <div className="grid content-start gap-5">
          <section aria-labelledby="tot-rounds" className="grid gap-2">
            <div className="flex items-center justify-between">
              <h2 id="tot-rounds" className="font-typewriter text-xs uppercase tracking-widest">Rounds · {rounds.length}</h2>
              <button type="button" onClick={() => suggest(Math.max(pairs.length, START_ROUNDS))} className="inline-flex items-center gap-1 text-xs underline underline-offset-2" disabled={!loaded}>
                <Shuffle className="size-3.5" aria-hidden /> New pairs
              </button>
            </div>
            {!loaded ? (
              <p className="flex items-center gap-2 text-xs text-mad-black/60">
                <Loader2 className="size-3.5 animate-spin" aria-hidden /> Loading stock from the website…
              </p>
            ) : null}
            <ol className="grid gap-2">
              {rounds.map((r, n) => (
                <li key={`${pairs[n][0]}-${pairs[n][1]}`} className="grid gap-1.5 border border-mad-black/20 bg-white p-2 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-typewriter uppercase tracking-widest">Round {n + 1}</span>
                    <span className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => setPairs(pairs.map((p, i) => (i === n ? ([p[1], p[0]] as Pair) : p)))}
                        title="Swap A and B"
                        aria-label={`Swap A and B in round ${n + 1}`}
                        className="grid size-7 place-items-center border border-mad-black/30 hover:border-mad-black"
                      >
                        <ArrowRightLeft className="size-3.5" aria-hidden />
                      </button>
                      <button
                        type="button"
                        onClick={() => setPairs(pairs.filter((_, i) => i !== n))}
                        className="inline-flex items-center gap-1 border border-mad-black/30 px-1.5 py-1 hover:border-mad-black"
                      >
                        <X className="size-3.5" aria-hidden /> Remove
                      </button>
                    </span>
                  </div>
                  {([0, 1] as const).map((index) => {
                    const story = index === 0 ? r.a : r.b
                    return (
                      <div key={index} className="flex items-center gap-2">
                        <span className="grid size-6 shrink-0 place-items-center rounded-full bg-mad-black text-[11px] font-bold text-mad-white">{index === 0 ? "A" : "B"}</span>
                        <span className="min-w-0 flex-1 truncate">
                          {story ? (
                            <>
                              <span className="font-medium">{story.designer}</span> {story.category ? `· ${story.category}` : ""}
                            </>
                          ) : (
                            "Loading piece"
                          )}
                        </span>
                        <PiecePicker label="piece" swapping options={options} onPick={(id) => setSide(n, index, id)} />
                      </div>
                    )
                  })}
                </li>
              ))}
            </ol>
            {loaded && rounds.length < MAX_ROUNDS ? (
              <div className="flex items-center gap-2">
                <Plus className="size-3.5" aria-hidden />
                <PiecePicker label="piece" adding addText="Add a round" options={options} onPick={addRound} />
              </div>
            ) : null}
          </section>

          {wordsFields("Opening card", title, setTitle)}
          {wordsFields("Closing card", end, setEnd)}

          <label className="grid gap-1.5">
            <span className="font-typewriter text-xs uppercase tracking-widest">Caption</span>
            <textarea
              value={directorCaption || caption()}
              onChange={(e) => setDirectorCaption(e.target.value)}
              rows={6}
              className="border-2 border-mad-black/30 bg-white px-2 py-1 text-sm"
            />
            {directorCaption ? (
              <button type="button" onClick={() => setDirectorCaption("")} className="justify-self-start text-xs underline underline-offset-2">
                Reset to the usual caption
              </button>
            ) : null}
          </label>
        </div>

        <div className="grid content-start gap-6">
          <section aria-labelledby="tot-carousel" className="grid gap-3">
            <h2 id="tot-carousel" className="font-typewriter text-xs uppercase tracking-widest">Carousel · {rounds.length + 2} slides</h2>
            <ol className="grid grid-cols-2 gap-4 sm:grid-cols-3">
              <li className="min-w-0">
                <ThisOrThatTitle
                  ref={(node) => {
                    slideNodes.current[0] = node
                  }}
                  background={background}
                  brandName={entityName}
                  {...title}
                  className="rounded-sm shadow-md"
                />
              </li>
              {rounds.map((r, n) => (
                <li key={n} className="min-w-0">
                  <ThisOrThatRound
                    ref={(node) => {
                      slideNodes.current[n + 1] = node
                    }}
                    background={background}
                    brandName={entityName}
                    a={side(r.a)}
                    b={side(r.b)}
                    round={n + 1}
                    rounds={rounds.length}
                    showPrice={showPrice}
                    className="rounded-sm shadow-md"
                  />
                </li>
              ))}
              <li className="min-w-0">
                <ThisOrThatTitle
                  ref={(node) => {
                    slideNodes.current[rounds.length + 1] = node
                  }}
                  background={background}
                  brandName={entityName}
                  {...end}
                  className="rounded-sm shadow-md"
                />
              </li>
            </ol>
          </section>

          {rounds.length > 0 ? (
            <section aria-labelledby="tot-stories" className="grid gap-3">
              <h2 id="tot-stories" className="font-typewriter text-xs uppercase tracking-widest">Stories · add a poll sticker in the middle</h2>
              <ul className="flex snap-x gap-4 overflow-x-auto pb-2">
                {rounds.map((r, n) => (
                  <li key={n} className="flex w-[200px] shrink-0 snap-start flex-col gap-2">
                    <ThisOrThatRound
                      ref={(node) => {
                        storyNodes.current[n] = node
                      }}
                      story
                      background={background}
                      brandName={entityName}
                      a={side(r.a)}
                      b={side(r.b)}
                      round={n + 1}
                      rounds={rounds.length}
                      showPrice={showPrice}
                      className="rounded-md shadow-md"
                    />
                    <button
                      type="button"
                      onClick={() => void saveStory(n)}
                      disabled={waiting || savingStory != null}
                      className="flex h-8 items-center justify-center gap-1.5 bg-mad-black text-xs text-mad-white disabled:opacity-40"
                    >
                      {savingStory === n ? <Loader2 className="size-3.5 animate-spin" aria-hidden /> : <Share2 className="size-3.5" aria-hidden />}
                      Story
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
        </div>
      </div>
    </div>
  )
}
