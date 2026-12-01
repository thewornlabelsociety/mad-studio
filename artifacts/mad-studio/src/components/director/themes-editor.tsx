"use client"

import { useEffect, useMemo, useState } from "react"
import { Loader2, Plus, Save, Trash2 } from "lucide-react"
import { toast } from "sonner"

import {
  AUTOPILOT_LABEL,
  directorApi,
  GOAL_LABEL,
  type Autopilot,
  type DirectorTheme,
  type ThemeGoal,
  type ThemeStats,
  type ThemesResponse,
} from "@/lib/director/client"
import { cn } from "@/lib/utils"

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"]
const OFTEN = [
  { value: 1, label: "Every day" },
  { value: 2, label: "Every 2 days" },
  { value: 3, label: "Every 3 days" },
  { value: 7, label: "Weekly" },
  { value: 14, label: "Every 2 weeks" },
  { value: 21, label: "Every 3 weeks" },
  { value: 30, label: "Monthly" },
]
const GOALS: ThemeGoal[] = ["sell", "talk", "inspire"]

function hourLabel(h: number): string {
  const suffix = h < 12 ? "am" : "pm"
  const hr = h % 12 === 0 ? 12 : h % 12
  return `${hr}${suffix}`
}

function lastPosted(iso: string | null): string {
  if (!iso) return "Not posted yet"
  const days = Math.floor((Date.now() - Date.parse(iso)) / 86_400_000)
  return days <= 0 ? "Posted today" : days === 1 ? "Posted yesterday" : `Posted ${days} days ago`
}

