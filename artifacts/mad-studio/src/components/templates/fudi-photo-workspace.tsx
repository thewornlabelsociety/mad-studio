"use client"

import { useEffect, useRef, useState } from "react"
import { AtSign, Check, Copy, Download, ImagePlus, Loader2, Share2, Sparkles, X } from "lucide-react"
import { toast } from "sonner"

import { useSlidesOut } from "@/components/planner/day-draft-target"
import { Button } from "@/components/ui/button"
import { captionFromFudi, captionNamesEatery, cleanHandle, eateryKey, eateryPin, taggedEatery, withEateryTag } from "@/lib/director/fudi-eatery-tag"
import { fudiPhotoKey, type FudiPhoto, type FudiPhotoDraft } from "@/lib/director/fudi-photo-handoff"
import { proxiedImageUrl, uploadRenderedPng } from "@/lib/studio/final-artwork"
import { bakeStoryPng, onTouchDevice, shareOrDownloadStory } from "@/lib/templates/use-kit-stories"
import { useBrandSetting } from "@/lib/use-brand-setting"
import { useRememberedState } from "@/lib/use-remembered-state"
import { cn } from "@/lib/utils"

const INK = "#0A0A0A"
const LIME = "#CCFF00"
const PINK = "#FF007F"

type Look = "lime" | "white" | "pink"
type Place = "top" | "middle" | "bottom"
type Format = "post" | "story"

const LOOKS: Array<{ id: Look; label: string }> = [
  { id: "lime", label: "Lime band" },
  { id: "white", label: "Big white" },
  { id: "pink", label: "Pink tag" },
]
const PLACES: Array<{ id: Place; label: string }> = [
  { id: "top", label: "Top" },
  { id: "middle", label: "Middle" },
  { id: "bottom", label: "Bottom" },
]

/** Lines that suit the time of day, for when the draft's own don't land. */
function momentLines(now = new Date()): string[] {
  const h = now.getHours()
  const day = now.getDay()
  const always = ["Worth leaving home for.", "Found on FÜDI."]
  if (h < 11) return ["Coffee first?", "Brunch, anyone?", ...always]
  if (h < 14) return ["Lunch, sorted.", "What's for lunch?", ...always]
  if (h < 18) return [day === 5 ? "Knock-off drinks?" : "Afternoon drinks, anyone?", "Something sweet?", ...always]
  return ["Dinner plans?", "Not cooking tonight?", ...always]
}

const EMPTY: FudiPhotoDraft = { photos: [], line: "", subline: "", suggestions: [], caption: "", format: "post", themeName: "Post" }

function readHandoff(entityId: string): FudiPhotoDraft | null {
  try {
    const raw = window.localStorage.getItem(fudiPhotoKey(entityId))
    return raw ? ({ ...EMPTY, ...(JSON.parse(raw) as Partial<FudiPhotoDraft>) } as FudiPhotoDraft) : null
  } catch {
    return null
  }
}

