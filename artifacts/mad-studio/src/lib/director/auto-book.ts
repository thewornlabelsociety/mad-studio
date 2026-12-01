/**
 * One-tap approve. Today opens each draft's template in a hidden frame with
 * ?auto=1; the template fills itself from the draft as usual, the runner
 * presses its own send button once the images are in, and instead of the
 * finish panel the post is booked straight away at the draft's time. The
 * frame tells Today how it went.
 */
import { toast } from "sonner"

import { saveDayDrafts, type DayDraft } from "@/lib/planner/day-drafts"

export type AutoConfig = {
  draftId: string
  /** When it goes out. */
  at: Date
  /** "story" books the Story version (or the cards) as Instagram and Facebook Stories. */
  format: "post" | "story"
  /** The draft's caption, so what posts is what was approved. */
  caption: string | null
  /** Unique per draft, so two drafts on one day don't replace each other. */
  kind: string
}

export type AutoMessage = { type: "mad-auto"; draftId: string; status: "booked" | "failed"; message?: string }

const captionKey = (draftId: string) => `mad.autoCaption.${draftId}`

/** Today keeps the caption here before opening the frame; the frame reads it. */
export function stashAutoCaption(draftId: string, caption: string): void {
  try {
    window.localStorage.setItem(captionKey(draftId), caption)
  } catch {
    // The template's own caption is used.
  }
}

let cached: AutoConfig | null | undefined

/** The auto settings when this page was opened by one-tap approve, else null. */
export function readAutoConfig(): AutoConfig | null {
  if (cached !== undefined) return cached
  cached = null
  if (typeof window === "undefined") return null
  const q = new URLSearchParams(window.location.search)
  if (q.get("auto") !== "1" || window.parent === window) return null
  const draftId = q.get("autoDraft") ?? ""
  const at = new Date(q.get("autoAt") ?? "")
  if (!draftId || Number.isNaN(at.getTime())) return null
  let caption: string | null = null
  try {
    caption = window.localStorage.getItem(captionKey(draftId))
  } catch {
    caption = null
  }
  cached = {
    draftId,
    at,
    format: q.get("autoFormat") === "story" ? "story" : "post",
    caption: caption?.trim() ? caption : null,
    kind: q.get("autoKind") || `director_${draftId.slice(0, 8)}`,
  }
  return cached
}

let reported = false

/** Tell Today how it went (once). */
export function reportAuto(status: AutoMessage["status"], message?: string): void {
  const config = readAutoConfig()
  if (!config || reported) return
  reported = true
  const payload: AutoMessage = { type: "mad-auto", draftId: config.draftId, status, message }
  window.parent.postMessage(payload, window.location.origin)
}

/** Book the template's finished images at the draft's time, with no panel. */
export async function autoBook(request: {
  entityId: string
  title: string
  urls: string[]
  caption: string
  story?: () => Promise<string[]>
}): Promise<void> {
  const config = readAutoConfig()
  if (!config) throw new Error("Not in one-tap mode.")
  try {
    const caption = config.caption ?? request.caption
    let draft: DayDraft
    if (config.format === "story") {
      const frames = request.story ? await request.story() : request.urls
      if (frames.length === 0) throw new Error("The Story didn't make any frames.")
      draft = {
        kind: `${config.kind}_story`,
        platforms: ["instagram_story", "facebook_story"],
        title: `${request.title} Story`,
        caption: "",
        mediaUrls: frames.slice(0, 10),
        hour: config.at.getHours(),
        time: config.at,
      }
    } else {
      if (request.urls.length === 0) throw new Error("The template didn't make any images.")
      draft = {
        kind: config.kind,
        platforms: ["instagram_feed", "facebook"],
        title: request.title,
        caption,
        mediaUrls: request.urls.slice(0, 10),
        hour: config.at.getHours(),
        time: config.at,
      }
    }
    const { saved } = await saveDayDrafts({ entityId: request.entityId, day: config.at, status: "scheduled", drafts: [draft] })
    if (saved.length === 0) throw new Error("It couldn't be booked.")
    reportAuto("booked")
  } catch (error) {
    reportAuto("failed", error instanceof Error ? error.message : "It couldn't be booked.")
    throw error
  }
}

/**
 * In one-tap mode: wait until the template's send button is ready and every
 * image has loaded, then press it. Gives up (and says so) after 90 seconds.
 */
export function runAutoSend(): () => void {
  const config = readAutoConfig()
  if (!config) return () => undefined
  let stopped = false
  let quietSince = 0
  const started = Date.now()

  const ready = (): HTMLButtonElement | null => {
    const button = document.querySelector<HTMLButtonElement>("[data-auto-send]")
    if (!button || button.disabled) return null
    const images = Array.from(document.images)
    if (images.some((image) => !image.complete)) return null
    return button
  }

  const tick = () => {
    if (stopped) return
    if (Date.now() - started > 90_000) {
      reportAuto("failed", "The template didn't finish loading.")
      return
    }
    const button = ready()
    if (!button) {
      quietSince = 0
    } else if (!quietSince) {
      quietSince = Date.now()
    } else if (Date.now() - quietSince > 2500) {
      // Two and a half seconds settled: fonts in, late images drawn.
      button.click()
      return
    }
    window.setTimeout(tick, 500)
  }

  // A template that hits a problem shows it as a toast; pass that on to Today.
  const toastError = toast.error
  toast.error = ((message: unknown, data?: unknown) => {
    reportAuto("failed", typeof message === "string" ? message : "The template hit a problem.")
    return toastError(message as never, data as never)
  }) as typeof toast.error
  const onError = (event: ErrorEvent) => reportAuto("failed", event.message)
  window.addEventListener("error", onError)
  window.setTimeout(tick, 1500)
  return () => {
    stopped = true
    toast.error = toastError
    window.removeEventListener("error", onError)
  }
}
