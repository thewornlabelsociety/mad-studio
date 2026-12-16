/** One of today's posts for the daily screen: booked, sent, or one that didn't go. */
export type TodayPostRow = {
  id: string
  platform: string
  scheduledTime: string
  publishedAt: string | null
  status: string
  title: string
  caption: string
  error: string | null
}

const PLATFORM_LABEL: Record<string, string> = {
  instagram: "Instagram",
  instagram_feed: "Instagram",
  instagram_story: "Instagram Story",
  facebook: "Facebook",
  facebook_story: "Facebook Story",
  tiktok: "TikTok",
}

export function platformName(platform: string): string {
  return PLATFORM_LABEL[platform] ?? platform.charAt(0).toUpperCase() + platform.slice(1)
}

export function nzTime(iso: string): string {
  return new Intl.DateTimeFormat("en-NZ", {
    hour: "numeric",
    minute: "2-digit",
    timeZone: "Pacific/Auckland",
  }).format(new Date(iso))
}

export function nzDayLabel(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-NZ", {
    weekday: "long",
    day: "numeric",
    month: "long",
    timeZone: "Pacific/Auckland",
  }).format(now)
}

/**
 * A TikTok post the server marked sent while TikTok posts go to the inbox is
 * a draft waiting in the TikTok app, not a live post.
 */
export function isTikTokInboxDraft(row: TodayPostRow, tiktokInbox: boolean): boolean {
  return tiktokInbox && row.platform === "tiktok" && row.status === "published"
}

export type GoneOutState = "posted" | "inbox" | "failed" | "booked" | "sending"

export function goneOutState(row: TodayPostRow, tiktokInbox: boolean): GoneOutState {
  if (row.status === "failed") return "failed"
  if (isTikTokInboxDraft(row, tiktokInbox)) return "inbox"
  if (row.status === "published") return "posted"
  if (row.status === "processing") return "sending"
  return "booked"
}

export const GONE_OUT_LABEL: Record<GoneOutState, string> = {
  posted: "Posted",
  inbox: "In your TikTok inbox",
  failed: "Didn't send",
  booked: "Booked",
  sending: "Sending now",
}

/** Today's rows in time order, with the "what" taken from the best title we have. */
export function sortTodayRows(rows: TodayPostRow[]): TodayPostRow[] {
  return [...rows].sort((a, b) => a.scheduledTime.localeCompare(b.scheduledTime))
}