/** The photo with its line on it, at any width; saved at 1080 wide. */
function PhotoCard({
  photo,
  entityId,
  line,
  subline,
  look,
  place,
  format,
  logoUrl = null,
}: {
  photo: FudiPhoto | null
  entityId: string
  /** The brand's own logo from Brand and settings; the FÜDI wordmark in text when there's none. */
  logoUrl?: string | null
  line: string
  subline: string
  look: Look
  place: Place
  format: Format
}) {
  const story = format === "story"
  const align = place === "top" ? "justify-start" : place === "middle" ? "justify-center" : "justify-end"
  // Stories keep the top and bottom clear of Instagram's own bars.
  const pad = story ? "px-[7%] pt-[18%] pb-[22%]" : "p-[7%]"
  return (
    <div
      data-artwork
      className="relative w-full overflow-hidden"
      style={{ aspectRatio: story ? "9 / 16" : "4 / 5", background: INK, containerType: "inline-size" }}
    >
      {photo ? (
        <img src={proxiedImageUrl(photo.image, entityId)} crossOrigin="anonymous" alt="" className="absolute inset-0 size-full object-cover" />
      ) : (
        <div className="absolute inset-0 grid place-items-center text-[4cqw] text-white/50">Pick a photo</div>
      )}
      {look === "white" ? (
        <div
          className="absolute inset-0"
          style={{
            background:
              place === "top"
                ? "linear-gradient(180deg, rgba(0,0,0,.55) 0%, rgba(0,0,0,0) 45%)"
                : place === "middle"
                  ? "rgba(0,0,0,.28)"
                  : "linear-gradient(0deg, rgba(0,0,0,.6) 0%, rgba(0,0,0,0) 50%)",
          }}
        />
      ) : null}
      <div className={cn("absolute inset-0 flex flex-col", align, pad)}>
        {line.trim() ? (
          look === "lime" ? (
            <div className="self-start" style={{ maxWidth: "88%" }}>
              <p
                className="inline px-[2.2cqw] py-[0.6cqw] font-extrabold leading-[1.28] [box-decoration-break:clone]"
                style={{ background: LIME, color: INK, fontSize: "7.6cqw", fontFamily: "Inter, 'Helvetica Neue', Arial, sans-serif", letterSpacing: "-0.02em" }}
              >
                {line}
              </p>
              {subline.trim() ? (
                <p className="mt-[2cqw] inline-block px-[2cqw] py-[0.8cqw] font-semibold" style={{ background: INK, color: "#fff", fontSize: "3.6cqw" }}>
                  {subline}
                </p>
              ) : null}
            </div>
          ) : look === "white" ? (
            <div style={{ maxWidth: "92%" }}>
              <p
                className="font-extrabold leading-[1.02] text-white"
                style={{ fontSize: "10cqw", fontFamily: "Inter, 'Helvetica Neue', Arial, sans-serif", letterSpacing: "-0.03em", textShadow: "0 0.4cqw 2cqw rgba(0,0,0,.35)" }}
              >
                {line}
              </p>
              {subline.trim() ? (
                <p className="mt-[2.4cqw] font-semibold" style={{ color: LIME, fontSize: "4cqw" }}>
                  {subline}
                </p>
              ) : null}
            </div>
          ) : (
            <div className="self-start" style={{ maxWidth: "80%" }}>
              <p
                className="inline-block -rotate-2 rounded-[1.6cqw] px-[3cqw] py-[1.6cqw] font-extrabold leading-[1.12]"
                style={{ background: PINK, color: "#fff", fontSize: "6.4cqw", fontFamily: "Inter, 'Helvetica Neue', Arial, sans-serif", letterSpacing: "-0.015em" }}
              >
                {line}
              </p>
              {subline.trim() ? (
                <p className="mt-[2.4cqw] inline-block rounded-[1.2cqw] px-[2.4cqw] py-[1cqw] font-semibold" style={{ background: "#fff", color: INK, fontSize: "3.6cqw" }}>
                  {subline}
                </p>
              ) : null}
            </div>
          )
        ) : null}
      </div>
      {logoUrl ? (
        <img
          src={proxiedImageUrl(logoUrl, entityId)}
          crossOrigin="anonymous"
          alt="FÜDI"
          className="absolute object-contain"
          style={{ right: "5%", top: story ? "6%" : "5%", height: "7cqw", maxWidth: "26%" }}
        />
      ) : (
        <p
          className="absolute font-extrabold tracking-tight"
          style={{ right: "5%", top: story ? "6%" : "5%", color: "#fff", fontSize: "3.4cqw", textShadow: "0 0.3cqw 1.2cqw rgba(0,0,0,.5)" }}
        >
          FÜDI
        </p>
      )}
    </div>
  )
}

/**
 * FÜDI's photo maker: a real photo from the feed with a short line on it, and
 * a caption that sends people into the app. Suggested lines to tap, all of it
 * editable.
 */
