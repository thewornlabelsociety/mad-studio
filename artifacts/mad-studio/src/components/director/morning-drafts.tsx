"use client"

import { useCallback, useEffect, useState } from "react"
import { Link } from "wouter"
import { ArrowRight, CalendarCheck, ChevronDown, ChevronUp, Clapperboard, Loader2, RefreshCw, Sparkles, Undo2, Wand2, X } from "lucide-react"
import { toast } from "sonner"

import { directorApi, formatNzTime, GOAL_LABEL, type DirectorDraft, type DraftsResponse } from "@/lib/director/client"
import { writeDirectorHandoff } from "@/lib/director/studio-handoff"
import { wlsTemplateHref } from "@/lib/director/template-handoff"
import { fudiPhotoHref } from "@/lib/director/fudi-photo-handoff"
import { reelScript } from "@/lib/director/reel-script"
import { bookDraftInFrame, bookingTimes } from "@/lib/director/approve-all"
import { cn } from "@/lib/utils"

const TWEAKS = ["Shorter", "More playful", "More Kiwi", "Different pieces", "Stronger hook"]


/** Today's posts, drafted each morning by the creative director. */
export function MorningDrafts({
  entityId,
  designedTemplates = false,
  photoPosts = false,
  wide = false,
}: {
  entityId: string
  designedTemplates?: boolean
  /** FÜDI: drafts open in the photo maker (a feed photo with a line on it). */
  photoPosts?: boolean
  /** Full width: drafts side by side instead of a column. */
  wide?: boolean
}) {
  const [data, setData] = useState<DraftsResponse | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [drafting, setDrafting] = useState(false)

  const load = useCallback(async () => {
    try {
      setData(await directorApi.drafts(entityId))
      setError(null)
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't load today's drafts.")
    }
  }, [entityId])

  useEffect(() => {
    void load()
  }, [load])

  const draftNow = async () => {
    setDrafting(true)
    try {
      const result = await directorApi.run(entityId)
      if (result.created === 0) toast.message(result.note ?? "Nothing is due today.")
      else toast.success(`${result.created} drafts ready.`)
      await load()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't draft today's posts.")
    } finally {
      setDrafting(false)
    }
  }

  // One tap: make each ready draft in its template and book it at its time.
  const [approving, setApproving] = useState<{ done: number; total: number } | null>(null)
  const oneTap = designedTemplates || photoPosts
  const approveAll = async () => {
    // Reels are filmed by hand, so they stay for you to copy and film.
    const queue = (data?.drafts ?? []).filter((d) => d.status === "ready" && d.format !== "reel")
    if (!data || queue.length === 0 || approving) return
    const times = bookingTimes(queue)
    const booked: string[] = []
    const failed: string[] = []
    setApproving({ done: 0, total: queue.length })
    for (const [n, draft] of queue.entries()) {
      // Each template reads its hand-off as it opens, so one at a time.
      const href = photoPosts ? fudiPhotoHref(entityId, draft, data.pieces) : wlsTemplateHref(entityId, draft)
      const result = await bookDraftInFrame(href, draft, times[n])
      if (result.ok) {
        booked.push(`${draft.title} at ${formatNzTime(times[n].toISOString())}`)
        try {
          replace((await directorApi.setStatus(draft.id, "approved")).draft)
        } catch {
          // Booked either way; it shows as ready until reload.
        }
      } else {
        failed.push(`${draft.title}: ${result.message ?? "it couldn't be made"}`)
      }
      setApproving({ done: n + 1, total: queue.length })
    }
    setApproving(null)
    if (booked.length) toast.success(`Booked: ${booked.join("; ")}.`)
    if (failed.length) toast.error(`Not booked, open it to finish: ${failed.join("; ")}.`, { duration: 12_000 })
  }

  const replace = (draft: DirectorDraft) =>
    setData((current) => current && { ...current, drafts: current.drafts.map((d) => (d.id === draft.id ? { ...d, ...draft, theme: d.theme } : d)) })

  const drafts = data?.drafts ?? []
  const ready = drafts.filter((d) => d.status === "ready")
  const handled = drafts.filter((d) => d.status !== "ready")

  return (
    <section className="border-2 border-mad-black bg-mad-white shadow-keycap-sm">
      <div data-card-head className="flex items-center justify-between gap-2 border-b-2 border-mad-black px-3 py-2">
        <div className="min-w-0">
          <p className="font-typewriter text-[0.7rem] font-bold tracking-widest text-mad-vermillion uppercase">Creative director</p>
          <h2 className="font-typewriter text-xs font-bold tracking-wide uppercase">Morning drafts</h2>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {oneTap && ready.length > 0 ? (
            <button
              type="button"
              onClick={() => void approveAll()}
              disabled={approving != null || drafting}
              title="Make each draft in its template and book it at its suggested time"
              className="inline-flex items-center gap-1 border-2 border-mad-black px-2 py-1 font-typewriter text-[0.68rem] font-bold tracking-wider uppercase disabled:opacity-60"
            >
              {approving ? <Loader2 className="size-3 animate-spin" /> : <CalendarCheck className="size-3" />}
              {approving ? `Booking ${Math.min(approving.done + 1, approving.total)} of ${approving.total}` : "Approve all"}
            </button>
          ) : null}
          <Link
            href={`/themes?eid=${encodeURIComponent(entityId)}`}
            className="border-2 border-mad-black px-2 py-1 font-typewriter text-[0.68rem] font-bold tracking-wider uppercase hover:bg-mad-lime"
          >
            Themes
          </Link>
          <button
            type="button"
            onClick={draftNow}
            disabled={drafting}
            title={drafts.length > 0 ? "Draft today's posts again (replaces drafts you haven't used)" : "Draft today's posts"}
            className="inline-flex items-center gap-1 border-2 border-mad-black bg-mad-lime px-2 py-1 font-typewriter text-[0.68rem] font-bold tracking-wider uppercase disabled:opacity-60"
          >
            {drafting ? <Loader2 className="size-3 animate-spin" /> : drafts.length > 0 ? <RefreshCw className="size-3" /> : <Sparkles className="size-3" />}
            {drafting ? "Drafting" : drafts.length > 0 ? "Draft again" : "Draft now"}
          </button>
        </div>
      </div>

      {error ? (
        <p className="px-3 py-3 text-xs text-mad-vermillion">{error}</p>
      ) : !data ? (
        <p className="flex items-center gap-2 px-3 py-3 text-xs text-neutral-500">
          <Loader2 className="size-3 animate-spin" /> Loading
        </p>
      ) : drafts.length === 0 ? (
        <p className="px-3 py-3 text-xs text-neutral-600">
          No drafts yet today. They're made each morning after new stock comes in, or press Draft now.
        </p>
      ) : (
        <ul className={wide ? "grid gap-px bg-neutral-200 sm:grid-cols-2 xl:grid-cols-3 [&>li]:bg-mad-white" : "divide-y divide-neutral-200"}>
          {ready.map((draft) => (
            <DraftCard key={draft.id} draft={draft} entityId={entityId} pieces={data.pieces} onChange={replace} designedTemplates={designedTemplates} photoPosts={photoPosts} />
          ))}
          {handled.map((draft) => (
            <li key={draft.id} className={cn("flex items-center gap-2 px-3 py-2 text-xs text-neutral-500", wide && "sm:col-span-full")}>
              <span className="min-w-0 flex-1 truncate">
                <span className="font-semibold">{draft.status === "approved" ? "Used" : "Skipped"}:</span> {draft.title}
              </span>
              {draft.status === "skipped" || draft.status === "approved" ? (
                <button
                  type="button"
                  className="inline-flex items-center gap-1 hover:text-mad-black"
                  onClick={async () => {
                    try {
                      replace((await directorApi.setStatus(draft.id, "ready")).draft)
                    } catch (e) {
                      toast.error(e instanceof Error ? e.message : "Couldn't bring it back.")
                    }
                  }}
                >
                  <Undo2 className="size-3" /> Bring back
                </button>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

function DraftCard({
  draft,
  entityId,
  pieces,
  onChange,
  designedTemplates,
  photoPosts,
}: {
  draft: DirectorDraft
  entityId: string
  pieces: DraftsResponse["pieces"]
  onChange: (draft: DirectorDraft) => void
  designedTemplates: boolean
  photoPosts: boolean
}) {
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)
  const [ask, setAsk] = useState("")

  const run = async (label: string, job: () => Promise<{ draft: DirectorDraft }>) => {
    setBusy(label)
    try {
      onChange((await job()).draft)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "That didn't work.")
    } finally {
      setBusy(null)
    }
  }

  const isReel = draft.format === "reel"
  const copyScript = async () => {
    setBusy("use")
    try {
      await navigator.clipboard.writeText(reelScript(draft))
      onChange((await directorApi.setStatus(draft.id, "approved")).draft)
      toast.success("Script copied. Film it on your phone, then post it on TikTok with the caption.")
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't copy the script.")
    } finally {
      setBusy(null)
    }
  }

  const useDraft = async () => {
    setBusy("use")
    try {
      await directorApi.setStatus(draft.id, "approved")
      if (designedTemplates) {
        window.location.assign(wlsTemplateHref(entityId, draft))
        return
      }
      if (photoPosts) {
        window.location.assign(fudiPhotoHref(entityId, draft, pieces))
        return
      }
      writeDirectorHandoff(entityId, {
        draftId: draft.id,
        hook: draft.hook,
        caption: draft.caption,
        hashtags: draft.hashtags,
        slides: draft.slides,
      })
      const qs = new URLSearchParams({ eid: entityId, draft: draft.id })
      if (draft.item_ids.length > 0) {
        qs.set("items", draft.item_ids.join(","))
        qs.set("format", draft.format === "story" ? "story" : "carousel")
      } else {
        // Text-led post: Studio starts from the caption.
        try {
          sessionStorage.setItem(`studio-prompt:${entityId}`, draft.caption)
        } catch {
          // ignore
        }
        qs.set("step", "2")
        qs.set("fresh", "1")
      }
      window.location.assign(`/studio?${qs.toString()}`)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't open it in Studio.")
      setBusy(null)
    }
  }

  const thumbs = draft.item_ids
    .map((id) => ({ id, piece: pieces[id] }))
    .filter((t) => t.piece?.image)
    .slice(0, 8)
  const swap = (id: string, title: string) =>
    run(`swap:${id}`, () =>
      directorApi.revise(draft.id, {
        instruction: `Swap out "${title.slice(0, 120)}" for a different piece that fits this post better. Keep the other pieces and the words that still work.`,
      })
    )
  const goal = draft.theme?.goal

  return (
    <li className="space-y-2 px-3 py-3">
      <div className="flex items-center gap-2 text-[0.7rem]">
        <span className="font-mono tabular-nums text-neutral-600">{formatNzTime(draft.post_at)}</span>
        {draft.theme ? (
          <span
            className={cn(
              "border px-1.5 py-0.5 font-typewriter font-bold tracking-wider uppercase",
              goal === "sell" ? "border-mad-vermillion text-mad-vermillion" : goal === "talk" ? "border-mad-black" : "border-neutral-400 text-neutral-600"
            )}
            title={goal ? GOAL_LABEL[goal] : undefined}
          >
            {draft.theme.name}
          </span>
        ) : null}
        <span className="ml-auto text-neutral-500 capitalize">{draft.format}</span>
      </div>

      <div>
        <p className="text-sm font-semibold leading-snug">{draft.hook}</p>
        <p className="mt-0.5 text-[0.7rem] text-neutral-500">{draft.reason}</p>
      </div>

      {thumbs.length > 0 ? (
        <div className="flex flex-wrap gap-1">
          {thumbs.map(({ id, piece }) => (
            <div key={id} className="flex flex-col items-center gap-0.5">
              <img src={piece!.image!} alt={piece!.title} title={piece!.title} loading="lazy" className="size-12 border border-neutral-300 object-cover" />
              <button
                type="button"
                disabled={busy !== null}
                onClick={() => void swap(id, piece!.title)}
                aria-label={`Swap ${piece!.title}`}
                title="Swap this piece for a better fit"
                className="inline-flex items-center gap-0.5 text-[0.6rem] text-neutral-500 hover:text-mad-black disabled:opacity-50"
              >
                {busy === `swap:${id}` ? <Loader2 className="size-2.5 animate-spin" /> : <RefreshCw className="size-2.5" />} Swap
              </button>
            </div>
          ))}
        </div>
      ) : null}

      <button type="button" onClick={() => setOpen((v) => !v)} className="inline-flex items-center gap-1 text-[0.7rem] font-semibold text-neutral-600 hover:text-mad-black">
        {open ? <ChevronUp className="size-3" /> : <ChevronDown className="size-3" />}
        {open ? (isReel ? "Hide scenes and caption" : "Hide slides and caption") : `See ${draft.slides.length} ${isReel ? "scenes" : "slides"} and caption`}
      </button>

      {open ? (
        <div className="space-y-2 border-l-2 border-mad-lime pl-2 text-xs">
          <ol className="space-y-1">
            {draft.slides.map((s, n) => (
              <li key={n}>
                <span className="font-mono text-neutral-400">{n + 1}.</span> <span className="font-semibold">{s.headline}</span>
                {s.subhead ? <span className="text-neutral-600">{isReel ? " · Film: " : " · "}{s.subhead}</span> : null}
                {s.item_id && pieces[s.item_id] ? <span className="text-neutral-400"> ({pieces[s.item_id].title})</span> : null}
              </li>
            ))}
          </ol>
          <p className="whitespace-pre-line text-neutral-800">{draft.caption}</p>
          {draft.hashtags.length > 0 ? <p className="text-neutral-500">{draft.hashtags.map((t) => `#${t}`).join(" ")}</p> : null}
        </div>
      ) : null}

      <div className="flex flex-wrap gap-1">
        {TWEAKS.map((t) => (
          <button
            key={t}
            type="button"
            disabled={busy !== null}
            onClick={() => run(t, () => directorApi.revise(draft.id, { instruction: t }))}
            className="border border-neutral-300 px-1.5 py-0.5 text-[0.7rem] hover:border-mad-black disabled:opacity-50"
          >
            {busy === t ? <Loader2 className="inline size-3 animate-spin" /> : null} {t}
          </button>
        ))}
      </div>
      <form
        className="flex gap-1"
        onSubmit={(e) => {
          e.preventDefault()
          if (!ask.trim()) return
          void run("ask", () => directorApi.revise(draft.id, { instruction: ask.trim() })).then(() => setAsk(""))
        }}
      >
        <input
          value={ask}
          onChange={(e) => setAsk(e.target.value)}
          maxLength={300}
          placeholder="Or say what to change"
          className="min-w-0 flex-1 border border-neutral-300 px-2 py-1 text-xs"
        />
        <button type="submit" disabled={busy !== null || !ask.trim()} className="border border-mad-black px-2 text-xs disabled:opacity-50" aria-label="Rewrite">
          {busy === "ask" ? <Loader2 className="size-3 animate-spin" /> : <Wand2 className="size-3" />}
        </button>
      </form>

      <div className="flex items-center gap-1">
        <button
          type="button"
          onClick={isReel ? copyScript : useDraft}
          disabled={busy !== null}
          className="inline-flex flex-1 items-center justify-center gap-1 border-2 border-mad-black bg-mad-black px-2 py-1.5 font-typewriter text-[0.7rem] font-bold tracking-wider text-mad-white uppercase disabled:opacity-60"
        >
          {busy === "use" ? <Loader2 className="size-3 animate-spin" /> : isReel ? <Clapperboard className="size-3" /> : <ArrowRight className="size-3" />}{" "}
          {isReel ? "Copy script" : designedTemplates || photoPosts ? "Make it" : "Use in Studio"}
        </button>
        <button
          type="button"
          onClick={() => run("new", () => directorApi.revise(draft.id, { fresh: true }))}
          disabled={busy !== null}
          className="inline-flex items-center gap-1 border-2 border-mad-black px-2 py-1.5 font-typewriter text-[0.7rem] font-bold tracking-wider uppercase disabled:opacity-60"
        >
          {busy === "new" ? <Loader2 className="size-3 animate-spin" /> : <Sparkles className="size-3" />} New idea
        </button>
        <button
          type="button"
          onClick={() => run("skip", () => directorApi.setStatus(draft.id, "skipped"))}
          disabled={busy !== null}
          aria-label="Skip"
          title="Skip"
          className="border-2 border-neutral-300 px-2 py-1.5 text-neutral-600 hover:border-mad-black disabled:opacity-60"
        >
          <X className="size-3" />
        </button>
      </div>
    </li>
  )
}
