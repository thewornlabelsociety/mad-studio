/**
 * Today's "Approve all": each ready draft is made in its template inside a
 * hidden frame and booked at its suggested time (see auto-book.ts).
 */
import { stashAutoCaption, type AutoMessage } from "./auto-book"
import type { DirectorDraft } from "./client"

const FRAME_TIMEOUT_MS = 120_000

export function draftCaption(draft: DirectorDraft): string {
  const tags = draft.hashtags.length ? `\n\n${draft.hashtags.map((t) => `#${t}`).join(" ")}` : ""
  return `${draft.caption.trim()}${tags}`
}

/**
 * When each draft goes out: its suggested time, or, if that's too soon or has
 * passed, from 15 minutes out, 20 minutes apart, on a five-minute mark.
 */
export function bookingTimes(drafts: DirectorDraft[], now = new Date()): Date[] {
  const soonest = now.getTime() + 10 * 60_000
  let next = now.getTime() + 15 * 60_000
  return drafts.map((draft) => {
    const suggested = draft.post_at ? Date.parse(draft.post_at) : NaN
    if (Number.isFinite(suggested) && suggested >= soonest) return new Date(suggested)
    const at = new Date(Math.ceil(next / (5 * 60_000)) * 5 * 60_000)
    next = at.getTime() + 20 * 60_000
    return at
  })
}

/** Open the template in a hidden frame in one-tap mode and wait for it to book. */
export function bookDraftInFrame(href: string, draft: DirectorDraft, at: Date): Promise<{ ok: boolean; message?: string }> {
  stashAutoCaption(draft.id, draftCaption(draft))
  const url = new URL(href, window.location.origin)
  url.searchParams.set("auto", "1")
  url.searchParams.set("autoDraft", draft.id)
  url.searchParams.set("autoAt", at.toISOString())
  url.searchParams.set("autoFormat", draft.format === "story" ? "story" : "post")
  url.searchParams.set("autoKind", `director_${draft.id.slice(0, 8)}`)

  return new Promise((resolve) => {
    const frame = document.createElement("iframe")
    frame.setAttribute("aria-hidden", "true")
    frame.tabIndex = -1
    // Full size so the cards lay out as they do on screen, but out of sight.
    Object.assign(frame.style, { position: "fixed", left: "-20000px", top: "0", width: "1280px", height: "1000px", opacity: "0", pointerEvents: "none", border: "0" })
    let done = false
    const finish = (result: { ok: boolean; message?: string }) => {
      if (done) return
      done = true
      window.removeEventListener("message", onMessage)
      window.clearTimeout(timer)
      frame.remove()
      resolve(result)
    }
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return
      const data = event.data as Partial<AutoMessage> | null
      if (!data || data.type !== "mad-auto" || data.draftId !== draft.id) return
      finish(data.status === "booked" ? { ok: true } : { ok: false, message: data.message })
    }
    const timer = window.setTimeout(() => finish({ ok: false, message: "It took too long to make." }), FRAME_TIMEOUT_MS)
    window.addEventListener("message", onMessage)
    frame.src = url.toString()
    document.body.appendChild(frame)
  })
}
