/** Creative director API calls and shapes for the app. */
import type { DirectorSlide } from "./studio-handoff"

export type ThemeGoal = "sell" | "talk" | "inspire"
export type Autopilot = "auto" | "approve" | "finish"

export type DirectorTheme = {
  id: string
  key: string
  name: string
  goal: ThemeGoal
  about: string
  format: "carousel" | "story" | "reel" | "single"
  template_slug: string | null
  every_days: number
  preferred_weekdays: number[]
  preferred_hour: number | null
  autopilot: Autopilot
  enabled: boolean
  last_posted_at: string | null
  sort_order: number
}

export type DirectorDraft = {
  id: string
  theme_id: string | null
  run_date: string
  status: "ready" | "approved" | "skipped" | "replaced"
  format: string
  title: string
  hook: string
  reason: string
  slides: DirectorSlide[]
  caption: string
  hashtags: string[]
  post_at: string | null
  item_ids: string[]
  alternatives: Array<{ title: string; hook: string }>
  theme: { key: string; name: string; goal: ThemeGoal; autopilot: Autopilot; template_slug: string | null } | null
}

export type DraftsResponse = {
  date: string
  drafts: DirectorDraft[]
  pieces: Record<string, { title: string; image: string | null; place?: string | null; instagram?: string | null; about?: string | null }>
}

export type ThemeStats = { used: number; reach: number; saves: number; clicks: number; avgReach: number | null }

export type ThemesResponse = {
  themes: DirectorTheme[]
  facts: string[]
  factsAreDefault: boolean
  dailyCount: number
  /** By theme id: drafts used in the last 90 days and how their pieces did. */
  stats?: Record<string, ThemeStats>
}

async function call<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, {
    ...init,
    headers: init?.body ? { "content-type": "application/json" } : undefined,
  })
  const body = (await response.json().catch(() => ({}))) as T & { error?: string }
  if (!response.ok) {
    throw new Error(
      response.status === 404 && !body.error
        ? "The creative director isn't on the server yet. Republish Mad Studio."
        : body.error ?? "Something went wrong."
    )
  }
  return body
}

export const directorApi = {
  drafts: (entityId: string) => call<DraftsResponse>(`/api/director/drafts?entityId=${encodeURIComponent(entityId)}`),
  run: (entityId: string) =>
    call<{ created: number; note?: string }>("/api/director/run", { method: "POST", body: JSON.stringify({ entityId }) }),
  setStatus: (draftId: string, status: "approved" | "skipped" | "ready") =>
    call<{ draft: DirectorDraft }>(`/api/director/drafts/${draftId}`, { method: "PATCH", body: JSON.stringify({ status }) }),
  revise: (draftId: string, input: { instruction?: string; fresh?: boolean }) =>
    call<{ draft: DirectorDraft }>(`/api/director/drafts/${draftId}/revise`, { method: "POST", body: JSON.stringify(input) }),
  themes: (entityId: string) => call<ThemesResponse>(`/api/director/themes?entityId=${encodeURIComponent(entityId)}`),
  saveThemes: (
    entityId: string,
    input: {
      themes?: Array<Pick<DirectorTheme, "id" | "every_days" | "preferred_weekdays" | "preferred_hour" | "autopilot" | "enabled">>
      facts?: string[]
      dailyCount?: number
    }
  ) => call<ThemesResponse>("/api/director/themes", { method: "PUT", body: JSON.stringify({ entityId, ...input }) }),
}

export const GOAL_LABEL: Record<ThemeGoal, string> = { sell: "Sell", talk: "Talk", inspire: "Inspire" }

export const AUTOPILOT_LABEL: Record<Autopilot, { label: string; help: string }> = {
  approve: { label: "Draft for me", help: "Drafted each morning. You check it and post." },
  finish: { label: "I finish it", help: "Drafted, then you add the poll, sticker or music on your phone." },
  auto: { label: "Post it", help: "Coming soon: posts on its own. For now it's drafted for you to check." },
}

export function formatNzTime(iso: string | null): string {
  if (!iso) return ""
  return new Intl.DateTimeFormat("en-NZ", { hour: "numeric", minute: "2-digit", timeZone: "Pacific/Auckland" }).format(new Date(iso))
}
