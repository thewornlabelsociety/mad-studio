"use client"

import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react"
import { AlertTriangle, ArrowLeftRight, CalendarCheck, Check, Download, Link2, Loader2, Pencil, RefreshCw, Scissors, Share2, Sparkles, Undo2, Wand2, X } from "lucide-react"
import { toast } from "sonner"

import {
  DotSpecialArt,
  DotSpecialFields,
  dotSpecialIsStale,
  useDotSpecial,
  useSecondDotSpecial,
} from "@/components/templates/dot-special"
import { FabricPicker, listingFabric } from "@/components/templates/card-style-controls"
import { KitStoryCanvas } from "@/components/templates/kit-story-canvas"
import { pickSetBackgrounds } from "@/lib/brands/story-kit"
import { OpeningHoursStory, type TodayHours } from "@/components/templates/opening-hours-slides"
import { todayFromWebsite } from "@/components/templates/wls-opening-hours-workspace"
import type { VisualPresets } from "@/lib/entities/dna-schema"
import { saveDayDrafts } from "@/lib/planner/day-drafts"
import { uploadRenderedPng } from "@/lib/studio/final-artwork"
import { createClient } from "@/lib/supabase/client"
import {
  chunkFrames,
  groupByVibe,
  percentOffOf,
  pickArrivals,
  pickSale,
  setPostTime,
  swapInSet,
} from "@/lib/templates/daily-story-set"
import { SELLER_STORY_CORNER, TODAY_STORY_CORNER, useStoryCardStyle, withoutPrices } from "@/lib/templates/story-card-style"
import {
  bakeStoryPng,
  copyStoryLink,
  markInStorySet,
  onTouchDevice,
  shareOrDownloadStory,
  storyCardWords,
  useKitStories,
  type KitStory,
} from "@/lib/templates/use-kit-stories"
import { nzDateKey, parseWebsiteHours, type WebsiteContact } from "@/lib/templates/wls-opening-hours"
import { useBrandSetting } from "@/lib/use-brand-setting"
import { useRememberedState } from "@/lib/use-remembered-state"
import { cn } from "@/lib/utils"
import { dotDiscountLine, nzToday } from "@/lib/templates/dot-specials"
import { mondayOf, shopDotSpecials } from "@/lib/templates/shop-dot-calendar"
import type { DotSpecial } from "@/components/templates/dot-special"
import type { WornLabelTagColorName } from "@/types/social-creative"

type Props = {
  entityId: string
  entityName: string
  industry?: string | null
  brandIdentity?: { visual_presets?: VisualPresets | null } | null
}

type Mode = "manual" | "auto"

/** The kind the set's posts are saved under, one per batch of up to 10 frames. */
const SET_KIND = "daily_story_set"
/** Hours Stories booked on their own: every morning by the server, or from the Opening hours page. */
const HOURS_KINDS = ["daily_hours_story", "opening_hours_story"]

type Frame = { id: string; label: string; render: (ref: (node: HTMLDivElement | null) => void) => ReactNode }

/**
 * Today's Story set, built from what's in the shop: today's hours, up to 10
 * new arrivals grouped by vibe, the week's dot specials, then up to 5 pieces
 * at 25% off and 5 at 50% off. Manual: check it and approve. Auto: it books
 * itself for 8am when the app is opened. Posts as Instagram and Facebook Stories.
 */
