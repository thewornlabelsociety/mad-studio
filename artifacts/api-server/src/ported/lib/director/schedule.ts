/**
 * Which themes are due, how many drafts to make and in what order, and the
 * NZ calendar the planner works around. Pure functions: no database, no AI.
 */
import type { ThemeGoal } from "./defaults.ts"

const DAY_MS = 24 * 60 * 60 * 1000
const NZ_TZ = "Pacific/Auckland"

export type ScheduledTheme = {
  id: string
  key: string
  name: string
  goal: ThemeGoal
  every_days: number
  preferred_weekdays: number[]
  preferred_hour: number | null
  enabled: boolean
  last_posted_at: string | null
}

export type DueTheme<T extends ScheduledTheme = ScheduledTheme> = {
  theme: T
  /** Whole days since it last went out; null = never. */
  daysSince: number | null
  /** How overdue, as a share of its schedule (1 = exactly due). */
  urgency: number
  /** Plain words for the draft card: "Overdue: every 14 days, last posted 21 days ago". */
  why: string
}

function nzParts(now: Date): { y: number; m: number; d: number; weekday: number; hour: number; minute: number } {
  const parts = new Intl.DateTimeFormat("en-NZ", {
    timeZone: NZ_TZ, year: "numeric", month: "2-digit", day: "2-digit",
    weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(now)
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? ""
  const weekdays = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"]
  return {
    y: Number(get("year")), m: Number(get("month")), d: Number(get("day")),
    weekday: weekdays.indexOf(get("weekday")),
    hour: Number(get("hour")), minute: Number(get("minute")),
  }
}

/** Today's date in NZ as YYYY-MM-DD. */
export function nzDateKey(now: Date = new Date()): string {
  const p = nzParts(now)
  return `${p.y}-${String(p.m).padStart(2, "0")}-${String(p.d).padStart(2, "0")}`
}

export function nzWeekday(now: Date = new Date()): number {
  return nzParts(now).weekday
}

/** The UTC instant of a wall-clock time in NZ (handles daylight saving). */
export function nzLocalToUtc(dateKey: string, hour: number, minute = 0): Date {
  const [y, m, d] = dateKey.split("-").map(Number)
  const guess = new Date(Date.UTC(y, m - 1, d, hour, minute))
  const p = nzParts(guess)
  const asIfUtc = Date.UTC(p.y, p.m - 1, p.d, p.hour, p.minute)
  return new Date(guess.getTime() - (asIfUtc - guess.getTime()))
}

const WEEKDAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"]

/** Themes due today, most overdue first. */
export function dueThemes<T extends ScheduledTheme>(themes: T[], now: Date = new Date()): DueTheme<T>[] {
  const today = nzWeekday(now)
  const out: DueTheme<T>[] = []
  for (const theme of themes) {
    if (!theme.enabled || theme.every_days <= 0) continue
    const last = theme.last_posted_at ? Date.parse(theme.last_posted_at) : NaN
    const daysSince = Number.isFinite(last) ? Math.floor((now.getTime() - last) / DAY_MS) : null
    const urgency = daysSince == null ? 1.5 : daysSince / theme.every_days
    if (urgency < 1) continue
    const prefersToday = theme.preferred_weekdays.length === 0 || theme.preferred_weekdays.includes(today)
    // A theme with set days waits for one, unless it has slipped well past its schedule.
    if (!prefersToday && urgency < 1.5) continue
    const schedule = theme.every_days === 1 ? "daily" : `every ${theme.every_days} days`
    let why: string
    if (daysSince == null) why = `First time: set to post ${schedule}`
    else if (urgency >= 1.5) why = `Overdue: ${schedule}, last posted ${daysSince} days ago`
    else if (theme.preferred_weekdays.length > 0) why = `Due: ${schedule}, on ${WEEKDAY_NAMES[today]}s`
    else why = `Due: ${schedule}, last posted ${daysSince} days ago`
    out.push({ theme, daysSince, urgency, why })
  }
  return out.sort((a, b) => b.urgency - a.urgency)
}

/**
 * Pick today's drafts: the most overdue themes, at most one "sell" in every
 * three, and never two "sell" posts next to each other.
 */
export function pickSlots<T extends ScheduledTheme>(due: DueTheme<T>[], count: number): DueTheme<T>[] {
  const sellCap = Math.max(1, Math.ceil(count / 3))
  const picked: DueTheme<T>[] = []
  let sells = 0
  for (const d of due) {
    if (picked.length >= count) break
    if (d.theme.goal === "sell") {
      if (sells >= sellCap) continue
      sells += 1
    }
    picked.push(d)
  }
  // Spread sells out: alternate with the other posts where possible.
  const sell = picked.filter((d) => d.theme.goal === "sell")
  const other = picked.filter((d) => d.theme.goal !== "sell")
  const ordered: DueTheme<T>[] = []
  while (sell.length || other.length) {
    if (sell.length) ordered.push(sell.shift()!)
    if (other.length) ordered.push(other.shift()!)
  }
  return ordered
}

/** Easter Sunday (Gregorian), as [month, day]. */
function easter(year: number): [number, number] {
  const a = year % 19, b = Math.floor(year / 100), c = year % 100
  const d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25)
  const g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30
  const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7
  const m = Math.floor((a + 11 * h + 22 * l) / 451)
  const month = Math.floor((h + l - 7 * m + 114) / 31)
  const day = ((h + l - 7 * m + 114) % 31) + 1
  return [month, day]
}

/** The nth given weekday of a month (n = 1..5), or the last when n = -1. */
function nthWeekday(year: number, month: number, weekday: number, n: number): number {
  if (n > 0) {
    const first = new Date(Date.UTC(year, month - 1, 1)).getUTCDay()
    return 1 + ((weekday - first + 7) % 7) + (n - 1) * 7
  }
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate()
  const lastWeekday = new Date(Date.UTC(year, month - 1, lastDay)).getUTCDay()
  return lastDay - ((lastWeekday - weekday + 7) % 7)
}

export type KeyDate = { date: string; name: string; daysAway: number }

function datesForYear(year: number): Array<{ m: number; d: number; name: string }> {
  const [em, ed] = easter(year)
  const goodFriday = new Date(Date.UTC(year, em - 1, ed - 2))
  const blackFriday = nthWeekday(year, 11, 4, 4) + 1
  return [
    { m: 1, d: 1, name: "New Year's Day" },
    { m: 2, d: 6, name: "Waitangi Day" },
    { m: 2, d: 14, name: "Valentine's Day" },
    { m: goodFriday.getUTCMonth() + 1, d: goodFriday.getUTCDate(), name: "Good Friday (Easter weekend)" },
    { m: 4, d: 25, name: "Anzac Day" },
    { m: 5, d: nthWeekday(year, 5, 0, 2), name: "Mother's Day" },
    { m: 6, d: nthWeekday(year, 6, 1, 1), name: "King's Birthday weekend" },
    { m: 9, d: nthWeekday(year, 9, 0, 1), name: "Father's Day" },
    { m: 10, d: nthWeekday(year, 10, 1, 4), name: "Labour weekend" },
    { m: 10, d: 31, name: "Halloween" },
    { m: 11, d: blackFriday, name: "Black Friday" },
    { m: 12, d: 25, name: "Christmas Day" },
    { m: 12, d: 26, name: "Boxing Day" },
    { m: 12, d: 31, name: "New Year's Eve" },
  ]
}

/** NZ dates worth planning around in the next `days` days. */
export function upcomingKeyDates(now: Date = new Date(), days = 28): KeyDate[] {
  const today = nzDateKey(now)
  const [y] = today.split("-").map(Number)
  const start = Date.parse(`${today}T00:00:00Z`)
  const out: KeyDate[] = []
  for (const year of [y, y + 1]) {
    for (const k of datesForYear(year)) {
      const key = `${year}-${String(k.m).padStart(2, "0")}-${String(k.d).padStart(2, "0")}`
      const away = Math.round((Date.parse(`${key}T00:00:00Z`) - start) / DAY_MS)
      if (away >= 0 && away <= days) out.push({ date: key, name: k.name, daysAway: away })
    }
  }
  return out.sort((a, b) => a.daysAway - b.daysAway)
}

/** The NZ season for a date. */
export function nzSeason(now: Date = new Date()): "summer" | "autumn" | "winter" | "spring" {
  const m = Number(nzDateKey(now).slice(5, 7))
  if (m === 12 || m <= 2) return "summer"
  if (m <= 5) return "autumn"
  if (m <= 8) return "winter"
  return "spring"
}