export function FudiPhotoWorkspace({ entityId, logoUrl = null }: { entityId: string; logoUrl?: string | null }) {
  const out = useSlidesOut(entityId)
  const base = `mad.fudiPhotoWork.${entityId}`
  const [photos, setPhotos] = useRememberedState<FudiPhoto[]>(`${base}.photos`, [])
  const [photoId, setPhotoId] = useRememberedState<string | null>(`${base}.photo`, null)
  const [line, setLine] = useRememberedState<string>(`${base}.line`, "")
  const [subline, setSubline] = useRememberedState<string>(`${base}.subline`, "")
  const [suggestions, setSuggestions] = useRememberedState<string[]>(`${base}.suggestions`, [])
  const [caption, setCaption] = useRememberedState<string>(`${base}.caption`, "")
  const [format, setFormat] = useRememberedState<Format>(`${base}.format`, "post")
  const [look, setLook] = useRememberedState<Look>(`${base}.look`, "lime")
  const [place, setPlace] = useRememberedState<Place>(`${base}.place`, "bottom")
  const [title, setTitle] = useRememberedState<string>(`${base}.title`, "FÜDI post")
  // Eatery handles you've tagged before, by the place's name on FÜDI, saved on the brand.
  const [eateries, setEateries] = useBrandSetting<Record<string, string>>(
    entityId,
    "fudi_eatery_handles",
    `mad.fudiEateries.${entityId}`,
    {}
  )
  const [eateryInput, setEateryInput] = useState("")
  // Venues that said yes to collab invites (Brand › Socials › Collab venues).
  const [collabHandles, setCollabHandles] = useState<Set<string> | null>(null)
  useEffect(() => {
    fetch(`/api/social/collabs?entityId=${encodeURIComponent(entityId)}&light=1`)
      .then((r) => (r.ok ? r.json() : { venues: [] }))
      .then((body: { venues?: Array<{ instagram_handle: string; collab_ok: boolean }> }) =>
        setCollabHandles(new Set((body.venues ?? []).filter((v) => v.collab_ok).map((v) => v.instagram_handle.toLowerCase())))
      )
      .catch(() => setCollabHandles(new Set()))
  }, [entityId])
  const [feed, setFeed] = useState<FudiPhoto[] | null>(null)
  const [picking, setPicking] = useState(false)
  const [busy, setBusy] = useState<"send" | "save" | null>(null)
  const [onPhone] = useState(onTouchDevice)
  const postNode = useRef<HTMLDivElement | null>(null)
  const storyNode = useRef<HTMLDivElement | null>(null)

  // A draft handed over from Today replaces whatever was here.
  useEffect(() => {
    const handed = readHandoff(entityId)
    if (!handed) return
    try {
      window.localStorage.removeItem(fudiPhotoKey(entityId))
    } catch {
      // ignore
    }
    setPhotos(handed.photos)
    setPhotoId(handed.photos[0]?.id ?? null)
    setLine(handed.line)
    setSubline(handed.subline)
    setSuggestions(handed.suggestions)
    setCaption(handed.caption)
    setFormat(handed.format)
    setTitle(handed.themeName)
    if (handed.photos.length === 0) setPicking(true)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entityId])

  // What's on FÜDI now, for picking another photo.
  useEffect(() => {
    if (!picking || feed) return
    fetch(`/api/director/brief?entityId=${encodeURIComponent(entityId)}`)
      .then((r) => r.json())
      .then((body: { photos?: Array<FudiPhoto & { type?: string | null }> }) => setFeed(body.photos ?? []))
      .catch(() => setFeed([]))
  }, [picking, feed, entityId])

  const photo = photos.find((p) => p.id === photoId) ?? photos[0] ?? null
  const tagged = taggedEatery(caption)
  const placeName = photo?.place?.trim() || null
  const knownHandles = [...new Set(Object.values(eateries))].slice(0, 8)

  // The eatery tags itself: its handle from FÜDI, else the one you used for this place before
  // (however FÜDI spells the place), else its name until you add the handle.
  const autoHandle =
    cleanHandle(photo?.instagram ?? "") ||
    (placeName ? eateries[eateryKey(placeName)] ?? eateries[placeName.toLowerCase()] ?? "" : "")
  useEffect(() => {
    if (!autoHandle && !placeName) return
    setCaption((current) => withEateryTag(current, autoHandle, placeName ?? ""))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [photo?.id, autoHandle, placeName])

  /** Tag the eatery in the caption, and remember its handle for next time. */
  function tagEatery(raw: string) {
    const handle = cleanHandle(raw)
    setCaption((current) => withEateryTag(current, handle, handle ? "" : placeName ?? ""))
    setEateryInput("")
    if (!handle) return
    setEateries((current) => ({ ...current, [placeName ? eateryKey(placeName) : handle.toLowerCase()]: handle }))
  }
  const lines = [...new Set([...suggestions, ...momentLines()].map((x) => x.trim()).filter(Boolean))].slice(0, 8)

  function choose(p: FudiPhoto) {
    // A photo from another place gets a caption in FÜDI's own words for it, not the old one.
    if (p.place && p.about && !captionNamesEatery(caption, p.place)) setCaption(captionFromFudi(p.about))
    // A post has one photo: the new one takes the place of the one in use.
    setPhotos((list) => [p, ...list.filter((x) => x.id !== p.id && x.id !== photo?.id)].slice(0, 6))
    setPhotoId(p.id)
    setPicking(false)
  }

  /** Take a photo off the list; the next one left takes its place, or pick a new one. */
  function remove(id: string) {
    const left = photos.filter((x) => x.id !== id)
    setPhotos(left)
    if (id === photo?.id) setPhotoId(left[0]?.id ?? null)
    if (left.length === 0) setPicking(true)
  }

  async function send() {
    const node = format === "story" ? storyNode.current : postNode.current
    if (!node || !photo) {
      toast.error("Pick a photo first.")
      return
    }
    setBusy("send")
    try {
      const { blob } = await bakeStoryPng(node)
      const url = await uploadRenderedPng(blob, entityId)
      await out.sendOut({
        urls: [url],
        caption,
        title,
        kind: "fudi_photo",
        story: async () => {
          if (!storyNode.current) return []
          const story = await bakeStoryPng(storyNode.current)
          return [await uploadRenderedPng(story.blob, entityId)]
        },
      })
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Couldn't make the image.")
    } finally {
      setBusy(null)
    }
  }

  async function save() {
    const node = format === "story" ? storyNode.current : postNode.current
    if (!node || !photo) return
    setBusy("save")
    try {
      const baked = await bakeStoryPng(node)
      const result = await shareOrDownloadStory({ ...baked, filename: `fudi-${format}.png` })
      if (result === "downloaded") toast.success("Image downloaded.")
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Couldn't save the image.")
    } finally {
      setBusy(null)
    }
  }

  async function copyCaption() {
    try {
      await navigator.clipboard.writeText(caption)
      toast.success("Caption copied.")
    } catch {
      toast.error("Couldn't copy. Select the caption and copy it.")
    }
  }

  const chip = (on: boolean) =>
    cn(
      "h-8 border border-mad-black/40 px-3 text-xs font-semibold hover:border-mad-black",
      on && "border-mad-black bg-mad-black text-mad-white hover:border-mad-black"
    )

  return (
    <div className="grid min-h-0 flex-1 gap-5 overflow-y-auto py-3 lg:grid-cols-[minmax(0,26rem)_minmax(0,1fr)]">
      <div className="grid content-start gap-3">
        <div>
          <p className="font-typewriter text-[0.72rem] font-bold tracking-widest text-mad-vermillion uppercase">FÜDI photo post</p>
          <h1 className="font-typewriter text-xl font-bold uppercase">{title}</h1>
        </div>
        <div className={cn("mx-auto w-full", format === "story" ? "max-w-[18rem]" : "max-w-[26rem]")}>
          <div ref={format === "post" ? postNode : storyNode}>
            <PhotoCard photo={photo} entityId={entityId} line={line} subline={subline} look={look} place={place} format={format} logoUrl={logoUrl} />
          </div>
        </div>
        {/* The other shape, kept ready so the Story version can be offered too. */}
        <div aria-hidden className="pointer-events-none fixed top-0 -left-[10000px] w-[360px]">
          <div ref={format === "post" ? storyNode : postNode}>
            <PhotoCard photo={photo} entityId={entityId} line={line} subline={subline} look={look} place={place} format={format === "post" ? "story" : "post"} />
          </div>
        </div>
      </div>

      <div className="grid content-start gap-4">
        <section className="grid gap-2">
          <h2 className="font-typewriter text-xs font-bold tracking-widest uppercase">Photo</h2>
          <div className="flex flex-wrap gap-2">
            {photos.map((p) => (
              <div key={p.id} className="relative">
                <button
                  type="button"
                  onClick={() => setPhotoId(p.id)}
                  title={p.id === photo?.id ? `${p.title} (in the post)` : `Use ${p.title} instead`}
                  className={cn("relative block size-16 overflow-hidden border-2", p.id === photo?.id ? "border-mad-black" : "border-transparent opacity-60 hover:opacity-100")}
                >
                  <img src={proxiedImageUrl(p.image, entityId)} alt={p.title} className="size-full object-cover" />
                  {p.id === photo?.id ? <Check className="absolute right-0.5 bottom-0.5 size-3.5 rounded-full bg-mad-lime p-0.5" aria-hidden /> : null}
                </button>
                <button
                  type="button"
                  onClick={() => remove(p.id)}
                  aria-label={`Remove ${p.title}`}
                  title="Remove this photo"
                  className="absolute -top-1.5 -right-1.5 grid size-5 place-items-center rounded-full border border-mad-black bg-mad-white text-mad-black hover:bg-mad-vermillion hover:text-mad-white"
                >
                  <X className="size-3" aria-hidden />
                </button>
              </div>
            ))}
            <button type="button" onClick={() => setPicking((v) => !v)} className="grid size-16 place-items-center border border-dashed border-mad-black/40 text-[11px] font-semibold hover:border-mad-black">
              <ImagePlus className="size-4" aria-hidden />
              {photo ? "Swap photo" : "From FÜDI"}
            </button>
          </div>
          <p className="text-xs text-mad-black/60">
            {photos.length > 1
              ? "The post uses the ticked photo only. The others are spares: tap one to use it instead, or remove it."
              : "One photo per post. Swap it for another from FÜDI, or remove it."}
          </p>
          {picking ? (
            <div className="grid gap-2 border border-mad-black/20 p-2">
              {!feed ? (
                <p className="flex items-center gap-2 text-sm text-neutral-500"><Loader2 className="size-4 animate-spin" aria-hidden /> Loading what's on FÜDI</p>
              ) : feed.length === 0 ? (
                <p className="text-sm text-neutral-500">Nothing current on FÜDI yet. The morning pull brings in new deals, events and posts.</p>
              ) : (
                <div className="grid grid-cols-4 gap-2 sm:grid-cols-6">
                  {feed.map((p) => (
                    <button key={p.id} type="button" onClick={() => choose(p)} title={`${p.title}${p.place ? `, ${p.place}` : ""}`} className="aspect-square overflow-hidden border border-transparent hover:border-mad-black">
                      <img src={proxiedImageUrl(p.image, entityId)} alt={p.title} className="size-full object-cover" />
                    </button>
                  ))}
                </div>
              )}
            </div>
          ) : null}
        </section>

        <section className="grid gap-2">
          <h2 className="font-typewriter text-xs font-bold tracking-widest uppercase">Words on the photo</h2>
          <input value={line} onChange={(e) => setLine(e.target.value.slice(0, 60))} placeholder="Afternoon drinks, anyone?" className="h-10 border border-mad-black/40 px-3 text-base" />
          <div className="flex flex-wrap gap-1.5">
            <Sparkles className="mt-1.5 size-3.5 text-neutral-500" aria-label="Suggestions" />
            {lines.map((s) => (
              <button key={s} type="button" onClick={() => setLine(s)} className={cn("rounded-full border px-2.5 py-1 text-xs", s === line ? "border-mad-black bg-mad-lime" : "border-mad-black/30 hover:border-mad-black")}>
                {s}
              </button>
            ))}
          </div>
          <input value={subline} onChange={(e) => setSubline(e.target.value.slice(0, 60))} placeholder="Small line, e.g. Roost, until 6pm (optional)" className="h-9 border border-mad-black/40 px-3 text-sm" />
        </section>

        <section className="grid gap-2">
          <h2 className="font-typewriter text-xs font-bold tracking-widest uppercase">Look</h2>
          <div className="flex flex-wrap gap-1.5">
            {LOOKS.map((l) => <button key={l.id} type="button" onClick={() => setLook(l.id)} className={chip(look === l.id)}>{l.label}</button>)}
            <span className="w-2" />
            {PLACES.map((p) => <button key={p.id} type="button" onClick={() => setPlace(p.id)} className={chip(place === p.id)}>{p.label}</button>)}
          </div>
          <div className="flex gap-1.5" role="group" aria-label="Shape">
            <button type="button" onClick={() => setFormat("post")} className={chip(format === "post")}>Feed post</button>
            <button type="button" onClick={() => setFormat("story")} className={chip(format === "story")}>Story</button>
          </div>
        </section>

        <section className="grid gap-2">
          <h2 className="font-typewriter text-xs font-bold tracking-widest uppercase">Tag the eatery</h2>
          {tagged ? (
            <div className="flex items-center gap-2 text-sm">
              <span className="inline-flex items-center gap-1 border border-mad-black px-2 py-1 font-semibold">
                <AtSign className="size-3.5" aria-hidden />
                {tagged}
              </span>
              <button type="button" onClick={() => tagEatery("")} aria-label="Take the eatery tag off" className="inline-flex size-7 items-center justify-center border border-mad-black/40 hover:border-mad-black">
                <X className="size-3.5" aria-hidden />
              </button>
            </div>
          ) : (
            <form
              className={cn("grid gap-2", placeName && "border-2 border-mad-vermillion bg-mad-vermillion/5 p-3")}
              onSubmit={(event) => {
                event.preventDefault()
                tagEatery(eateryInput)
              }}
            >
              {placeName ? (
                <p className="text-sm font-semibold">
                  {placeName} isn't tagged on Instagram yet. Type their Instagram handle and tap Tag.
                </p>
              ) : null}
              <div className="flex gap-2">
              <input
                value={eateryInput}
                onChange={(e) => setEateryInput(e.target.value)}
                placeholder={placeName ? `${placeName}'s Instagram, e.g. @roost` : "Their Instagram, e.g. @roost"}
                aria-label="The eatery's Instagram handle"
                className="h-9 min-w-0 flex-1 border border-mad-black/40 px-3 text-sm"
              />
              <Button type="submit" variant="outline" disabled={!cleanHandle(eateryInput)}>
                Tag
              </Button>
              </div>
            </form>
          )}
          {!tagged && knownHandles.length > 0 ? (
            <div className="flex flex-wrap gap-1.5">
              {knownHandles.map((handle) => (
                <button key={handle} type="button" onClick={() => tagEatery(handle)} className={chip(false)}>
                  @{handle}
                </button>
              ))}
            </div>
          ) : null}
          <p className="text-xs text-mad-black/60">
            {tagged
              ? "Goes at the end of the caption, so it links to them on the feed post. Remembered for next time."
              : eateryPin(caption)
                ? `Until then the caption only names ${eateryPin(caption)}, which doesn't link to them. Their handle is remembered for next time.`
                : "Goes at the end of the caption, so it links to them on the feed post."}
          </p>
          {tagged && collabHandles ? (
            <p className={cn("text-xs", collabHandles.has(tagged.toLowerCase()) && format === "post" ? "font-semibold text-mad-black" : "text-mad-black/60")}>
              {format === "story"
                ? "Stories can't carry a collab invite. Make it a feed post to invite them."
                : collabHandles.has(tagged.toLowerCase())
                  ? `@${tagged} said yes to collabs: they'll get an invite to put this post on their grid too.`
                  : `@${tagged} isn't on your collab list, so no invite. If they've said yes, add them under Brand › Socials.`}
            </p>
          ) : null}
        </section>

        <section className="grid gap-2">
          <div className="flex items-center justify-between">
            <h2 className="font-typewriter text-xs font-bold tracking-widest uppercase">Caption</h2>
            <button type="button" onClick={() => void copyCaption()} className="inline-flex items-center gap-1 text-xs font-semibold hover:underline">
              <Copy className="size-3.5" aria-hidden /> Copy
            </button>
          </div>
          <textarea value={caption} onChange={(e) => setCaption(e.target.value)} rows={7} className="border border-mad-black/40 p-3 text-sm leading-relaxed" />
        </section>

        <div className="flex flex-wrap gap-2">
          <Button data-auto-send type="button" onClick={() => void send()} disabled={busy != null || !photo}>
            {busy === "send" ? <Loader2 className="size-4 animate-spin" aria-hidden /> : null}
            {out.cardLabel}
          </Button>
          <Button type="button" variant="outline" onClick={() => void save()} disabled={busy != null || !photo}>
            {busy === "save" ? <Loader2 className="size-4 animate-spin" aria-hidden /> : onPhone ? <Share2 className="size-4" aria-hidden /> : <Download className="size-4" aria-hidden />}
            Save image
          </Button>
        </div>
      </div>
    </div>
  )
}
