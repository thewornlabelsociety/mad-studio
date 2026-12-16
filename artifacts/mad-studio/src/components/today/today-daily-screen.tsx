"use client"

import { useState } from "react"
import { Link } from "wouter"
import { ChevronDown } from "lucide-react"

import { MorningDrafts } from "@/components/director/morning-drafts"
import { ComingUp } from "@/components/planner/coming-up"
import { TodayActionDeck } from "@/components/today/action-deck"
import { DailyStorySet } from "@/components/today/daily-story-set"
import { GoneOutToday } from "@/components/today/gone-out-today"
import { MorningStoryFeed } from "@/components/today/morning-story-feed"
import { NeedsYourYes, useTikTokState } from "@/components/today/needs-your-yes"
import { PostingPause } from "@/components/today/posting-pause"
import { ShopCalloutCard } from "@/components/today/shop-callout-card"
import type { VisualPresets } from "@/lib/entities/dna-schema"
import { shopDotSpecials } from "@/lib/templates/shop-dot-calendar"
import { nzDayLabel, type TodayPostRow } from "@/lib/today/daily-screen"
import type { TodayDeckCard } from "@/lib/today/daily-queue"
import { cn } from "@/lib/utils"

const DOT_HEX: Record<string, string> = {
  BLACK: "#111111", PINK: "#ec4899", ORANGE: "#f97316", YELLOW: "#facc15", BLUE: "#3b82f6", GREEN: "#22c55e", RED: "#ef4444", PURPLE: "#8b5cf6",
}

const OUTLINE_BUTTON =
  "inline-flex min-h-11 items-center gap-1.5 border-2 border-mad-black bg-mad-white px-4 text-sm font-semibold hover:bg-neutral-100"

const SECTION = "grid min-w-0 content-start gap-4 border-2 border-mad-black bg-mad-white p-4 md:p-5"
const SECTION_TITLE = "font-typewriter text-sm font-bold tracking-widest uppercase"

function nzToday(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Pacific/Auckland" }).format(new Date())
}

export type TodayDailyScreenProps = {
  entityId: string
  entityName: string
  industry: string | null
  /** Worn Label: Stories set, dot specials and the shop's call-outs. */
  isWornLabel: boolean
  /** FÜDI: drafts open in the photo maker. */
  isFudi: boolean
  websiteUrl: string | null
  rows: TodayPostRow[]
  failedCount: number
  schedulerPaused: boolean
  deck: TodayDeckCard[]
  liveDateLabel: string
  storyBrandIdentity: { visual_presets?: VisualPresets | null } | null
  createHref: string
}

/**
 * The one screen to open each day, for every brand: today's draft, what needs
 * a yes, and what's gone out. Set-up pages sit behind More.
 */
