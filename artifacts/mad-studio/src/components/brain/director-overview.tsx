"use client"

import { useEffect, useState } from "react"
import { Link } from "wouter"
import { ArrowRight, ChevronDown, ChevronUp, Loader2 } from "lucide-react"

type Overview = {
  name: string
  today: string
  season: string
  voice: { tone: string; tagline: string; mission: string; look: string; vibes: string[]; avoid: string[] }
  audiences: string[]
  facts: string[]
  dotsThisWeek: string[]
  keyDates: Array<{ name: string; date: string; daysAway: number }>
  wants: string[]
  localContext: string[]
  stock: { pieces: number; sellerPieces: number; shopPieces: number }
  recentPosts: number
  lessons: string[]
  best: string[]
  text: string
}

type Tab = "look" | "dna" | "words" | "audiences" | "docs" | "quotes" | "memory"

function Card({
  title,
  status,
  children,
  edit,
}: {
  title: string
  status?: "good" | "thin" | "empty"
  children: React.ReactNode
  edit?: { label: string; onClick?: () => void; href?: string }
}) {
  return (
    <section className="grid content-start gap-2 border-2 border-mad-black bg-mad-white p-3">
      <div className="flex items-center justify-between gap-2">
        <h3 className="font-typewriter text-xs font-bold tracking-widest uppercase">{title}</h3>
        {status ? (
          <span
            className={
              status === "good"
                ? "text-[0.7rem] text-neutral-500"
                : status === "thin"
                  ? "text-[0.7rem] font-semibold text-amber-700"
                  : "text-[0.7rem] font-semibold text-mad-vermillion"
            }
          >
            {status === "good" ? "Set" : status === "thin" ? "Could use more" : "Not set yet"}
          </span>
        ) : null}
      </div>
      <div className="text-sm text-neutral-800">{children}</div>
      {edit ? (
        edit.href ? (
          <Link href={edit.href} className="inline-flex items-center gap-1 justify-self-start text-xs font-semibold underline underline-offset-2">
            {edit.label} <ArrowRight className="size-3" aria-hidden />
          </Link>
        ) : (
          <button type="button" onClick={edit.onClick} className="inline-flex items-center gap-1 justify-self-start text-xs font-semibold underline underline-offset-2">
            {edit.label} <ArrowRight className="size-3" aria-hidden />
          </button>
        )
      ) : null}
    </section>
  )
}

const list = (items: string[], max = 5) =>
  items.length ? (
    <ul className="list-disc space-y-0.5 pl-4">
      {items.slice(0, max).map((x, n) => (
        <li key={n}>{x}</li>
      ))}
      {items.length > max ? <li className="list-none text-neutral-500">and {items.length - max} more</li> : null}
    </ul>
  ) : (
    <p className="text-neutral-500">Nothing yet.</p>
  )

/**
 * The Brand Brain's front page: exactly what the creative director reads each
 * morning, in plain sections, each with a link to where it's set.
 */
