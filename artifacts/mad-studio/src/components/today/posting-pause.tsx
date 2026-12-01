"use client"

import { useEffect, useState } from "react"
import { Loader2, Pause, Play } from "lucide-react"
import { toast } from "sonner"

import { cn } from "@/lib/utils"

/**
 * One switch to stop everything going out for this brand. Booked posts stay
 * booked; anything that comes due while paused goes out when it's resumed.
 */
export function PostingPause({ entityId }: { entityId: string }) {
  const [state, setState] = useState<{ paused: boolean; available: boolean } | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    fetch(`/api/director/pause?entityId=${encodeURIComponent(entityId)}`)
      .then((r) => r.json())
      .then((body: { paused?: boolean; available?: boolean }) => setState({ paused: Boolean(body.paused), available: body.available !== false }))
      .catch(() => setState(null))
  }, [entityId])

  if (!state || !state.available) return null

  async function toggle() {
    if (!state) return
    const next = !state.paused
    if (!next && !window.confirm("Resume posting? Anything that came due while it was paused goes out straight away.")) return
    setBusy(true)
    try {
      const response = await fetch("/api/director/pause", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ entityId, paused: next }),
      })
      const body = (await response.json().catch(() => ({}))) as { error?: string }
      if (!response.ok) throw new Error(body.error ?? "Couldn't change it.")
      setState({ ...state, paused: next })
      toast.success(next ? "Posting paused. Nothing goes out until you resume." : "Posting resumed.")
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Couldn't change it.")
    } finally {
      setBusy(false)
    }
  }

  return (
    <button
      type="button"
      onClick={() => void toggle()}
      disabled={busy}
      title={state.paused ? "Nothing is going out. Press to resume." : "Press to stop everything going out"}
      className={cn(
        "inline-flex items-center gap-1.5 border px-2 py-0.5 text-xs font-semibold disabled:opacity-60",
        state.paused
          ? "border-mad-vermillion bg-mad-vermillion text-white hover:bg-mad-vermillion/90"
          : "border-mad-black/40 text-neutral-700 hover:border-mad-black hover:text-mad-black"
      )}
    >
      {busy ? <Loader2 className="size-3.5 animate-spin" aria-hidden /> : state.paused ? <Play className="size-3.5" aria-hidden /> : <Pause className="size-3.5" aria-hidden />}
      {state.paused ? "Posting paused: resume" : "Pause posting"}
    </button>
  )
}
