"use client"

import { useEffect, useMemo, useState } from "react"
import { ArrowRight, CalendarCheck, CalendarPlus, Clapperboard, Loader2, X } from "lucide-react"
import { toast } from "sonner"

import { PlatformIcon } from "@/components/ui/app-icons"
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet"
import { buildStudioOptimizationTags, mergeCaptionWithTags, normalizeOptTag } from "@/lib/inventory/optimization-tags"
import { dayLabel, saveDayDrafts, ymdOf, parseYmd, type DayDraft } from "@/lib/planner/day-drafts"
import { cn } from "@/lib/utils"
import { autoBook, readAutoConfig, runAutoSend } from "@/lib/director/auto-book"

export type FinishChannel = DayDraft["platforms"][number]
type Channel = FinishChannel

const CHANNELS: Array<{ id: Channel; label: string; story?: boolean }> = [
  { id: "instagram_feed", label: "Instagram feed" },
  { id: "facebook", label: "Facebook" },
  { id: "tiktok", label: "TikTok photos" },
  { id: "instagram_story", label: "Instagram Story", story: true },
  { id: "facebook_story", label: "Facebook Story", story: true },
]

/** What a template hands over once its slides are made. */
export type FinishRequest = {
  entityId: string
  /** The post type, e.g. "sale_rack"; a new draft of it replaces that day's last one. */
  kind: string
  title: string
  urls: string[]
  caption: string
  /**
   * The template's Story version, made only if Instagram Story is ticked:
   * one frame, or several shown one after another.
   */
  story?: () => Promise<string[]>
  /** The day to start on (the planner's day in its drawer); today otherwise. */
  day?: Date | null
  /** Default time of day. */
  hour: number
  /** After a save, e.g. close the planner drawer and reload the calendar. */
  onSaved?: () => void
  /** "Open in Studio instead": the old hand-off, for anything the panel can't do. */
  onStudio: () => void
  /** Where it starts ticked to go; Instagram feed and Facebook otherwise. */
  channels?: Channel[]
  /** Hashtags to start with, in place of the brand's usual ones. */
  tags?: string[]
  /** Start making the reel straight away (the post was made as a reel). */
  reel?: boolean
}

export type FinishResult = "saved" | "closed" | "studio"

type Pending = FinishRequest & { resolve: (result: FinishResult) => void }

let open: ((request: Pending) => void) | null = null

/**
 * Opens the finish panel and waits until it closes. Every template ends here:
 * pick the day, time and channels, check the caption and hashtags, then add it
 * as a draft to approve or schedule it.
 */
export function requestFinish(request: FinishRequest): Promise<FinishResult> {
  // One-tap approve: book it at the draft's time, no panel.
  if (readAutoConfig()) {
    return autoBook(request).then(
      () => "saved" as const,
      () => "closed" as const
    )
  }
  return new Promise((resolve) => {
    if (!open) {
      // No panel on this page (shouldn't happen inside the app): fall back to Studio.
      request.onStudio()
      resolve("studio")
      return
    }
    open({ ...request, resolve })
  })
}

function pad(n: number) {
  return String(n).padStart(2, "0")
}

/**
 * When it starts set to go out. A day picked on the planner keeps that day:
 * its usual hour, or the next whole hour if that has passed. With no day
 * picked, a passed hour moves to tomorrow (not 10pm tonight).
 */
function startTime(day: Date | null, hour: number): Date {
  const base = day ?? new Date()
  const time = new Date(base.getFullYear(), base.getMonth(), base.getDate(), hour, 0, 0, 0)
  const earliest = Date.now() + 30 * 60 * 1000
  if (time.getTime() >= earliest) return time
  if (!day) {
    time.setDate(time.getDate() + 1)
    return time
  }
  const next = new Date(earliest)
  next.setMinutes(0, 0, 0)
  next.setHours(next.getHours() + 1)
  return next
}