export function DirectorOverview({ entityId, onOpen }: { entityId: string; onOpen: (tab: Tab) => void }) {
  const [data, setData] = useState<Overview | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [showText, setShowText] = useState(false)
  const eid = encodeURIComponent(entityId)

  useEffect(() => {
    fetch(`/api/director/brief?entityId=${eid}`)
      .then(async (r) => {
        const body = await r.json().catch(() => ({}))
        if (!r.ok) throw new Error(body.error ?? "Couldn't load what the director knows.")
        setData(body as Overview)
      })
      .catch((e) => setError(e instanceof Error ? e.message : "Couldn't load what the director knows."))
  }, [eid])

  if (error) return <p className="text-sm text-mad-vermillion">{error}</p>
  if (!data) {
    return (
      <p className="flex items-center gap-2 text-sm text-neutral-500">
        <Loader2 className="size-4 animate-spin" aria-hidden /> Reading the brain
      </p>
    )
  }

  const v = data.voice
  const voiceStatus = v.tone && (v.tagline || v.mission) ? "good" : v.tone || v.tagline || v.mission ? "thin" : "empty"

  return (
    <div className="space-y-4">
      <div>
        <p className="font-typewriter text-[0.72rem] font-bold tracking-widest text-mad-vermillion uppercase">What the creative director knows</p>
        <p className="mt-1 max-w-2xl text-sm text-neutral-600">
          Every morning the director reads this before drafting the day's posts. Most of it updates itself from your stock, your posts and
          their results. The parts marked to set are the ones only you can tell it.
        </p>
      </div>

      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        <Card title="Voice" status={voiceStatus} edit={{ label: "Edit the voice", onClick: () => onOpen("dna") }}>
          {v.tone ? <p><span className="font-semibold">Tone:</span> {v.tone}</p> : null}
          {v.tagline ? <p><span className="font-semibold">Tagline:</span> {v.tagline}</p> : null}
          {v.mission ? <p><span className="font-semibold">Mission:</span> {v.mission}</p> : null}
          {!v.tone && !v.tagline && !v.mission ? <p className="text-neutral-500">Tell it how the brand sounds.</p> : null}
        </Card>

        <Card title="Look" status={v.look || v.vibes.length ? "good" : "empty"} edit={{ label: "Edit the look", onClick: () => onOpen("look") }}>
          {v.look ? <p>{v.look}</p> : <p className="text-neutral-500">Colours, fonts and the feel of the feed.</p>}
          {v.vibes.length ? <p className="mt-1 text-neutral-600">Vibes: {v.vibes.join(", ")}</p> : null}
        </Card>

        <Card title="Never say" status={v.avoid.length ? "good" : "thin"} edit={{ label: "Edit words to avoid", onClick: () => onOpen("words") }}>
          {v.avoid.length ? <p>{v.avoid.join(", ")}</p> : <p className="text-neutral-500">Words the brand never uses, like "cheap".</p>}
        </Card>

        <Card title="Who it's talking to" status={data.audiences.length >= 2 ? "good" : data.audiences.length ? "thin" : "empty"} edit={{ label: "Edit audiences", onClick: () => onOpen("audiences") }}>
          {list(data.audiences, 4)}
        </Card>

        <Card title="Facts to get right" status={data.facts.length ? "good" : "empty"} edit={{ label: "Edit facts", href: `/themes?eid=${eid}` }}>
          {list(data.facts, 4)}
        </Card>

        <Card title="Wants list" status={data.wants.length ? "good" : "thin"} edit={{ label: "Edit the wants list", href: `/templates/wls-wants?eid=${eid}` }}>
          {data.wants.length ? <p>{data.wants.join(", ")}</p> : <p className="text-neutral-500">Pieces you're looking to bring in.</p>}
        </Card>

        <Card title="Stock it can feature">
          <p>
            <span className="text-2xl font-bold tabular-nums">{data.stock.pieces}</span> pieces for sale and not used in the last 60 days
          </p>
          <p className="text-neutral-600">
            {data.stock.shopPieces} shop stock{data.stock.sellerPieces ? `, ${data.stock.sellerPieces} from marketplace sellers` : ""}. Updates when stock comes in.
          </p>
        </Card>

        <Card title="This week">
          {data.dotsThisWeek.length ? <p className="font-semibold">{data.dotsThisWeek.join(" · ")}</p> : null}
          <p className="text-neutral-600">NZ {data.season}.</p>
          {data.keyDates.length ? list(data.keyDates.map((d) => `${d.name}: in ${d.daysAway} days`), 3) : <p className="text-neutral-500">No key dates in the next four weeks.</p>}
        </Card>

        <Card title="What has worked">
          {data.best.length || data.lessons.length ? list([...data.best, ...data.lessons], 4) : <p className="text-neutral-500">Results show here once posts have been out a few days.</p>}
          <p className="mt-1 text-neutral-600">{data.recentPosts} posts in the last 30 days, so it won't repeat them.</p>
        </Card>
      </div>

      <div className="grid gap-2 md:grid-cols-3">
        <button type="button" onClick={() => onOpen("docs")} className="border-2 border-mad-black/30 p-3 text-left text-sm hover:border-mad-black">
          <span className="block font-typewriter text-xs font-bold tracking-widest uppercase">Documents</span>
          Brand guides and notes it can read.
        </button>
        <button type="button" onClick={() => onOpen("quotes")} className="border-2 border-mad-black/30 p-3 text-left text-sm hover:border-mad-black">
          <span className="block font-typewriter text-xs font-bold tracking-widest uppercase">Street Ear</span>
          Things customers actually say.
        </button>
        <button type="button" onClick={() => onOpen("memory")} className="border-2 border-mad-black/30 p-3 text-left text-sm hover:border-mad-black">
          <span className="block font-typewriter text-xs font-bold tracking-widest uppercase">Memory</span>
          What it has learned from past campaigns.
        </button>
      </div>

      <div className="border-t border-neutral-200 pt-3">
        <button type="button" onClick={() => setShowText((s) => !s)} className="inline-flex items-center gap-1 text-xs font-semibold text-neutral-600 hover:text-mad-black">
          {showText ? <ChevronUp className="size-3.5" /> : <ChevronDown className="size-3.5" />}
          {showText ? "Hide" : "See"} the full briefing, word for word
        </button>
        {showText ? (
          <pre className="mt-2 max-h-[28rem] overflow-auto whitespace-pre-wrap border border-neutral-200 bg-neutral-50 p-3 text-xs leading-relaxed">{data.text}</pre>
        ) : null}
      </div>
    </div>
  )
}
