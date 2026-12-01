"use client"

import { Link } from "wouter"
import { AlertTriangle, CalendarClock } from "lucide-react"

import type { ArmedTodayRow } from "@/components/today/today-command-dashboard"
import { PostingPause } from "@/components/today/posting-pause"
import { shopDotSpecials } from "@/lib/templates/shop-dot-calendar"
import { cn } from "@/lib/utils"

const DOT_HEX: Record<string, string> = {
  BLACK: "#111111", PINK: "#ec4899", ORANGE: "#f97316", YELLOW: "#facc15", BLUE: "#3b82f6", GREEN: "#22c55e", RED: "#ef4444", PURPLE: "#8b5cf6",
}

function nzToday(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Pacific/Auckland" }).format(new Date())
}

function timeOf(iso: string): string {
  return new Intl.DateTimeFormat("en-NZ", { hour: "numeric", minute: "2-digit", timeZone: "Pacific/Auckland" }).format(new Date(iso))
}

const PLATFORM: Record<string, string> = {
  instagram: "Instagram", instagram_feed: "Instagram", instagram_story: "IG Story", facebook: "Facebook", facebook_story: "FB Story", tiktok: "TikTok",
}

/**
 * The top of Today in one line: the date, this week's dot specials, what's
 * booked to go out today, and a red flag only when something needs fixing.
 */
export function TodayHeader({
  entityId,
  booked,
  failedCount,
  schedulerPaused,
  showDots = true,
}: {
  entityId: string
  booked: ArmedTodayRow[]
  failedCount: number
  schedulerPaused: boolean
  showDots?: boolean
}) {
  const today = nzToday()
  const dots = showDots ? shopDotSpecials(today) : []
  const query = `?eid=${encodeURIComponent(entityId)}`
  const label = new Intl.DateTimeFormat("en-NZ", { weekday: "long", day: "numeric", month: "long", timeZone: "Pacific/Auckland" }).format(new Date())
  const upcoming = booked.filter((row) => row.status !== "failed").sort((a, b) => a.scheduledTime.localeCompare(b.scheduledTime))

  return (
    <header className="grid gap-2">
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
        <div>
          <p className="font-typewriter text-[0.72rem] font-bold tracking-widest text-mad-vermillion uppercase">Today</p>
          <h1 className="brand-typewriter text-xl">{label}</h1>
        </div>
        {dots.length ? (
          <div className="flex flex-wrap items-center gap-3 text-sm" aria-label="This week's dot specials">
            {dots.map((d) => (
              <span key={d.colour} className="inline-flex items-center gap-1.5">
                <span className="size-3 rounded-full border border-black/20" style={{ background: DOT_HEX[d.colour] ?? "#999" }} aria-hidden />
                <span className="font-semibold">{d.colour.charAt(0) + d.colour.slice(1).toLowerCase()}</span> {d.percent}% off
              </span>
            ))}
          </div>
        ) : null}
      </div>

      <div className="flex flex-wrap items-center gap-2 text-xs">
        <Link href={`/planner${query}`} className="inline-flex items-center gap-1.5 font-semibold text-neutral-700 hover:text-mad-black">
          <CalendarClock className="size-3.5" aria-hidden />
          {upcoming.length ? `${upcoming.length} booked today` : "Nothing booked yet today"}
        </Link>
        {upcoming.slice(0, 6).map((row) => (
          <span key={row.id} className="border border-neutral-300 px-2 py-0.5 text-neutral-700">
            {timeOf(row.scheduledTime)} · {PLATFORM[row.platform] ?? row.platform}
          </span>
        ))}
        {failedCount > 0 ? (
          <Link href={`/planner${query}`} className={cn("inline-flex items-center gap-1 border border-mad-vermillion bg-mad-vermillion/10 px-2 py-0.5 font-semibold text-mad-vermillion")}>
            <AlertTriangle className="size-3.5" aria-hidden /> {failedCount} didn&apos;t go out: retry
          </Link>
        ) : null}
        <span className="ml-auto">
          <PostingPause entityId={entityId} />
        </span>
        {schedulerPaused ? (
          <Link href={`/planner${query}`} className="inline-flex items-center gap-1 border border-mad-vermillion bg-mad-vermillion/10 px-2 py-0.5 font-semibold text-mad-vermillion">
            <AlertTriangle className="size-3.5" aria-hidden /> Auto-posting may be paused
          </Link>
        ) : null}
      </div>
    </header>
  )
}
