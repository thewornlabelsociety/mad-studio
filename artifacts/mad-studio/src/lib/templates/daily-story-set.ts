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
  /** When the piece last went out in a daily set. */
  storySetAt?: string | null
}

/** Out in a set before `todayStart` (today's own set still shows its pieces). */
function inEarlierSet(row: SetPiece, todayStart: string | null): boolean {
  if (!row.storySetAt) return false
  return todayStart == null || row.storySetAt < todayStart
}

/** Whole-number percent off, e.g. was 40, now 30 gives 25. */
export function percentOffOf(was: number, now: number): number {
  if (!(was > 0) || now >= was) return 0
  return Math.round(((was - now) / was) * 100)
}

/**
 * The newest new arrivals not yet in a Story: not marked down, never shared,
 * and not in an earlier day's set. `todayStart` (ISO) keeps today's booked
 * pieces in today's set.
 */
export function pickArrivals<T extends SetPiece>(rows: T[], count = 10, todayStart: string | null = null): T[] {
  return rows
    .filter((row) => row.wasPrice == null && !row.storySharedAt && !inEarlierSet(row, todayStart))
    .slice(0, count)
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

/**
 * The set after pieces swapped by hand: each piece taken out (key) gives its
 * place to the one put in (value). A swap whose new piece is no longer in the
 * pool (sold) or already in the set is skipped, so the original stays.
 */
export function swapInSet(base: string[], swaps: Record<string, string>, pool: string[]): string[] {
  const available = new Set(pool)
  const out: string[] = []
  for (const id of base) {
    let next = id
    const seen = new Set<string>([id])
    // Follow a chain of swaps (A for B, then B for C), stopping at a loop.
    while (swaps[next] && !seen.has(swaps[next]) && available.has(swaps[next])) {
      next = swaps[next]
      seen.add(next)
    }
    out.push(out.includes(next) || (base.includes(next) && next !== id) ? id : next)
  }
  return out
}

export type SaleOptions = {
  /** ISO start of today: today's own set keeps its pieces. */
  todayStart?: string | null
  /** This week's dot specials, e.g. { quarter: "Yellow", half: "Orange" }. */
  dots?: { quarter: string | null; half: string | null } | null
  /** ISO start of this dot week (Monday): a piece can go out once per week. */
  weekStart?: string | null
}

/**
 * Up to `perBucket` marked-down pieces for the 25% off and 50% off frames.
 *
 * When the pieces carry their dot colour, the buckets are this week's dot
 * specials: the 25% colour and the 50% colour. Otherwise they go by the price:
 * 15–37% off counts as 25%, 38–65% as 50%.
 *
 * Each day shows the next pieces: ones not yet in a set (this week, or since
 * their markdown) come first, then the ones out longest ago, so the set
 * stays full but keeps changing.
 */
export function pickSale<T extends SetPiece & { dotColour?: string | null }>(
  rows: T[],
  perBucket = 5,
  options: SaleOptions = {}
): { quarter: T[]; half: T[] } {
  const { todayStart = null, dots = null, weekStart = null } = options
  const marked = rows.filter((row) => row.wasPrice != null && row.price != null)
  const byDot = Boolean(dots && (dots.quarter || dots.half) && marked.some((row) => row.dotColour))
  const same = (a: string | null | undefined, b: string | null | undefined) =>
    Boolean(a && b && a.toLowerCase() === b.toLowerCase())
  const off = (row: T) => percentOffOf(row.wasPrice!, row.price!)

  const quarterPool = byDot
    ? marked.filter((row) => same(row.dotColour, dots!.quarter))
    : marked.filter((row) => off(row) >= 15 && off(row) <= 37)
  const halfPool = byDot
    ? marked.filter((row) => same(row.dotColour, dots!.half))
    : marked.filter((row) => off(row) >= 38 && off(row) <= 65)

  // Already out at this price: this dot week, or since the markdown.
  const usedAtThisPrice = (row: T) =>
    inEarlierSet(row, todayStart) && row.storySetAt! >= (byDot ? (weekStart ?? "") : (row.discountedAt ?? ""))

  const choose = (pool: T[]) => {
    const fresh = pool
      .filter((row) => !usedAtThisPrice(row))
      .sort((a, b) => (b.discountedAt ?? "").localeCompare(a.discountedAt ?? ""))
    const again = pool
      .filter((row) => usedAtThisPrice(row))
      .sort((a, b) => (a.storySetAt ?? "").localeCompare(b.storySetAt ?? ""))
    return [...fresh, ...again].slice(0, perBucket)
  }
  return { quarter: choose(quarterPool), half: choose(halfPool) }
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