export function DailyStorySet({ entityId, entityName, industry = null, brandIdentity = null }: Props) {
  const [mode, setMode] = useBrandSetting<Mode>(entityId, "daily_story_mode", `mad.dailyStoryMode.${entityId}`, "manual")
  const [savedCardStyle] = useStoryCardStyle(entityId)
  // Today's Stories never carry prices.
  const cardStyle = withoutPrices(savedCardStyle)
  const [firstDot, setFirstDot] = useDotSpecial(entityId)
  const [secondDot, setSecondDot] = useSecondDotSpecial(entityId)
  // Which dot special is open for editing under the strip.
  const [editingDot, setEditingDot] = useState<0 | 1 | null>(null)
  const [refreshing, setRefreshing] = useState(false)
  const [unbooking, setUnbooking] = useState(false)
  const [dotBackgroundId] = useBrandSetting<string | null>(
    entityId,
    "dot_special_background",
    `mad.dotSpecial.${entityId}.background`,
    "charcoal"
  )
  const todayKey = nzDateKey()
  // Frames left out today; tomorrow starts fresh.
  const [left, setLeft] = useState<Set<string>>(new Set())
  const [contact, setContact] = useState<WebsiteContact | null>(null)
  const [booked, setBooked] = useState<{ status: "scheduled" | "posted"; at: Date } | null | undefined>(undefined)
  const [booking, setBooking] = useState(false)
  /** Today's hours already went up (or are booked) as a Story of their own, so the set leaves them out. */
  const [hoursBooked, setHoursBooked] = useState(false)
  const autoTried = useRef(false)
  // Saving stops if the page is left part way, rather than booking half a set.
  const mounted = useRef(true)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])
  // Closing the tab or reloading while the set saves asks first.
  useEffect(() => {
    if (!booking) return
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault()
      event.returnValue = ""
    }
    window.addEventListener("beforeunload", warn)
    return () => window.removeEventListener("beforeunload", warn)
  }, [booking])
  const nodes = useRef<Record<string, HTMLDivElement | null>>({})
  const [savingOne, setSavingOne] = useState<string | null>(null)
  const [onPhone] = useState(onTouchDevice)

  // Cutouts only for the pieces in the set (the list comes first).
  const [cutoutIds, setCutoutIds] = useState<string[]>([])
  const { kit, eligible, loaded, stories, cutoutFailed, reload, patch } = useKitStories({
    entityId,
    entityName,
    industry,
    brandIdentity,
    isWornLabel: true,
    cutoutIds,
  })

  const pieces = useMemo(
    () =>
      eligible.map((row) => ({
        id: row.marketingEntityId,
        wasPrice: row.wasPrice ?? null,
        price: row.price,
        discountedAt: row.discountedAt ?? null,
        storySharedAt: row.usage.storySharedAt ?? null,
        storySetAt: row.usage.storySetAt ?? null,
        dotColour: row.dotColour ?? null,
      })),
    [eligible]
  )
  // Pieces out in an earlier day's set are skipped; today's booked set keeps its own.
  const todayStart = useMemo(() => {
    const start = new Date()
    start.setHours(0, 0, 0, 0)
    return start.toISOString()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [todayKey])
  // Pieces swapped in by hand today: the piece taken out maps to the one put in.
  const [swapsByDay, setSwapsByDay] = useRememberedState<{ day: string; swaps: Record<string, string> }>(
    `mad.storySetSwaps.${entityId}`,
    { day: "", swaps: {} }
  )
  const swaps = useMemo(() => (swapsByDay.day === todayKey ? swapsByDay.swaps : {}), [swapsByDay, todayKey])
  // Every new arrival that could go in today's set, newest first.
  const arrivalPool = useMemo(() => pickArrivals(pieces, Number.MAX_SAFE_INTEGER, todayStart).map((p) => p.id), [pieces, todayStart])
  const arrivalIds = useMemo(
    () => swapInSet(arrivalPool.slice(0, 10), swaps, arrivalPool),
    [arrivalPool, swaps]
  )
  // Which Story is open for editing under the strip.
  const [editingId, setEditingId] = useState<string | null>(null)
  const [swapping, setSwapping] = useState(false)
  // This week's dot specials, from the shop's own dot calendar.
  const shopDots = useMemo(() => shopDotSpecials(nzToday()), [todayKey])
  const weekStart = useMemo(() => {
    // Monday 00:00 in NZ, as an instant: today's local midnight less the days since Monday.
    const today = nzToday()
    const days = Math.round((Date.parse(today) - Date.parse(mondayOf(today))) / 86_400_000)
    const start = new Date(todayStart)
    start.setDate(start.getDate() - days)
    return start.toISOString()
  }, [todayStart])
  const sale = useMemo(
    () =>
      pickSale(pieces, 5, {
        todayStart,
        weekStart,
        dots: {
          quarter: shopDots.find((dot) => dot.percent === 25)?.colour ?? null,
          half: shopDots.find((dot) => dot.percent === 50)?.colour ?? null,
        },
      }),
    [pieces, todayStart, weekStart, shopDots]
  )
  const saleByDot = [...sale.quarter, ...sale.half].some((piece) => piece.dotColour)
  const dotName = (percent: 25 | 50) => {
    const colour = shopDots.find((dot) => dot.percent === percent)?.colour
    return colour ? `${colour.charAt(0)}${colour.slice(1).toLowerCase()} dot` : null
  }
  useEffect(() => {
    const ids = [...arrivalIds, ...sale.quarter.map((p) => p.id), ...sale.half.map((p) => p.id)]
    setCutoutIds((current) => (current.join() === ids.join() ? current : ids))
  }, [arrivalIds, sale])

  const storyOf = useCallback((id: string) => stories.get(id) ?? null, [stories])
  const setStories = useMemo(
    () => [...arrivalIds, ...sale.quarter.map((p) => p.id), ...sale.half.map((p) => p.id)]
      .map(storyOf)
      .filter((s): s is KitStory => s != null),
    [arrivalIds, sale, storyOf]
  )
  // One colour plan for the whole set: matched colours, no forced change from frame to frame.
  const setBackgrounds = useMemo(
    () =>
      pickSetBackgrounds({
        kit,
        pieces: setStories.map((story) => ({
          id: story.row.marketingEntityId,
          traits: story.traits,
          chosenId: story.edits.backgroundId ?? null,
        })),
      }),
    [kit, setStories]
  )
  const backgroundOf = useCallback(
    (story: KitStory) => setBackgrounds.get(story.row.marketingEntityId) ?? story.background,
    [setBackgrounds]
  )
  // Pieces on the same colour sit together, and by vibe within a colour.
  const arrivals = useMemo(
    () =>
      groupByVibe(
        groupByVibe(arrivalIds.map(storyOf).filter((s): s is KitStory => s != null), (s) => s.vibe),
        (s) => backgroundOf(s).id
      ),
    [arrivalIds, storyOf, backgroundOf]
  )
  const byColour = (list: KitStory[]) => groupByVibe(list, (s) => backgroundOf(s).id)
  const quarter = byColour(sale.quarter.map((p) => storyOf(p.id)).filter((s): s is KitStory => s != null))
  const half = byColour(sale.half.map((p) => storyOf(p.id)).filter((s): s is KitStory => s != null))

  // Today's hours from the website.
  const loadContact = useCallback(async () => {
    try {
      const response = await fetch("/api/website/opening-hours")
      const payload = (await response.json()) as { contact?: WebsiteContact }
      if (payload.contact) setContact(payload.contact)
    } catch {
      // Keeps the hours it had.
    }
  }, [])
  useEffect(() => {
    void loadContact()
  }, [loadContact])
  const hours: TodayHours | null = useMemo(
    () => (contact ? todayFromWebsite(parseWebsiteHours(contact), todayKey) : null),
    [contact, todayKey]
  )
  const location = contact ? parseWebsiteHours(contact).location : ""

  // Whether today's set is already booked or out.
  const checkBooked = useCallback(async () => {
    const start = new Date()
    start.setHours(0, 0, 0, 0)
    const end = new Date(start)
    end.setDate(end.getDate() + 1)
    const { data } = await createClient()
      .from("scheduled_posts")
      .select("status, scheduled_time")
      .eq("entity_id", entityId)
      .like("payload->>draft_kind", `${SET_KIND}%`)
      .neq("status", "cancelled")
      .gte("scheduled_time", start.toISOString())
      .lt("scheduled_time", end.toISOString())
      .order("scheduled_time", { ascending: true })
    const { data: hoursRows } = await createClient()
      .from("scheduled_posts")
      .select("id")
      .eq("entity_id", entityId)
      .in("payload->>draft_kind", HOURS_KINDS)
      .neq("status", "cancelled")
      .gte("scheduled_time", start.toISOString())
      .lt("scheduled_time", end.toISOString())
      .limit(1)
    setHoursBooked((hoursRows ?? []).length > 0)
    const rows = (data ?? []) as Array<{ status: string; scheduled_time: string }>
    if (rows.length === 0) return setBooked(null)
    setBooked({
      status: rows.every((row) => row.status === "published") ? "posted" : "scheduled",
      at: new Date(rows[0].scheduled_time),
    })
  }, [entityId])
  useEffect(() => {
    void checkBooked()
  }, [checkBooked])

  const kitBackground = (id: string) => kit.find((bg) => bg.id === id) ?? kit[0]
  const hoursBackground = kitBackground("charcoal")
  const dotBackground = kitBackground(dotBackgroundId ?? "charcoal")

  const pieceFrame = (story: KitStory, tag: string, onSale: boolean, corner = TODAY_STORY_CORNER): Frame => ({
    id: story.row.marketingEntityId,
    label: story.designer ?? "Piece",
    render: (ref) => (
      <KitStoryCanvas
        ref={ref}
        // Your own words, fabric and photo placement for this piece carry into the set.
        {...storyCardWords(story)}
        background={backgroundOf(story)}
        brandName={entityName}
        tag={tag}
        priceLabel={null}
        subject={story.subject}
        imageUrl={story.cutoutUrl || cutoutFailed[story.row.marketingEntityId] ? story.imageUrl : null}
        percentOff={onSale && story.row.wasPrice != null ? percentOffOf(story.row.wasPrice, Number(story.row.price)) : null}
        cardStyle={cardStyle}
        cornerLabel={story.row.sellerName ? SELLER_STORY_CORNER : corner}
        showLinkGuide={false}
      />
    ),
  })

  // Dot specials: this week's colours from the shop's calendar, so they're
  // always current. One saved this week in the same colour wins (your own
  // words); other dot specials saved this week (e.g. store stock) join them.
  const savedDots = [
    { slot: 0 as const, dot: firstDot as DotSpecial },
    ...(secondDot.on ? [{ slot: 1 as const, dot: secondDot as DotSpecial }] : []),
  ]
  const currentSaved = savedDots.filter((saved) => !dotSpecialIsStale(saved.dot))
  const dotSources: Array<{ id: string; dot: DotSpecial; slot: 0 | 1 | null; stale: boolean }> =
    shopDots.length > 0
      ? [
          ...shopDots.map((shop) => {
            const own = currentSaved.find((saved) => saved.dot.color === shop.colour)
            return {
              id: `dot-${shop.colour.toLowerCase()}`,
              slot: own?.slot ?? null,
              stale: false,
              dot:
                own?.dot ??
                ({
                  color: shop.colour as WornLabelTagColorName,
                  discount: `${shop.percent}% off`,
                  when: "This week only",
                  line: firstDot.line,
                  footer: firstDot.footer,
                  setAt: nzToday(),
                } satisfies DotSpecial),
            }
          }),
          ...currentSaved
            .filter((saved) => !shopDots.some((shop) => shop.colour === saved.dot.color))
            .map((saved) => ({ id: `dot-${saved.slot}`, slot: saved.slot, stale: false, dot: saved.dot })),
        ]
      : savedDots.map((saved) => ({
          id: `dot-${saved.slot}`,
          slot: saved.slot,
          stale: dotSpecialIsStale(saved.dot),
          dot: saved.dot,
        }))

  /** Edit a dot special; one straight from the shop's calendar is saved first so it can be changed. */
  function editDot(source: { dot: DotSpecial; slot: 0 | 1 | null }) {
    setEditingId(null)
    if (source.slot != null) {
      setEditingDot((current) => (current === source.slot ? null : source.slot))
      return
    }
    const secondFree = !secondDot.on || dotSpecialIsStale(secondDot)
    const slot: 0 | 1 = secondFree ? 1 : dotSpecialIsStale(firstDot) ? 0 : 1
    if (slot === 0) setFirstDot({ ...firstDot, ...source.dot })
    else setSecondDot({ ...secondDot, ...source.dot, on: true })
    setEditingDot(slot)
  }

  const frames: Array<Frame & { section: string; dotSource?: (typeof dotSources)[number]; stale?: boolean }> = [
    ...(hours && !hoursBooked
      ? [
          {
            id: "hours",
            section: "Hours",
            label: `${hours.kicker} ${hours.day}`,
            render: (ref: (node: HTMLDivElement | null) => void) => (
              <OpeningHoursStory
                ref={ref}
                background={hoursBackground}
                brandName={entityName}
                post={{ mode: "today", today: hours, location }}
                linkSpace={false}
              />
            ),
          },
        ]
      : []),
    // The shop's own new stock, then marketplace sellers' pieces (online only) in a line of their own.
    ...arrivals.filter((story) => !story.row.sellerName).map((story) => ({ ...pieceFrame(story, "New in", false), section: "New arrivals" })),
    ...arrivals.filter((story) => story.row.sellerName).map((story) => ({ ...pieceFrame(story, "New in", false, SELLER_STORY_CORNER), section: "From our sellers · online only" })),
    ...dotSources.map((source) => ({
      id: source.id,
      section: "Dot specials",
      dotSource: source,
      stale: source.stale,
      label: `${source.dot.color.toLowerCase()} dot ${dotDiscountLine(source.dot.discount)}`,
      render: (ref: (node: HTMLDivElement | null) => void) => (
        <DotSpecialArt ref={ref} special={source.dot} background={dotBackground} brandName={entityName} aspect="story" />
      ),
    })),
    ...quarter.map((story) => ({
      ...pieceFrame(story, "Sale", true),
      section: saleByDot && dotName(25) ? `${dotName(25)} 25% off` : "25% off",
    })),
    ...half.map((story) => ({
      ...pieceFrame(story, "Sale", true),
      section: saleByDot && dotName(50) ? `${dotName(50)} 50% off` : "50% off",
    })),
  ]
  // An out-of-date dot special stays out until it's edited or confirmed.
  const included = frames.filter((frame) => !left.has(frame.id) && !frame.stale)
  // Ready once every piece in the set has its cutout (or has given up on one).
  const waiting = [...arrivals, ...quarter, ...half].filter(
    (story) => !story.cutoutUrl && !cutoutFailed[story.row.marketingEntityId]
  ).length
  const ready = loaded && contact != null && waiting === 0 && included.length > 0

  async function book(how: Mode) {
    if (booking) return
    setBooking(true)
    try {
      const urls: string[] = []
      const pieceIds: string[] = []
      // One frame that won't render (usually a photo that won't load) is left out,
      // so it doesn't stop the rest of the set going up.
      const leftOut: string[] = []
      let firstProblem = ""
      let withHours = false
      const leftPage = () =>
        new Error("Nothing was booked, because the Today page was closed before the set finished saving. Open Today and book it again.")
      for (const frame of included) {
        if (!mounted.current) throw leftPage()
        const node = nodes.current[frame.id]
        if (!node) {
          leftOut.push(frame.label)
          firstProblem ||= "it wasn't on the page"
          continue
        }
        try {
          const { blob } = await bakeStoryPng(node)
          if (!mounted.current) throw leftPage()
          urls.push(await uploadRenderedPng(blob, entityId))
          if (frame.id === "hours") withHours = true
          if (stories.has(frame.id)) pieceIds.push(frame.id)
        } catch (error) {
          if (!mounted.current) throw leftPage()
          console.error("[daily stories] frame failed", frame.id, error)
          leftOut.push(frame.label)
          firstProblem ||= error instanceof Error ? error.message : "its photo wouldn't load"
        }
      }
      if (!mounted.current) throw leftPage()
      if (urls.length === 0) {
        throw new Error(leftOut.length ? `None of the Stories could be made: ${firstProblem}.` : "The Stories aren't ready yet.")
      }
      if (leftOut.length > 0) {
        toast.warning(
          `${leftOut.length} Stor${leftOut.length === 1 ? "y was" : "ies were"} left out (${firstProblem}): ${leftOut.slice(0, 3).join(", ")}${leftOut.length > 3 ? "…" : ""}. Untick ${leftOut.length === 1 ? "it" : "them"} or try again.`
        )
      }
      const start = setPostTime(new Date(), 8)
      const batches = chunkFrames(urls, 10)
      await saveDayDrafts({
        entityId,
        day: start,
        status: "scheduled",
        drafts: batches.map((batch, index) => ({
          kind: `${SET_KIND}_${index + 1}`,
          platforms: ["instagram_story", "facebook_story"],
          title: batches.length > 1 ? `Today's Stories (${index + 1} of ${batches.length})` : "Today's Stories",
          caption: "",
          mediaUrls: batch,
          // So the server's morning hours Story knows today's hours are already in the set.
          data: { includes_hours: withHours },
          hour: start.getHours(),
          // A minute apart, so the batches go up in order.
          time: new Date(start.getTime() + index * 60 * 1000),
        })),
      })
      // So tomorrow's set moves on to pieces that haven't been out yet.
      const unmarked = await markInStorySet(entityId, pieceIds, true)
      if (unmarked > 0) {
        toast.warning(`${unmarked} piece${unmarked === 1 ? "" : "s"} couldn't be marked as posted, so may show again tomorrow.`)
      }
      toast.success(
        `${urls.length} Stories booked for ${start.toLocaleTimeString("en-NZ", { hour: "numeric", minute: "2-digit" })} on Instagram and Facebook${how === "auto" ? " (automatically)" : ""}.`
      )
      await checkBooked()
    } catch (error) {
      console.error("[daily stories] booking failed", error)
      toast.error(error instanceof Error ? `Couldn't book today's Stories: ${error.message}` : "Couldn't book today's Stories. Check your connection and try again.")
    } finally {
      setBooking(false)
    }
  }

  /** Save one piece's Story to post by hand, so a shop link sticker can go on it. */
  async function saveOne(story: KitStory) {
    const id = story.row.marketingEntityId
    const node = nodes.current[id]
    if (!node || savingOne) return
    setSavingOne(id)
    try {
      const baked = await bakeStoryPng(node)
      const result = await shareOrDownloadStory({ ...baked, filename: `wls-story-${story.row.websiteItemId}.png` })
      if (result === "downloaded") toast.success("Story image downloaded. Post it, then add a link sticker with the shop link.")
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Couldn't save the image.")
    } finally {
      setSavingOne(null)
    }
  }

  /** Check the shop for new stock and markdowns, then rebuild the set from scratch. */
  async function refresh() {
    if (refreshing) return
    setRefreshing(true)
    try {
      const response = await fetch("/api/sync/pull-new-arrivals", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ entityId }),
      })
      const payload = (await response.json().catch(() => ({}))) as { imported?: number; error?: string }
      if (!response.ok) throw new Error(payload.error ?? "Couldn't check the shop.")
      setLeft(new Set())
      await Promise.all([reload(), loadContact(), checkBooked()])
      toast.success(
        payload.imported
          ? `${payload.imported} new arrival${payload.imported === 1 ? "" : "s"} added to today's set.`
          : "Today's set is up to date with the shop."
      )
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Couldn't refresh today's set.")
    } finally {
      setRefreshing(false)
    }
  }

  /** Take today's booked set back off the queue so it can be edited and approved again. */
  async function unbook() {
    if (unbooking) return
    setUnbooking(true)
    try {
      const start = new Date()
      start.setHours(0, 0, 0, 0)
      const end = new Date(start)
      end.setDate(end.getDate() + 1)
      const { error } = await createClient()
        .from("scheduled_posts")
        .update({ status: "cancelled", updated_at: new Date().toISOString() })
        .eq("entity_id", entityId)
        .like("payload->>draft_kind", `${SET_KIND}%`)
        .in("status", ["scheduled", "draft", "failed"])
        .gte("scheduled_time", start.toISOString())
        .lt("scheduled_time", end.toISOString())
      if (error) throw new Error(error.message)
      // Back in the running for today's set once it's approved again.
      const setIds = [...arrivals, ...quarter, ...half]
        .filter((story) => story.row.usage.storySetAt && story.row.usage.storySetAt >= todayStart)
        .map((story) => story.row.marketingEntityId)
      await markInStorySet(entityId, setIds, false)
      // Stops Auto booking it straight back while it's being edited.
      autoTried.current = true
      await checkBooked()
      toast.success("Today's set is off the queue. Edit it, then approve again.")
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Couldn't take today's set off the queue.")
    } finally {
      setUnbooking(false)
    }
  }

  /** Open (or close) the editor for one piece's Story. */
  function openEditor(id: string) {
    setSwapping(false)
    setEditingDot(null)
    setEditingId((current) => (current === id ? null : id))
  }

  /** Put another new arrival in this piece's place in today's set. */
  function swapPiece(outId: string, inId: string) {
    setSwapsByDay((current) => {
      const base = current.day === todayKey ? current.swaps : {}
      const next = { ...base, [outId]: inId }
      // Swapping a piece back to one it replaced undoes that swap.
      if (base[inId] === outId) delete next[inId]
      return { day: todayKey, swaps: next }
    })
    setEditingId(inId)
    setSwapping(false)
  }

  // Auto: once the set is ready and nothing is booked today, book it (once per visit).
  useEffect(() => {
    if (mode !== "auto" || autoTried.current || booked !== null || !ready) return
    autoTried.current = true
    // A beat for the photos to paint before they're saved.
    const timer = window.setTimeout(() => void book("auto"), 1500)
    return () => window.clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, booked, ready])

  const status =
    booked === undefined
      ? "Checking…"
      : booked
        ? booked.status === "posted"
          ? "Posted today"
          : `Booked for ${booked.at.toLocaleTimeString("en-NZ", { hour: "numeric", minute: "2-digit" })}`
        : !loaded || contact == null
          ? "Getting today's set ready…"
          : waiting > 0
            ? `Cutting out ${waiting} piece${waiting === 1 ? "" : "s"}…`
            : mode === "auto"
              ? "Booking automatically…"
              : "Ready to approve"

  let lastSection = ""
  return (
    <section aria-labelledby="daily-set-heading" className="grid gap-3 border-2 border-mad-black bg-white p-3">
      <div data-card-head="inset" className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 id="daily-set-heading" className="flex items-center gap-1.5 font-typewriter text-xs font-bold uppercase tracking-widest">
            <Sparkles className="size-3.5" aria-hidden /> Today&apos;s Story set
          </h2>
          <p className="mt-0.5 text-xs text-mad-black/60" data-card-sub>
            {included.length} frames · Instagram and Facebook Stories · {status}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex border-2 border-mad-black" role="group" aria-label="How today's set goes out">
            {(
              [
                { id: "manual", label: "Manual", hint: "Check it, then approve" },
                { id: "auto", label: "Auto", hint: "Books itself for 8am when the app is opened" },
              ] as const
            ).map((option) => (
              <button
                key={option.id}
                type="button"
                onClick={() => setMode(option.id)}
                aria-pressed={mode === option.id}
                title={option.hint}
                className={cn(
                  "h-8 px-3 font-typewriter text-[0.7rem] font-bold uppercase tracking-wider",
                  mode === option.id ? "bg-mad-black text-mad-white" : "hover:bg-[#F4EFE6]"
                )}
              >
                {option.label}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => void refresh()}
            disabled={refreshing || booking}
            title="Refresh: check the shop for new stock and markdowns, then rebuild today's set"
            aria-label="Refresh today's set"
            className="inline-flex size-8 items-center justify-center border-2 border-mad-black hover:bg-[#F4EFE6] disabled:opacity-40"
          >
            <RefreshCw className={cn("size-3.5", refreshing && "animate-spin")} aria-hidden />
          </button>
          {booked ? (
            <>
              <span className="inline-flex h-8 items-center gap-1.5 bg-emerald-100 px-2.5 text-xs font-medium text-emerald-800">
                <Check className="size-3.5" aria-hidden /> {status}
              </span>
              {booked.status === "scheduled" ? (
                <button
                  type="button"
                  onClick={() => void unbook()}
                  disabled={unbooking}
                  title="Take today's set off the queue to edit it, then approve again"
                  aria-label="Unbook today's set to edit it"
                  className="inline-flex size-8 items-center justify-center border-2 border-mad-black hover:bg-[#F4EFE6] disabled:opacity-40"
                >
                  {unbooking ? <Loader2 className="size-3.5 animate-spin" aria-hidden /> : <Undo2 className="size-3.5" aria-hidden />}
                </button>
              ) : null}
            </>
          ) : (
            <button
              type="button"
              onClick={() => void book("manual")}
              disabled={!ready || booking || booked === undefined}
              className="inline-flex h-8 items-center gap-1.5 border-2 border-mad-black bg-mad-black px-3 font-typewriter text-[0.7rem] font-bold uppercase tracking-wider text-mad-white hover:bg-mad-vermillion disabled:opacity-40"
            >
              {booking ? <Loader2 className="size-3.5 animate-spin" aria-hidden /> : <CalendarCheck className="size-3.5" aria-hidden />}
              {booking
                ? "Booking…"
                : `Approve for ${setPostTime(new Date(), 8).toLocaleTimeString("en-NZ", { hour: "numeric", minute: "2-digit" })}`}
            </button>
          )}
        </div>
      </div>

      {frames.length === 0 ? (
        <p className="flex items-center gap-2 text-sm text-mad-black/60">
          <RefreshCw className="size-4 animate-spin" aria-hidden /> Getting today&apos;s set ready…
        </p>
      ) : (
        <ol className="flex gap-3 overflow-x-auto pb-2">
          {frames.map((frame) => {
            const out = left.has(frame.id)
            const heading = frame.section !== lastSection ? frame.section : null
            lastSection = frame.section
            const story = stories.get(frame.id)
            const cutting = story && !story.cutoutUrl && !cutoutFailed[frame.id]
            return (
              <li key={frame.id} className="flex w-[120px] shrink-0 flex-col gap-1">
                <span className="h-4 truncate font-typewriter text-[10px] uppercase tracking-widest text-mad-black/60">
                  {heading ?? ""}
                </span>
                <div
                  className={cn(
                    "relative overflow-hidden rounded-sm shadow-md",
                    (out || frame.stale) && "opacity-30",
                    story && "cursor-pointer",
                    story && editingId === frame.id && "ring-2 ring-mad-black ring-offset-2"
                  )}
                  {...(story
                    ? {
                        role: "button",
                        tabIndex: 0,
                        "aria-label": `Edit the ${frame.label} Story`,
                        "aria-pressed": editingId === frame.id,
                        title: "Tap to change its colour card, fabric or piece",
                        onClick: () => openEditor(frame.id),
                        onKeyDown: (event: KeyboardEvent) => {
                          if (event.key === "Enter" || event.key === " ") {
                            event.preventDefault()
                            openEditor(frame.id)
                          }
                        },
                      }
                    : {})}
                >
                  {frame.render((node) => {
                    nodes.current[frame.id] = node
                  })}
                  {cutting ? (
                    <div className="absolute inset-x-0 top-1/3 flex justify-center text-white">
                      <Scissors className="size-4 animate-pulse" aria-hidden />
                    </div>
                  ) : null}
                </div>
                {frame.dotSource ? (
                  <div className="flex items-center gap-1">
                    {frame.stale ? (
                      <span
                        className="inline-flex min-w-0 flex-1 items-center gap-1 text-[11px] font-medium text-mad-vermillion"
                        title="Last week's dot special. Edit it, or confirm it's still running, to put it in the set."
                      >
                        <AlertTriangle className="size-3 shrink-0" aria-hidden />
                        <span className="truncate">Out of date</span>
                      </span>
                    ) : (
                      <span className="flex-1" />
                    )}
                    <button
                      type="button"
                      onClick={() => frame.dotSource && editDot(frame.dotSource)}
                      disabled={booked != null}
                      aria-pressed={frame.dotSource.slot != null && editingDot === frame.dotSource.slot}
                      title="Edit this dot special"
                      aria-label="Edit this dot special"
                      className="inline-flex size-6 items-center justify-center border border-mad-black/40 hover:border-mad-black disabled:opacity-40"
                    >
                      <Pencil className="size-3" aria-hidden />
                    </button>
                  </div>
                ) : null}
                {story ? (
                  <div className="flex gap-1">
                    <button
                      type="button"
                      onClick={() => void saveOne(story)}
                      disabled={Boolean(cutting) || savingOne != null}
                      title="Save this Story to post on its own with a link sticker"
                      aria-label={`Save the ${frame.label} Story`}
                      className="inline-flex h-6 flex-1 items-center justify-center gap-1 border border-mad-black/40 text-[11px] font-semibold hover:border-mad-black disabled:opacity-40"
                    >
                      {savingOne === frame.id ? (
                        <Loader2 className="size-3 animate-spin" aria-hidden />
                      ) : onPhone ? (
                        <Share2 className="size-3" aria-hidden />
                      ) : (
                        <Download className="size-3" aria-hidden />
                      )}
                      Save
                    </button>
                    <button
                      type="button"
                      onClick={() => void copyStoryLink(story.row.destinationUrl)}
                      disabled={!story.row.destinationUrl}
                      title="Copy the shop link for a link sticker"
                      aria-label={`Copy the shop link for ${frame.label}`}
                      className="inline-flex h-6 flex-1 items-center justify-center gap-1 border border-mad-black/40 text-[11px] font-semibold hover:border-mad-black disabled:opacity-40"
                    >
                      <Link2 className="size-3" aria-hidden />
                      Link
                    </button>
                  </div>
                ) : null}
                <label className={cn("flex items-center gap-1.5 text-[11px]", frame.stale && "hidden")}>
                  <input
                    type="checkbox"
                    checked={!out}
                    disabled={booked != null}
                    onChange={() =>
                      setLeft((current) => {
                        const next = new Set(current)
                        if (next.has(frame.id)) next.delete(frame.id)
                        else next.add(frame.id)
                        return next
                      })
                    }
                  />
                  <span className="truncate">In the set</span>
                </label>
              </li>
            )
          })}
        </ol>
      )}

      {editingId && stories.get(editingId) ? (
        <StoryEditor
          story={stories.get(editingId)!}
          background={backgroundOf(stories.get(editingId)!)}
          kit={kit}
          locked={booked != null}
          isArrival={arrivalIds.includes(editingId)}
          swapping={swapping}
          onToggleSwap={() => setSwapping((current) => !current)}
          candidates={arrivalPool
            .filter((id) => !arrivalIds.includes(id))
            .map((id) => stories.get(id))
            .filter((s): s is KitStory => s != null)}
          editHref={`/templates/wls-daily-story?eid=${encodeURIComponent(entityId)}&item=${encodeURIComponent(editingId)}`}
          onBackground={(backgroundId) => patch(editingId, { backgroundId })}
          onAllArrivals={(backgroundId) => {
            for (const story of arrivals) patch(story.row.marketingEntityId, { backgroundId })
            toast.success("Every new arrival in today's set is on that colour now.")
          }}
          onFabric={(fabric) => patch(editingId, { fabric })}
          onSwap={(inId) => swapPiece(editingId, inId)}
          onClose={() => setEditingId(null)}
        />
      ) : null}

      {editingDot != null && booked == null ? (
        <div className="grid gap-3 border-t-2 border-mad-black/10 pt-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="font-typewriter text-xs font-bold uppercase tracking-widest">
              {editingDot === 0 ? "This week's dot special" : "Second dot special"}
            </p>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  // Saving it unchanged marks it current for this week.
                  if (editingDot === 0) setFirstDot((current) => ({ ...current }))
                  else setSecondDot((current) => ({ ...current }))
                  setEditingDot(null)
                }}
                className="inline-flex h-8 items-center gap-1.5 border-2 border-mad-black bg-mad-black px-3 font-typewriter text-[0.7rem] font-bold uppercase tracking-wider text-mad-white hover:bg-mad-vermillion"
              >
                <Check className="size-3.5" aria-hidden /> Done, it&apos;s current
              </button>
            </div>
          </div>
          <div className="max-w-md">
            {editingDot === 0 ? (
              <DotSpecialFields special={firstDot} onChange={setFirstDot} />
            ) : (
              <DotSpecialFields
                special={secondDot}
                onChange={(action) =>
                  setSecondDot((current) => ({ ...current, ...(typeof action === "function" ? action(current) : action) }))
                }
              />
            )}
          </div>
        </div>
      ) : null}
    </section>
  )
}

