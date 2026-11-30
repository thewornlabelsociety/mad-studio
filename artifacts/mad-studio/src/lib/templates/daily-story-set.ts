/**
 * The daily Story set: today's hours, new arrivals grouped by vibe, the
 * week's dot specials, then pieces at 25% and 50% off. The picking rules
 * live here with no imports, so they can be tested on their own.
 */

export type SetPiece = {
  id: string
  wasPrice?: number | null
  price: number | null
  discountedAt?: string | null
  storySharedAt?: string | null
}

/** Whole-number percent off, e.g. was 40, now 30 gives 25. */
export function percentOffOf(was: number, now: number): number {
  if (!(was > 0) || now >= was) return 0
  return Math.round(((was - now) / was) * 100)
}

/** The newest new arrivals not yet in a Story: not marked down, never shared. */
export function pickArrivals<T extends SetPiece>(rows: T[], count = 10): T[] {
  return rows.filter((row) => row.wasPrice == null && !row.storySharedAt).slice(0, count)
}

/**
 * Pieces that share a vibe sit next to each other, the vibes in the order
 * they first appear, so the Stories flow by look rather than at random.
 */
export function groupByVibe<T>(items: T[], vibeOf: (item: T) => string | null | undefined): T[] {
  const groups = new Map<string, T[]>()
  for (const item of items) {
    const vibe = (vibeOf(item) ?? "").trim().toLowerCase()
    groups.set(vibe, [...(groups.get(vibe) ?? []), item])
  }
  return [...groups.values()].flat()
}

/** YYYY-MM-DD `days` before `ymd`. */
function daysBefore(ymd: string, days: number): string {
  const at = Date.parse(`${ymd.slice(0, 10)}T00:00:00Z`)
  return new Date(at - days * 86_400_000).toISOString().slice(0, 10)
}

/** The newest markdown date among the pieces, YYYY-MM-DD. */
function newestMarkdown(rows: SetPiece[]): string | null {
  let newest: string | null = null
  for (const row of rows) {
    const at = row.wasPrice != null ? row.discountedAt?.slice(0, 10) : null
    if (at && (!newest || at > newest)) newest = at
  }
  return newest
}

/**
 * Up to `perBucket` marked-down pieces at about 25% off and about 50% off.
 * "About" allows for prices rounded in the shop: 15–37% counts as 25% off,
 * 38–65% as 50% off. Each bucket draws from the latest week of markdowns
 * (all markdowns when that week has too few), newest first, and `rotation`
 * steps through it, so each day and each refresh shows the next pieces.
 */
export function pickSale<T extends SetPiece>(rows: T[], perBucket = 5, rotation = 0): { quarter: T[]; half: T[] } {
  const marked = rows
    .filter((row) => row.wasPrice != null && row.price != null)
    .sort((a, b) => (b.discountedAt ?? "").localeCompare(a.discountedAt ?? ""))
  const newest = newestMarkdown(marked)
  const weekStart = newest ? daysBefore(newest, 6) : null
  const off = (row: T) => percentOffOf(row.wasPrice!, row.price!)
  const pick = (bucket: T[]): T[] => {
    const recent = weekStart ? bucket.filter((row) => (row.discountedAt ?? "").slice(0, 10) >= weekStart) : []
    const pool = recent.length >= perBucket ? recent : bucket
    if (pool.length <= perBucket) return pool
    const start = (((rotation * perBucket) % pool.length) + pool.length) % pool.length
    return Array.from({ length: perBucket }, (_, i) => pool[(start + i) % pool.length])
  }
  return {
    quarter: pick(marked.filter((row) => off(row) >= 15 && off(row) <= 37)),
    half: pick(marked.filter((row) => off(row) >= 38 && off(row) <= 65)),
  }
}

export type ShopDot = {
  /** Upper-case tag colour, e.g. PURPLE. */
  color: string
  /** e.g. "50% off" (the card reads "up to 50% off"). */
  discount: string
  /** The newest markdown date behind it, YYYY-MM-DD. */
  since: string
}

/**
 * This week's dot special(s), read from the shop's markdowns: the dot colour
 * with the most pieces marked down in the latest week of markdowns, plus a
 * second colour when it has at least 30% as many. Discount is the deepest
 * bucket that colour reached (50% when any piece is about half off). Null
 * once the newest markdown is a week old, so last week's dot never shows.
 */
export function currentShopDots(
  rows: Array<SetPiece & { dotColour?: string | null }>,
  today: string
): ShopDot[] {
  const dotted = rows.filter((row) => row.wasPrice != null && row.price != null && row.dotColour?.trim() && row.discountedAt)
  const newest = newestMarkdown(dotted)
  if (!newest || newest < daysBefore(today, 7)) return []
  const weekStart = daysBefore(newest, 6)
  const byColour = new Map<string, { count: number; deepest: number; since: string }>()
  for (const row of dotted) {
    const at = row.discountedAt!.slice(0, 10)
    if (at < weekStart) continue
    const colour = row.dotColour!.trim().toUpperCase()
    const entry = byColour.get(colour) ?? { count: 0, deepest: 0, since: at }
    entry.count += 1
    entry.deepest = Math.max(entry.deepest, percentOffOf(row.wasPrice!, row.price!))
    if (at > entry.since) entry.since = at
    byColour.set(colour, entry)
  }
  const ranked = [...byColour.entries()].sort((a, b) => b[1].count - a[1].count)
  if (ranked.length === 0) return []
  const top = ranked[0][1].count
  return ranked
    .filter(([, entry], index) => index === 0 || (index === 1 && entry.count >= top * 0.3))
    .map(([color, entry]) => ({
      color,
      discount: entry.deepest >= 38 ? "50% off" : "25% off",
      since: entry.since,
    }))
}

/** Days since 1 Jan 1970 for a YYYY-MM-DD date: a counter that ticks over each day. */
export function dayNumber(ymd: string): number {
  return Math.floor(Date.parse(`${ymd.slice(0, 10)}T00:00:00Z`) / 86_400_000)
}

/** Instagram takes up to 10 Story frames per post, so a long set goes up in batches. */
export function chunkFrames<T>(frames: T[], size = 10): T[][] {
  const out: T[][] = []
  for (let i = 0; i < frames.length; i += size) out.push(frames.slice(i, i + size))
  return out
}

/**
 * When the set goes up: at `hour` today, or if that has passed, at the next
 * 5 minutes (at least 5 minutes away).
 */
export function setPostTime(now: Date, hour = 8): Date {
  const planned = new Date(now.getFullYear(), now.getMonth(), now.getDate(), hour, 0, 0, 0)
  if (planned.getTime() > now.getTime() + 5 * 60 * 1000) return planned
  const next = new Date(now.getTime() + 5 * 60 * 1000)
  next.setSeconds(0, 0)
  next.setMinutes(Math.ceil(next.getMinutes() / 5) * 5)
  return next
}
