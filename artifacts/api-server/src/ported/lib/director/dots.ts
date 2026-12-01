/** Copy of artifacts/mad-studio/src/lib/templates/shop-dot-calendar.ts for the server; keep both in step with the shop.
 *
 * Which dot colours are on special this week, worked out the same way the
 * Worn Label shop does (worn-label-society packages/api/shared/dotColours.ts).
 * Keep the rotation, start date and swaps here in step with the shop's copy.
 *
 * Every intake week (Monday–Sunday, NZ date) gets the next colour. A colour's
 * batch is full price for 4 weeks, 25% off in week 5, 50% off in week 6.
 * Items entered before the rotation start kept day-of-month colours.
 */

export const DOT_ROTATION = ["Black", "Pink", "Orange", "Yellow", "Blue", "Green", "Red"] as const
export const DOT_ROTATION_START = "2026-10-12" // a Monday

/** One-off swaps of a rotation week's colour (Monday of the week -> colour). */
export const DOT_WEEK_SWAPS: Record<string, string> = {
  "2026-11-09": "Green",
  "2026-11-16": "Blue",
}

const FULL_PRICE_WEEKS = 4
const DAY_MS = 86_400_000

function toUtcMs(date: string): number {
  const [y, m, d] = date.slice(0, 10).split("-").map(Number)
  return Date.UTC(y, m - 1, d)
}

function fromUtcMs(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10)
}

export function mondayOf(date: string): string {
  const ms = toUtcMs(date)
  const weekday = new Date(ms).getUTCDay()
  return fromUtcMs(ms - ((weekday + 6) % 7) * DAY_MS)
}

function addDays(date: string, days: number): string {
  return fromUtcMs(toUtcMs(date) + days * DAY_MS)
}

function legacyColour(date: string): string {
  const day = Number(date.slice(8, 10))
  if (day <= 7) return "Yellow"
  if (day <= 15) return "Blue"
  if (day <= 23) return "Green"
  return "Red"
}

function colourFor(date: string): string {
  if (date < DOT_ROTATION_START) return legacyColour(date)
  const swapped = DOT_WEEK_SWAPS[mondayOf(date)]
  if (swapped) return swapped
  const weeks = Math.floor((toUtcMs(mondayOf(date)) - toUtcMs(DOT_ROTATION_START)) / (7 * DAY_MS))
  return DOT_ROTATION[weeks % DOT_ROTATION.length]
}

/** First day of the colour batch an item entered on `date` belongs to. */
function batchStart(date: string): string {
  if (date >= DOT_ROTATION_START) return mondayOf(date)
  const day = Number(date.slice(8, 10))
  const startDay = day <= 7 ? 1 : day <= 15 ? 8 : day <= 23 ? 16 : 24
  return `${date.slice(0, 8)}${String(startDay).padStart(2, "0")}`
}

function colourStartingInWeek(weekStart: string, weeksAfterEntry: number): string | null {
  const from = addDays(weekStart, -7 * weeksAfterEntry)
  for (let i = 0; i < 7; i++) {
    const day = addDays(from, i)
    if (batchStart(day) === day) return colourFor(day)
  }
  return null
}

export type ShopDotSpecial = {
  /** Upper case, as the dot special art takes it, e.g. "YELLOW". */
  colour: string
  percent: 25 | 50
}

/** This week's dot specials in the shop (NZ date YYYY-MM-DD), 25% first. */
export function shopDotSpecials(today: string): ShopDotSpecial[] {
  const week = mondayOf(today)
  const out: ShopDotSpecial[] = []
  const quarter = colourStartingInWeek(week, FULL_PRICE_WEEKS)
  const half = colourStartingInWeek(week, FULL_PRICE_WEEKS + 1)
  if (quarter) out.push({ colour: quarter.toUpperCase(), percent: 25 })
  if (half) out.push({ colour: half.toUpperCase(), percent: 50 })
  return out
}