/** One copy per page, in the app shell; templates reach it through requestFinish. */
export function FinishPanelHost({ brandName, industry }: { brandName: string; industry?: string | null }) {
  const [request, setRequest] = useState<Pending | null>(null)
  const [dayKey, setDayKey] = useState("")
  const [time, setTime] = useState("11:00")
  const [channels, setChannels] = useState<Channel[]>(["instagram_feed", "facebook"])
  const [caption, setCaption] = useState("")
  const [tags, setTags] = useState<string[]>([])
  const [newTag, setNewTag] = useState("")
  const [saving, setSaving] = useState<"draft" | "scheduled" | null>(null)
  // A reel made from the Story cards (or the slides), posted beside the feed post.
  const [reelUrl, setReelUrl] = useState<string | null>(null)
  const [reelOn, setReelOn] = useState(false)
  const [makingReel, setMakingReel] = useState(false)
  const [reelTransition, setReelTransition] = useState<"fade" | "slide">("fade")
  const [reelPace, setReelPace] = useState(2.6)

  // One-tap approve: press the template's send button once it's ready.
  useEffect(() => runAutoSend(), [])

  useEffect(() => {
    open = (next) => {
      const start = startTime(next.day ?? null, next.hour)
      setDayKey(ymdOf(start))
      setTime(`${pad(start.getHours())}:${pad(start.getMinutes())}`)
      setChannels(next.channels?.length ? next.channels : ["instagram_feed", "facebook"])
      setCaption(next.caption)
      setTags(
        next.tags?.length
          ? [...new Set(next.tags.map((tag) => normalizeOptTag(tag)).filter((tag): tag is string => Boolean(tag)))]
          : buildStudioOptimizationTags({ brandName, industry, titleHint: next.title })
      )
      setNewTag("")
      setSaving(null)
      setReelUrl(null)
      setReelOn(false)
      setMakingReel(false)
      setRequest(next)
    }
    return () => {
      open = null
    }
  }, [brandName, industry])

  const when = useMemo(() => {
    const day = parseYmd(dayKey)
    const [h, m] = time.split(":").map(Number)
    if (!day || Number.isNaN(h)) return null
    return new Date(day.getFullYear(), day.getMonth(), day.getDate(), h, m || 0)
  }, [dayKey, time])

  function close(result: FinishResult) {
    request?.resolve(result)
    setRequest(null)
  }

  function addTag() {
    const tag = normalizeOptTag(newTag)
    if (tag && !tags.includes(tag)) setTags((current) => [...current, tag])
    setNewTag("")
  }

  // Made as a reel: start making it as the panel opens.
  useEffect(() => {
    if (request?.reel) void makeReel()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [request])

  async function makeReel() {
    if (!request) return
    setMakingReel(true)
    try {
      // Story cards are already 9:16; without them, the slides go in on black.
      const cards = request.story ? await request.story() : request.urls
      if (cards.length === 0) throw new Error("There are no cards to make a reel from yet.")
      const response = await fetch("/api/reels/render", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          entityId: request.entityId,
          cardUrls: cards.slice(0, 12),
          transition: reelTransition,
          secondsPerCard: reelPace,
        }),
      })
      const body = (await response.json().catch(() => ({}))) as { url?: string; error?: string }
      if (!response.ok || !body.url) throw new Error(body.error ?? "Couldn't make the reel.")
      setReelUrl(body.url)
      setReelOn(true)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Couldn't make the reel.")
    } finally {
      setMakingReel(false)
    }
  }

  async function save(status: "draft" | "scheduled") {
    if (!request || !when) return
    if (channels.length === 0 && !(reelOn && reelUrl)) {
      toast.error("Pick at least one place to post.")
      return
    }
    if (status === "scheduled" && when.getTime() < Date.now() + 2 * 60 * 1000) {
      toast.error("That time has passed. Pick a later time to schedule.")
      return
    }
    setSaving(status)
    try {
      const storyChannels: Channel[] = channels.filter((id) => id === "instagram_story" || id === "facebook_story")
      const feed = channels.filter((id) => !storyChannels.includes(id))
      const drafts: DayDraft[] = []
      if (feed.length > 0) {
        drafts.push({
          kind: request.kind,
          platforms: feed,
          title: request.title,
          caption: mergeCaptionWithTags(caption, tags),
          mediaUrls: request.urls,
          hour: when.getHours(),
          time: when,
        })
      }
      // The Story is its own post beside the feed one, made only when ticked.
      if (storyChannels.length > 0 && request.story) {
        const frames = await request.story()
        if (frames.length === 0) throw new Error("The Story isn't ready yet. Try again in a moment.")
        drafts.push({
          kind: `${request.kind}_story`,
          platforms: storyChannels,
          title: `${request.title} Story`,
          caption: "",
          mediaUrls: frames,
          hour: when.getHours(),
          time: when,
        })
      }
      // The reel posts as a video on Instagram (as a Reel) and Facebook.
      if (reelOn && reelUrl) {
        drafts.push({
          kind: `${request.kind}_reel`,
          platforms: ["instagram_feed", "facebook"],
          title: `${request.title} Reel`,
          caption: mergeCaptionWithTags(caption, tags),
          mediaUrls: [reelUrl],
          hour: when.getHours(),
          time: when,
        })
      }
      const { saved } = await saveDayDrafts({ entityId: request.entityId, day: when, status, drafts })
      if (saved.length === 0) {
        toast.message(
          `${dayLabel(when)} already has an approved ${request.title.toLowerCase()}. Unschedule it in the planner, or schedule this one instead.`
        )
        setSaving(null)
        return
      }
      const at = when.toLocaleString("en-NZ", { weekday: "long", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })
      toast.success(status === "draft" ? `Draft added for ${at}. Approve it in the planner.` : `Scheduled for ${at}.`)
      request.onSaved?.()
      close("saved")
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Couldn't save it.")
      setSaving(null)
    }
  }

  const label = "font-typewriter text-[0.7rem] font-bold tracking-wider uppercase"

  return (
    <Sheet open={request != null} onOpenChange={(next) => (next ? null : close("closed"))}>
      <SheetContent className="flex w-full flex-col gap-0 overflow-hidden border-l-2 border-mad-black bg-mad-white p-0 sm:max-w-md">
        {request ? (
          <>
            <SheetHeader className="border-b-2 border-mad-black px-5 py-3 text-left">
              <SheetTitle className="font-typewriter text-sm font-bold tracking-wide uppercase">{request.title}</SheetTitle>
              <SheetDescription className="text-xs text-neutral-600">
                When and where it goes. Add it as a draft to approve on the planner, or schedule it now.
              </SheetDescription>
            </SheetHeader>

            <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-5 py-4">
              <div className="flex snap-x gap-2 overflow-x-auto pb-1">
                {request.urls.map((url, index) => (
                  <img
                    key={`${url}-${index}`}
                    src={url}
                    alt={`Slide ${index + 1}`}
                    className="h-36 w-auto shrink-0 snap-start border-2 border-mad-black object-contain"
                  />
                ))}
              </div>

              <div className="grid grid-cols-2 gap-2">
                <label className="grid gap-1">
                  <span className={label}>Day</span>
                  <input
                    type="date"
                    value={dayKey}
                    onChange={(event) => setDayKey(event.target.value)}
                    className="h-10 border-2 border-mad-black px-2 text-sm"
                  />
                </label>
                <label className="grid gap-1">
                  <span className={label}>Time</span>
                  <input
                    type="time"
                    value={time}
                    step={300}
                    onChange={(event) => setTime(event.target.value)}
                    className="h-10 border-2 border-mad-black px-2 text-sm"
                  />
                </label>
              </div>

              <div className="grid gap-1.5">
                <span className={label}>Post to</span>
                <div className="flex flex-wrap gap-1.5">
                  {CHANNELS.filter((channel) => !channel.story || request.story).map((channel) => {
                    const on = channels.includes(channel.id)
                    return (
                      <button
                        key={channel.id}
                        type="button"
                        aria-pressed={on}
                        onClick={() =>
                          setChannels((current) =>
                            on ? current.filter((id) => id !== channel.id) : [...current, channel.id]
                          )
                        }
                        className={cn(
                          "flex h-9 items-center gap-1.5 border-2 border-mad-black px-2.5 text-xs",
                          on ? "bg-mad-black text-mad-white" : "border-dashed text-mad-black/70 hover:bg-[#F4EFE6]"
                        )}
                      >
                        <PlatformIcon platform={channel.id} className="size-3.5" />
                        {channel.label}
                      </button>
                    )
                  })}
                </div>
              </div>

              <div className="grid gap-1.5">
                <span className={label}>Reel</span>
                <div className="flex flex-wrap items-center gap-3 text-xs">
                  <span className="flex" role="group" aria-label="Between cards">
                    {(["fade", "slide"] as const).map((t) => (
                      <button
                        key={t}
                        type="button"
                        aria-pressed={reelTransition === t}
                        onClick={() => setReelTransition(t)}
                        className={cn("-ml-0.5 border-2 border-mad-black px-2.5 py-1 first:ml-0", reelTransition === t ? "bg-mad-black text-mad-white" : "hover:bg-[#F4EFE6]")}
                      >
                        {t === "fade" ? "Fade" : "Slide"}
                      </button>
                    ))}
                  </span>
                  <label className="flex items-center gap-1.5">
                    Each card
                    <select value={reelPace} onChange={(e) => setReelPace(Number(e.target.value))} className="border-2 border-mad-black bg-mad-white px-1.5 py-1">
                      <option value={2}>2 seconds</option>
                      <option value={2.6}>2.5 seconds</option>
                      <option value={3.5}>3.5 seconds</option>
                      <option value={5}>5 seconds</option>
                    </select>
                  </label>
                </div>
                {reelUrl ? (
                  <div className="flex items-start gap-3">
                    <video src={reelUrl} controls playsInline muted className="h-56 w-auto border-2 border-mad-black bg-black" />
                    <div className="grid gap-2 text-xs">
                      <label className="flex items-center gap-2">
                        <input type="checkbox" checked={reelOn} onChange={(e) => setReelOn(e.target.checked)} className="size-4 accent-black" />
                        Post the reel too (Instagram and Facebook)
                      </label>
                      <a href={reelUrl} download className="underline underline-offset-2">Download the video</a>
                      <button type="button" onClick={() => void makeReel()} disabled={makingReel} className="justify-self-start underline underline-offset-2">
                        Make it again
                      </button>
                    </div>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => void makeReel()}
                    disabled={makingReel}
                    className="flex h-9 items-center gap-1.5 justify-self-start border-2 border-mad-black px-3 text-xs hover:bg-[#F4EFE6] disabled:opacity-60"
                  >
                    {makingReel ? <Loader2 className="size-3.5 animate-spin" aria-hidden /> : <Clapperboard className="size-3.5" aria-hidden />}
                    {makingReel ? "Making the reel…" : "Make a reel from these cards"}
                  </button>
                )}
              </div>

              <label className="grid gap-1">
                <span className={label}>Caption</span>
                <textarea
                  value={caption}
                  onChange={(event) => setCaption(event.target.value)}
                  rows={6}
                  className="w-full border-2 border-mad-black p-2 text-sm leading-relaxed"
                />
              </label>

              <div className="grid gap-1.5">
                <span className={label}>Hashtags</span>
                <div className="flex flex-wrap gap-1.5">
                  {tags.map((tag) => (
                    <span key={tag} className="flex h-7 items-center gap-1 rounded-full border border-mad-black/40 pl-2.5 pr-1 text-xs">
                      #{tag}
                      <button
                        type="button"
                        onClick={() => setTags((current) => current.filter((t) => t !== tag))}
                        title={`Remove #${tag}`}
                        aria-label={`Remove #${tag}`}
                        className="flex size-5 items-center justify-center rounded-full hover:bg-mad-black hover:text-mad-white"
                      >
                        <X className="size-3" aria-hidden />
                      </button>
                    </span>
                  ))}
                  <input
                    value={newTag}
                    onChange={(event) => setNewTag(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter" || event.key === ",") {
                        event.preventDefault()
                        addTag()
                      }
                    }}
                    onBlur={addTag}
                    placeholder="Add a tag"
                    aria-label="Add a hashtag"
                    className="h-7 w-28 rounded-full border border-dashed border-mad-black/40 px-2.5 text-xs"
                  />
                </div>
                <p className="text-[0.75rem] text-neutral-500">These go under the caption, exactly as shown.</p>
              </div>
            </div>

            <div className="grid gap-2 border-t-2 border-mad-black px-5 py-3">
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={saving != null || !when}
                  onClick={() => void save("draft")}
                  className="inline-flex items-center justify-center gap-2 border-2 border-mad-black bg-mad-black px-3 py-2 font-typewriter text-[0.72rem] font-bold tracking-wider text-mad-white uppercase hover:bg-mad-vermillion disabled:opacity-40"
                >
                  {saving === "draft" ? <Loader2 className="size-3.5 animate-spin" aria-hidden /> : <CalendarPlus className="size-3.5" aria-hidden />}
                  Add as draft
                </button>
                <button
                  type="button"
                  disabled={saving != null || !when}
                  onClick={() => void save("scheduled")}
                  className="inline-flex items-center justify-center gap-2 border-2 border-mad-black px-3 py-2 font-typewriter text-[0.72rem] font-bold tracking-wider uppercase hover:bg-mad-lime disabled:opacity-40"
                >
                  {saving === "scheduled" ? <Loader2 className="size-3.5 animate-spin" aria-hidden /> : <CalendarCheck className="size-3.5" aria-hidden />}
                  Schedule
                </button>
              </div>
              <button
                type="button"
                disabled={saving != null}
                onClick={() => {
                  request.onStudio()
                  close("studio")
                }}
                className="inline-flex items-center justify-center gap-1.5 text-xs text-neutral-600 underline-offset-2 hover:underline disabled:opacity-40"
              >
                Open in Studio instead <ArrowRight className="size-3" aria-hidden />
              </button>
            </div>
          </>
        ) : null}
      </SheetContent>
    </Sheet>
  )
}

/** Bakes rendered Story cards and uploads them, in order, for a request's `story`. */
export async function bakeStoryFrames(nodes: Array<HTMLElement | null | undefined>, entityId: string): Promise<string[]> {
  const [{ bakeStoryPng }, { uploadRenderedPng }] = await Promise.all([
    import("@/lib/templates/use-kit-stories"),
    import("@/lib/studio/final-artwork"),
  ])
  const urls: string[] = []
  for (const node of nodes.slice(0, 10)) {
    if (!node) continue
    const { blob } = await bakeStoryPng(node)
    urls.push(await uploadRenderedPng(blob, entityId))
  }
  return urls
}