export function TodayDailyScreen(props: TodayDailyScreenProps) {
  const {
    entityId,
    entityName,
    industry,
    isWornLabel,
    isFudi,
    websiteUrl,
    rows,
    failedCount,
    schedulerPaused,
    deck,
    liveDateLabel,
    storyBrandIdentity,
    createHref,
  } = props
  const [moreOpen, setMoreOpen] = useState(false)
  const tiktok = useTikTokState(entityId)
  const query = `?eid=${encodeURIComponent(entityId)}`

  const booked = rows.filter((row) => row.status === "scheduled" || row.status === "processing").length
  const sent = rows.filter((row) => row.status === "published").length
  const dots = isWornLabel ? shopDotSpecials(nzToday()) : []

  const status = [
    booked ? `${booked} still to go out today` : "Nothing else booked today",
    sent ? `${sent} sent` : null,
    schedulerPaused ? "Auto-posting may be paused" : "Auto-posting is on",
  ]
    .filter(Boolean)
    .join(" · ")

  const moreLinks = [
    { href: `/planner${query}`, label: "Calendar", detail: "Plan, grid, dates, themes, campaigns" },
    { href: `/inventory${query}`, label: "Library", detail: "Your products, pieces and photos" },
    { href: `/brain${query}`, label: "Brand and settings", detail: "Brand Brain, socials, templates, usage" },
    { href: `/help${query}`, label: "Help", detail: "How things work" },
  ]

  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto grid w-full max-w-6xl min-w-0 gap-5 px-3 py-4 md:px-4">
        <header className="grid gap-3 border-b-2 border-mad-black pb-4">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div className="grid gap-1">
              <p className="font-typewriter text-xs font-bold tracking-widest text-neutral-600 uppercase">
                {entityName} · Today
              </p>
              <h1 className="brand-typewriter text-2xl">{nzDayLabel()}</h1>
              <p className="text-sm text-neutral-700">{status}</p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <PostingPause entityId={entityId} />
              <Link href={createHref} className={OUTLINE_BUTTON}>
                Make a one-off post
              </Link>
              <button
                type="button"
                className={OUTLINE_BUTTON}
                aria-expanded={moreOpen}
                aria-controls="today-more"
                onClick={() => setMoreOpen((open) => !open)}
              >
                More <ChevronDown className={cn("size-4 transition-transform", moreOpen && "rotate-180")} aria-hidden />
              </button>
            </div>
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
          {moreOpen ? (
            <nav id="today-more" aria-label="Everything else" className="grid gap-1 border-2 border-mad-black bg-mad-white p-2 sm:grid-cols-2 lg:grid-cols-4">
              {moreLinks.map((link) => (
                <Link key={link.label} href={link.href} className="grid gap-0.5 p-2 hover:bg-neutral-100">
                  <span className="text-sm font-semibold">{link.label}</span>
                  <span className="text-xs text-neutral-600">{link.detail}</span>
                </Link>
              ))}
            </nav>
          ) : null}
        </header>

        <div className="grid min-w-0 items-start gap-5 lg:grid-cols-[minmax(0,1fr)_22rem]">
          <section aria-labelledby="today-draft" className={SECTION}>
            <h2 id="today-draft" className={SECTION_TITLE}>1 · Today&apos;s draft</h2>
            <MorningDrafts entityId={entityId} designedTemplates={isWornLabel} photoPosts={isFudi} wide />

            {isWornLabel ? (
              <div className="grid gap-2 border-t border-neutral-200 pt-4">
                <h3 className="text-sm font-semibold">Today&apos;s Stories</h3>
                <DailyStorySet
                  entityId={entityId}
                  entityName={entityName}
                  industry={industry}
                  brandIdentity={storyBrandIdentity}
                />
                <details className="border-2 border-mad-black/20 bg-mad-white">
                  <summary className="cursor-pointer list-none px-3 py-2 text-sm font-semibold">
                    Post one piece on its own
                    <span className="ml-2 font-normal text-neutral-500">A single Story for any new arrival</span>
                  </summary>
                  <div className="border-t border-neutral-200 p-3">
                    <MorningStoryFeed
                      entityId={entityId}
                      entityName={entityName}
                      industry={industry}
                      brandIdentity={storyBrandIdentity}
                    />
                  </div>
                </details>
              </div>
            ) : deck.length ? (
              <details className="border-t border-neutral-200 pt-4">
                <summary className="cursor-pointer list-none text-sm font-semibold">
                  New stock to post ({deck.length})
                  <span className="ml-2 font-normal text-neutral-500">Swipe through and post or skip each one</span>
                </summary>
                <div className="pt-3">
                  <TodayActionDeck
                    entityId={entityId}
                    entityName={entityName}
                    industry={industry ?? ""}
                    websiteUrl={websiteUrl}
                    liveDateLabel={liveDateLabel}
                    initialDeck={deck}
                  />
                </div>
              </details>
            ) : null}
          </section>

          <section aria-labelledby="today-yes" className={SECTION}>
            <h2 id="today-yes" className={SECTION_TITLE}>2 · Needs your yes</h2>
            <NeedsYourYes
              entityId={entityId}
              rows={rows}
              failedCount={failedCount}
              schedulerPaused={schedulerPaused}
              tiktok={tiktok}
              extra={isWornLabel ? <ShopCalloutCard entityId={entityId} /> : null}
            />
            <div className="border-t border-neutral-200 pt-3">
              <ComingUp entityId={entityId} compact />
            </div>
          </section>
        </div>

        <section aria-labelledby="today-gone" className={SECTION}>
          <h2 id="today-gone" className={SECTION_TITLE}>3 · Gone out today</h2>
          <GoneOutToday entityId={entityId} rows={rows} tiktokInbox={tiktok === "inbox"} />
        </section>
      </div>
    </div>
  )
}
