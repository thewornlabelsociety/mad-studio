"use client"

import { useEffect, useState, type ReactNode } from "react"
import { Link } from "wouter"
import { toast } from "sonner"

import { listSocialConnections } from "@/lib/actions"
import { isTikTokInboxDraft, nzTime, platformName, type TodayPostRow } from "@/lib/today/daily-screen"

/** What TikTok looks like for this brand right now. */
export type TikTokState = "none" | "loading" | "inbox" | "direct" | "reconnect"

/**
 * Finds out whether this brand has TikTok, whether its login still works, and
 * whether posts go to the TikTok inbox as drafts.
 */
export function useTikTokState(entityId: string): TikTokState {
  const [state, setState] = useState<TikTokState>("loading")

  useEffect(() => {
    let cancelled = false
    setState("loading")
    void (async () => {
      try {
        const list = (await listSocialConnections({ entityId })) as {
          ok: boolean
          data?: { platform: string; is_active?: boolean; isActive?: boolean }[]
        }
        const rows = list?.ok ? list.data ?? [] : []
        const hasTikTok = rows.some(
          (row) => row.platform === "tiktok" && (row.is_active ?? row.isActive ?? true)
        )
        if (!hasTikTok) {
          if (!cancelled) setState("none")
          return
        }
        const params = new URLSearchParams({ entityId })
        const response = await fetch(`/api/social/tiktok/creator-info?${params.toString()}`, {
          method: "GET",
          cache: "no-store",
        })
        const payload = (await response.json().catch(() => ({}))) as { ok?: boolean; mode?: string }
        if (cancelled) return
        if (!response.ok || payload.ok !== true) {
          setState("reconnect")
          return
        }
        setState(payload.mode === "direct" ? "direct" : "inbox")
      } catch {
        if (!cancelled) setState("none")
      }
    })()
    return () => {
      cancelled = true
    }
  }, [entityId])

  return state
}

function Item({
  title,
  detail,
  tone = "normal",
  action,
}: {
  title: string
  detail: string
  tone?: "normal" | "warn"
  action: ReactNode
}) {
  return (
    <li className="flex items-center gap-3 border-b border-neutral-200 py-3 last:border-b-0">
      <div className="min-w-0 flex-1">
        <p className={tone === "warn" ? "text-sm font-semibold text-mad-vermillion" : "text-sm font-semibold"}>{title}</p>
        <p className="text-sm text-neutral-600">{detail}</p>
      </div>
      {action}
    </li>
  )
}

const BUTTON =
  "inline-flex min-h-11 shrink-0 items-center border-2 border-mad-black bg-mad-white px-3 text-sm font-semibold hover:bg-neutral-100"

/**
 * The short list of things only the owner can do today. Each one shows only
 * when it applies, so on a quiet day it says nothing needs them.
 */
export function NeedsYourYes({
  entityId,
  rows,
  failedCount,
  schedulerPaused,
  tiktok,
  extra,
}: {
  entityId: string
  rows: TodayPostRow[]
  failedCount: number
  schedulerPaused: boolean
  tiktok: TikTokState
  /** Brand-specific items, like Worn Label's shop call-out. */
  extra?: ReactNode
}) {
  const query = `?eid=${encodeURIComponent(entityId)}`
  const inboxDrafts = rows.filter((row) => isTikTokInboxDraft(row, tiktok === "inbox"))
  const failedToday = rows.filter((row) => row.status === "failed")

  async function copyCaption(caption: string) {
    try {
      await navigator.clipboard.writeText(caption)
      toast.success("Caption copied. Paste it in TikTok.")
    } catch {
      toast.error("Couldn't copy the caption.")
    }
  }

  const items: ReactNode[] = []

  for (const row of inboxDrafts) {
    items.push(
      <Item
        key={`tt-${row.id}`}
        title="TikTok draft in your inbox"
        detail={`${row.title}. Open TikTok, add a sound, paste the caption, then post.`}
        action={
          row.caption ? (
            <button type="button" className={BUTTON} onClick={() => void copyCaption(row.caption)}>
              Copy caption
            </button>
          ) : null
        }
      />
    )
  }

  if (failedCount > 0) {
    const first = failedToday[0]
    items.push(
      <Item
        key="failed"
        tone="warn"
        title={failedCount === 1 ? "A post didn't send" : `${failedCount} posts didn't send`}
        detail={
          first
            ? `${nzTime(first.scheduledTime)} ${platformName(first.platform)}${failedCount > 1 ? " and more" : ""}.`
            : "You can try them again from the calendar."
        }
        action={
          <Link href={`/planner${query}`} className={BUTTON}>
            Try again
          </Link>
        }
      />
    )
  }

  if (tiktok === "reconnect") {
    items.push(
      <Item
        key="tt-login"
        tone="warn"
        title="TikTok needs logging in"
        detail="The TikTok login ran out, so TikTok posts can't send."
        action={
          <Link href={`/settings/social${query}`} className={BUTTON}>
            Reconnect
          </Link>
        }
      />
    )
  }

  if (schedulerPaused) {
    items.push(
      <Item
        key="paused"
        tone="warn"
        title="Auto-posting may be paused"
        detail="Booked posts might not go out on time."
        action={
          <Link href={`/planner${query}`} className={BUTTON}>
            Check
          </Link>
        }
      />
    )
  }

  return (
    <div className="grid gap-1">
      {extra}
      {items.length ? (
        <ul className="grid">{items}</ul>
      ) : extra ? null : (
        <p className="py-3 text-sm text-neutral-600">Nothing else needs you today.</p>
      )}
    </div>
  )
}