/** What the creative director drafts, how often, and the facts it must get right. */
export function ThemesEditor({ entityId, entityName }: { entityId: string; entityName: string }) {
  const [data, setData] = useState<ThemesResponse | null>(null)
  const [themes, setThemes] = useState<DirectorTheme[]>([])
  const [facts, setFacts] = useState<string[]>([])
  const [dailyCount, setDailyCount] = useState(3)
  const [stats, setStats] = useState<Record<string, ThemeStats>>({})
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    directorApi
      .themes(entityId)
      .then((r) => {
        setData(r)
        setThemes(r.themes)
        setFacts(r.facts)
        setDailyCount(r.dailyCount)
        setStats(r.stats ?? {})
      })
      .catch((e) => setError(e instanceof Error ? e.message : "Couldn't load themes."))
  }, [entityId])

  const dirty = useMemo(() => {
    if (!data) return false
    return (
      JSON.stringify(themes) !== JSON.stringify(data.themes) ||
      JSON.stringify(facts) !== JSON.stringify(data.facts) ||
      dailyCount !== data.dailyCount
    )
  }, [data, themes, facts, dailyCount])

  const update = (id: string, patch: Partial<DirectorTheme>) =>
    setThemes((list) => list.map((t) => (t.id === id ? { ...t, ...patch } : t)))

  const save = async () => {
    if (!data) return
    setSaving(true)
    try {
      const changed = themes.filter((t) => JSON.stringify(t) !== JSON.stringify(data.themes.find((d) => d.id === t.id)))
      const factsChanged = JSON.stringify(facts) !== JSON.stringify(data.facts)
      const r = await directorApi.saveThemes(entityId, {
        themes: changed.map(({ id, every_days, preferred_weekdays, preferred_hour, autopilot, enabled }) => ({
          id, every_days, preferred_weekdays, preferred_hour, autopilot, enabled,
        })),
        facts: factsChanged ? facts.map((f) => f.trim()).filter(Boolean) : undefined,
        dailyCount: dailyCount !== data.dailyCount ? dailyCount : undefined,
      })
      setData(r)
      setThemes(r.themes)
      setFacts(r.facts)
      setDailyCount(r.dailyCount)
      toast.success("Saved. Tomorrow's drafts will use this.")
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't save.")
    } finally {
      setSaving(false)
    }
  }

  if (error) return <p className="p-6 text-sm text-mad-vermillion">{error}</p>
  if (!data) {
    return (
      <p className="flex items-center gap-2 p-6 text-sm text-neutral-500">
        <Loader2 className="size-4 animate-spin" /> Loading themes
      </p>
    )
  }

  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto max-w-5xl space-y-6 px-4 py-6">
        <header className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="font-typewriter text-[0.72rem] font-bold tracking-widest text-mad-vermillion uppercase">Creative director</p>
            <h1 className="font-typewriter text-xl font-bold uppercase">Themes // {entityName}</h1>
            <p className="mt-1 max-w-2xl text-sm text-neutral-600">
              Each morning the director picks the themes that are due, reads your stock and what you've posted lately, and drafts the day's posts on Today.
              No more than one in three drafts is a sell post.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <label className="flex items-center gap-2 text-sm">
              Drafts a day
              <select value={dailyCount} onChange={(e) => setDailyCount(Number(e.target.value))} className="border-2 border-mad-black bg-mad-white px-2 py-1 text-sm">
                {[1, 2, 3, 4, 5, 6].map((n) => (
                  <option key={n} value={n}>{n}</option>
                ))}
              </select>
            </label>
            <button
              type="button"
              onClick={save}
              disabled={!dirty || saving}
              className="inline-flex items-center gap-1 border-2 border-mad-black bg-mad-lime px-3 py-1.5 font-typewriter text-xs font-bold tracking-wider uppercase disabled:opacity-50"
            >
              {saving ? <Loader2 className="size-3.5 animate-spin" /> : <Save className="size-3.5" />} Save
            </button>
          </div>
        </header>

        {GOALS.map((goal) => {
          const list = themes.filter((t) => t.goal === goal)
          if (list.length === 0) return null
          return (
            <section key={goal} className="space-y-2">
              <h2 className="font-typewriter text-sm font-bold tracking-wider uppercase">{GOAL_LABEL[goal]}</h2>
              <ul className="divide-y divide-neutral-200 border-2 border-mad-black bg-mad-white shadow-keycap-sm">
                {list.map((t) => (
                  <ThemeRow key={t.id} theme={t} stats={stats[t.id]} onChange={(patch) => update(t.id, patch)} />
                ))}
              </ul>
            </section>
          )
        })}

        <section className="space-y-2">
          <h2 className="font-typewriter text-sm font-bold tracking-wider uppercase">Facts to get right</h2>
          <p className="text-sm text-neutral-600">
            The director only states these facts and never contradicts them. Keep prices and offers here up to date.
            {data.factsAreDefault ? " These are the starting facts; edit them to make them yours." : ""}
          </p>
          <ul className="space-y-1.5">
            {facts.map((fact, n) => (
              <li key={n} className="flex gap-2">
                <textarea
                  value={fact}
                  onChange={(e) => setFacts((list) => list.map((f, i) => (i === n ? e.target.value : f)))}
                  rows={2}
                  maxLength={400}
                  className="min-w-0 flex-1 resize-y border border-neutral-300 px-2 py-1 text-sm"
                />
                <button
                  type="button"
                  onClick={() => setFacts((list) => list.filter((_, i) => i !== n))}
                  aria-label="Remove fact"
                  className="self-start border border-neutral-300 p-1.5 text-neutral-500 hover:border-mad-black hover:text-mad-black"
                >
                  <Trash2 className="size-3.5" />
                </button>
              </li>
            ))}
          </ul>
          <button
            type="button"
            onClick={() => setFacts((list) => [...list, ""])}
            disabled={facts.length >= 30}
            className="inline-flex items-center gap-1 border-2 border-mad-black px-2 py-1 text-xs font-semibold"
          >
            <Plus className="size-3.5" /> Add a fact
          </button>
        </section>
      </div>
    </div>
  )
}