/** Edit one Story in today's set: its colour card, its fabric, or swap the piece. */
function StoryEditor({
  story,
  background,
  kit,
  locked,
  isArrival,
  swapping,
  onToggleSwap,
  candidates,
  editHref,
  onBackground,
  onAllArrivals,
  onFabric,
  onSwap,
  onClose,
}: {
  story: KitStory
  background: KitStory["background"]
  kit: KitStory["background"][]
  locked: boolean
  isArrival: boolean
  swapping: boolean
  onToggleSwap: () => void
  candidates: KitStory[]
  editHref: string
  onBackground: (backgroundId: string | undefined) => void
  onAllArrivals: (backgroundId: string) => void
  onFabric: (fabric: string | null) => void
  onSwap: (inId: string) => void
  onClose: () => void
}) {
  const name = story.designer || story.row.title
  return (
    <div className="grid gap-3 border-t-2 border-mad-black/10 pt-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="min-w-0 truncate font-typewriter text-xs font-bold uppercase tracking-widest">Edit: {name}</p>
        <div className="flex items-center gap-2">
          <a
            href={editHref}
            className="inline-flex h-8 items-center gap-1.5 border-2 border-mad-black px-3 font-typewriter text-[0.7rem] font-bold uppercase tracking-wider hover:bg-[#F4EFE6]"
          >
            <Pencil className="size-3.5" aria-hidden /> Edit words and photo
          </a>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close the editor"
            className="inline-flex size-8 items-center justify-center border-2 border-mad-black hover:bg-[#F4EFE6]"
          >
            <X className="size-3.5" aria-hidden />
          </button>
        </div>
      </div>

      {locked ? (
        <p className="text-xs text-mad-black/60">Today&apos;s set is booked. Unbook it to make changes, then approve again.</p>
      ) : null}

      <div className="grid gap-2">
        <span className="font-typewriter text-xs uppercase tracking-widest">Colour card</span>
        <div className="flex flex-wrap items-center gap-2">
          {kit.map((bg) => {
            const active = bg.id === background.id
            return (
              <button
                key={bg.id}
                type="button"
                disabled={locked}
                onClick={() => onBackground(bg.id)}
                title={bg.name}
                aria-label={`Put this Story on ${bg.name}`}
                aria-pressed={active}
                className={cn(
                  "relative size-10 rounded-full border border-black/15 disabled:opacity-40",
                  active && "ring-2 ring-mad-black ring-offset-2"
                )}
                style={{ background: bg.color }}
              >
                {active ? <Check className="absolute inset-0 m-auto size-4" style={{ color: bg.text_color }} aria-hidden /> : null}
              </button>
            )
          })}
          {story.edits.backgroundId ? (
            <button
              type="button"
              disabled={locked}
              onClick={() => onBackground(undefined)}
              title="Let the set match the colour again"
              aria-label="Match the colour automatically"
              className="flex size-10 items-center justify-center rounded-full border border-dashed border-mad-black/50 text-mad-black/70 hover:text-mad-black disabled:opacity-40"
            >
              <Wand2 className="size-4" aria-hidden />
            </button>
          ) : null}
        </div>
        <div className="flex flex-wrap items-center gap-2 text-xs text-mad-black/60">
          <span>{background.name}</span>
          {isArrival ? (
            <button
              type="button"
              disabled={locked}
              onClick={() => onAllArrivals(background.id)}
              className="underline underline-offset-2 hover:text-mad-black disabled:opacity-40"
            >
              Put every new arrival on {background.name}
            </button>
          ) : null}
        </div>
      </div>

      <div className="grid gap-1.5">
        <span className="font-typewriter text-xs uppercase tracking-widest">Fabric</span>
        <div className={cn("flex items-center gap-2", locked && "pointer-events-none opacity-40")}>
          <FabricPicker
            value={story.edits.fabric ?? null}
            suggestion={listingFabric([story.row.title, story.row.description].filter(Boolean).join(" "))}
            pieceName={name}
            onChange={onFabric}
          />
          <span className="text-xs text-mad-black/60">Shows on this Story only, e.g. linen or silk.</span>
        </div>
      </div>

      {isArrival ? (
        <div className="grid gap-2">
          <button
            type="button"
            disabled={locked || candidates.length === 0}
            onClick={onToggleSwap}
            aria-expanded={swapping}
            className="inline-flex h-8 w-fit items-center gap-1.5 border-2 border-mad-black px-3 font-typewriter text-[0.7rem] font-bold uppercase tracking-wider hover:bg-[#F4EFE6] disabled:opacity-40"
          >
            <ArrowLeftRight className="size-3.5" aria-hidden />
            {candidates.length === 0 ? "No other new arrivals to swap in" : "Swap for another piece"}
          </button>
          {swapping && !locked ? (
            <ul className="flex gap-2 overflow-x-auto pb-1">
              {candidates.map((candidate) => (
                <li key={candidate.row.marketingEntityId} className="w-[84px] shrink-0">
                  <button
                    type="button"
                    onClick={() => onSwap(candidate.row.marketingEntityId)}
                    title={`Use ${candidate.designer || candidate.row.title} instead`}
                    className="grid w-full gap-1 text-left text-[11px] hover:opacity-80"
                  >
                    <span className="flex aspect-[9/16] items-center justify-center overflow-hidden rounded-sm border border-black/10 bg-[#F4EFE6]">
                      {candidate.imageUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={candidate.imageUrl} alt="" className="max-h-full max-w-full object-contain" loading="lazy" />
                      ) : null}
                    </span>
                    <span className="truncate">{candidate.designer || candidate.row.title}</span>
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}