function statsLine(s: ThemeStats | undefined): string | null {
  if (!s || s.used === 0) return null
  const used = `Used ${s.used} time${s.used === 1 ? "" : "s"} in 90 days`
  if (s.avgReach == null) return `${used}, no numbers yet`
  return `${used}: about ${s.avgReach.toLocaleString("en-NZ")} reach a post, ${s.saves} saves, ${s.clicks} clicks`
}

function ThemeRow({
  theme,
  stats,
  onChange,
}: {
  theme: DirectorTheme
  stats?: ThemeStats
  onChange: (patch: Partial<DirectorTheme>) => void
}) {
  const results = statsLine(stats)
  const off = !theme.enabled || theme.every_days === 0
  return (
    <li className={cn("grid gap-3 px-3 py-3 md:grid-cols-[1fr_auto]", off && "bg-neutral-50")}>
      <div className="min-w-0">
        <div className="flex items-center gap-2">
          <label className="inline-flex items-center gap-2">
            <input type="checkbox" checked={theme.enabled} onChange={(e) => onChange({ enabled: e.target.checked })} className="size-4 accent-black" />
            <span className={cn("text-sm font-semibold", off && "text-neutral-500")}>{theme.name}</span>
          </label>
          <span className="text-[0.7rem] text-neutral-500 capitalize">{theme.format}</span>
        </div>
        <p className="mt-0.5 text-xs text-neutral-600">{theme.about}</p>
        <p className="mt-0.5 text-[0.7rem] text-neutral-400">
          {lastPosted(theme.last_posted_at)}
          {results ? <span className="text-neutral-600"> · {results}</span> : null}
        </p>
      </div>

      <div className={cn("flex flex-wrap items-center gap-2 text-xs", off && "opacity-60")}>
        <select
          value={theme.every_days}
          onChange={(e) => onChange({ every_days: Number(e.target.value) })}
          aria-label="How often"
          className="border border-neutral-300 bg-mad-white px-1.5 py-1"
        >
          {OFTEN.some((o) => o.value === theme.every_days) ? null : <option value={theme.every_days}>Every {theme.every_days} days</option>}
          {OFTEN.map((o) => (
            <option key={o.value} value={o.value}>{o.label}</option>
          ))}
        </select>

        <div className="flex" role="group" aria-label="Best days">
          {DAYS.map((d, n) => {
            const on = theme.preferred_weekdays.includes(n)
            return (
              <button
                key={d}
                type="button"
                aria-pressed={on}
                onClick={() =>
                  onChange({
                    preferred_weekdays: on ? theme.preferred_weekdays.filter((x) => x !== n) : [...theme.preferred_weekdays, n].sort(),
                  })
                }
                className={cn("-ml-px border border-neutral-300 px-1.5 py-1 first:ml-0", on && "relative border-mad-black bg-mad-black text-mad-white")}
              >
                {d.slice(0, 2)}
              </button>
            )
          })}
        </div>

        <select
          value={theme.preferred_hour ?? ""}
          onChange={(e) => onChange({ preferred_hour: e.target.value === "" ? null : Number(e.target.value) })}
          aria-label="Time"
          className="border border-neutral-300 bg-mad-white px-1.5 py-1"
        >
          <option value="">Best time</option>
          {Array.from({ length: 17 }, (_, i) => i + 6).map((h) => (
            <option key={h} value={h}>{hourLabel(h)}</option>
          ))}
        </select>

        <select
          value={theme.autopilot}
          onChange={(e) => onChange({ autopilot: e.target.value as Autopilot })}
          aria-label="Autopilot"
          title={AUTOPILOT_LABEL[theme.autopilot].help}
          className="border border-neutral-300 bg-mad-white px-1.5 py-1"
        >
          {(Object.keys(AUTOPILOT_LABEL) as Autopilot[]).map((a) => (
            <option key={a} value={a}>{AUTOPILOT_LABEL[a].label}</option>
          ))}
        </select>
      </div>
    </li>
  )
}
