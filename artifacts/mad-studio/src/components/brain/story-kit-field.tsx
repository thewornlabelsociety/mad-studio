"use client"

import { Plus, RotateCcw, Trash2 } from "lucide-react"

import {
  BACKGROUND_SET_LABELS,
  SEASON_BACKGROUND_SETS,
  seasonStartingBackground,
} from "@/lib/brands/background-library"
import {
  activeSeason,
  contrastRatio,
  NZ_SEASON_LABELS,
  NZ_SEASON_MONTHS,
  nzSeason,
  readableTextOn,
  WLS_SEASONAL_KITS,
  type NzSeason,
  type SeasonMode,
  STORY_ITEM_TRAITS,
  STORY_KIT_DARK_TEXT,
  STORY_KIT_LIGHT_TEXT,
  type StoryBackground,
} from "@/lib/brands/story-kit"
import { cn } from "@/lib/utils"

const MAX_BACKGROUNDS = 5

type Props = {
  kit: StoryBackground[]
  /** The kit this brand starts from, for Reset. */
  defaults: StoryBackground[]
  onChange: (kit: StoryBackground[]) => void
  /**
   * Worn Label: the backgrounds follow the NZ season until someone edits them.
   * `following` is true while no kit of the brand's own is saved.
   */
  seasonal?: { following: boolean; mode: SeasonMode; onMode: (mode: SeasonMode) => void }
}

const SEASON_ORDER: NzSeason[] = ["summer", "autumn", "winter", "spring"]

/**
 * The seasonal vibe: Auto follows the NZ calendar, or hold one season's look.
 * Each season brings its colours and its background sets (summer: Naturals,
 * Retro surf, Golden hour, Festival; new cards start on sand).
 */
function SeasonStrip({
  following,
  mode,
  onMode,
  onFollow,
}: {
  following: boolean
  mode: SeasonMode
  onMode: (mode: SeasonMode) => void
  onFollow: () => void
}) {
  const calendar = nzSeason()
  const showing = activeSeason(mode)
  const sets = SEASON_BACKGROUND_SETS[showing].map((set) => BACKGROUND_SET_LABELS[set])
  return (
    <div className="grid gap-2 border-2 border-mad-black/20 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs font-semibold">Seasonal vibe</p>
        <button
          type="button"
          aria-pressed={mode === "auto"}
          onClick={() => onMode("auto")}
          className={cn(
            "border-2 border-mad-black px-2 py-1 text-xs font-semibold",
            mode === "auto" ? "bg-mad-black text-mad-white" : "hover:bg-mad-black hover:text-mad-white"
          )}
        >
          Auto: follow the seasons
        </button>
      </div>
      <ul className="grid grid-cols-2 gap-2 sm:grid-cols-4" role="group" aria-label="Season">
        {SEASON_ORDER.map((season) => (
          <li key={season}>
            <button
              type="button"
              aria-pressed={mode === season}
              onClick={() => onMode(season)}
              className={cn(
                "grid w-full gap-1 border-2 p-1.5 text-left",
                mode === season ? "border-mad-black" : season === showing ? "border-mad-black/40" : "border-transparent hover:border-mad-black/30"
              )}
            >
              <span className="flex h-6 overflow-hidden rounded-sm" aria-hidden>
                {WLS_SEASONAL_KITS[season].map((bg) => (
                  <span key={bg.id} className="flex-1" style={{ background: bg.color }} title={bg.name} />
                ))}
              </span>
              <span className={cn("text-[11px] uppercase tracking-widest", season === showing ? "font-bold" : "text-neutral-500")}>
                {NZ_SEASON_LABELS[season]}
                {season === showing ? " · on" : ""}
              </span>
            </button>
          </li>
        ))}
      </ul>
      <p className="text-xs text-neutral-700">
        {mode === "auto" ? (
          <>
            Following the calendar. Now: <strong>{NZ_SEASON_LABELS[calendar]}</strong> ({NZ_SEASON_MONTHS[calendar]}).
          </>
        ) : (
          <>
            Holding <strong>{NZ_SEASON_LABELS[showing]}</strong> until you change it.
          </>
        )}{" "}
        {sets.length > 0 ? <>Backgrounds: {sets.join(", ")}.</> : <>Plain colour backgrounds.</>}
        {seasonStartingBackground(showing) ? <> New cards start on {seasonStartingBackground(showing)?.name}.</> : null}
      </p>
      {!following ? (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-mad-black/10 pt-2">
          <p className="text-xs text-neutral-700">You've set your own colours below, so they stay the same all year.</p>
          <button
            type="button"
            onClick={onFollow}
            className="border-2 border-mad-black px-2 py-1 text-xs font-semibold hover:bg-mad-black hover:text-mad-white"
          >
            Use the season's colours again
          </button>
        </div>
      ) : null}
    </div>
  )
}

/** Five named Story backgrounds, each with its text colour and the items it suits. */
export function StoryKitField({ kit, defaults, onChange, seasonal }: Props) {
  function update(index: number, patch: Partial<StoryBackground>) {
    onChange(kit.map((row, i) => (i === index ? { ...row, ...patch } : row)))
  }

  function toggleSuit(index: number, trait: string) {
    const suits = kit[index].suits ?? []
    update(index, {
      suits: suits.includes(trait)
        ? suits.filter((id) => id !== trait)
        : [...suits, trait],
    })
  }

  function add() {
    const color = "#5C5C54"
    onChange([
      ...kit,
      {
        id: `bg_${Date.now().toString(36)}`,
        name: `Background ${kit.length + 1}`,
        color,
        text_color: readableTextOn(color),
        accent_color: readableTextOn(color),
        suits: [],
      },
    ])
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <p className="font-typewriter text-[0.72rem] font-bold tracking-widest uppercase">
            Story backgrounds
          </p>
          <p className="mt-1 max-w-xl text-xs text-neutral-600">
            New arrival Stories use one of these per item, matched to what the
            item suits. Layout and font never change.
          </p>
        </div>
        <button
          type="button"
          onClick={() => onChange(seasonal ? [] : defaults)}
          title={seasonal ? "Reset: follow the seasons" : "Reset to the starting kit"}
          aria-label="Reset Story backgrounds to the starting kit"
          className="flex size-8 items-center justify-center border-2 border-mad-black hover:bg-mad-black hover:text-mad-white"
        >
          <RotateCcw className="size-3.5" aria-hidden />
        </button>
      </div>

      {seasonal ? (
        <SeasonStrip
          following={seasonal.following}
          mode={seasonal.mode}
          onMode={seasonal.onMode}
          onFollow={() => onChange([])}
        />
      ) : null}

      <ul className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {kit.map((row, index) => {
          const weak = contrastRatio(row.color, row.text_color) < 3
          return (
            <li key={row.id} className="grid gap-2 border-2 border-mad-black/20 p-3">
              <div
                className="flex aspect-[9/5] items-end justify-between rounded-sm px-3 py-2"
                style={{ background: row.color, color: row.text_color }}
              >
                <span className="font-semibold uppercase tracking-[0.18em]" style={{ fontFamily: "'Josefin Sans', system-ui, sans-serif" }}>
                  {row.name || "Untitled"}
                </span>
                <span className="text-[10px] uppercase tracking-[0.24em]" style={{ color: row.accent_color }}>
                  New in
                </span>
              </div>

              <div className="flex items-center gap-2">
                <input
                  id={`kit-color-${row.id}`}
                  type="color"
                  value={row.color}
                  onChange={(event) => update(index, { color: event.target.value.toUpperCase() })}
                  className="size-9 shrink-0 cursor-pointer border-2 border-mad-black"
                  aria-label={`${row.name} colour`}
                />
                <input
                  id={`kit-name-${row.id}`}
                  type="text"
                  value={row.name}
                  maxLength={40}
                  onChange={(event) => update(index, { name: event.target.value })}
                  className="h-9 min-w-0 flex-1 border-2 border-mad-black px-2 text-sm"
                  aria-label="Background name"
                />
                <button
                  type="button"
                  onClick={() => onChange(kit.filter((_, i) => i !== index))}
                  disabled={kit.length <= 1}
                  title="Remove this background"
                  aria-label={`Remove ${row.name}`}
                  className="flex size-9 shrink-0 items-center justify-center border-2 border-mad-black/30 text-neutral-600 hover:border-mad-black hover:text-mad-black disabled:opacity-30"
                >
                  <Trash2 className="size-3.5" aria-hidden />
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="text-neutral-600">Text</span>
                {[STORY_KIT_LIGHT_TEXT, STORY_KIT_DARK_TEXT].map((hex) => (
                  <button
                    key={hex}
                    type="button"
                    onClick={() => update(index, { text_color: hex })}
                    title={hex === STORY_KIT_LIGHT_TEXT ? "Cream text" : "Charcoal text"}
                    aria-label={hex === STORY_KIT_LIGHT_TEXT ? "Cream text" : "Charcoal text"}
                    aria-pressed={row.text_color === hex}
                    className={cn(
                      "size-6 rounded-full border border-black/20",
                      row.text_color === hex && "ring-2 ring-mad-black ring-offset-1"
                    )}
                    style={{ background: hex }}
                  />
                ))}
                <span className="ml-2 text-neutral-600">Accent</span>
                <input
                  id={`kit-accent-${row.id}`}
                  type="color"
                  value={row.accent_color}
                  onChange={(event) => update(index, { accent_color: event.target.value.toUpperCase() })}
                  className="size-6 cursor-pointer border border-black/20"
                  aria-label={`${row.name} accent colour`}
                />
                {weak ? (
                  <span className="basis-full text-[11px] text-mad-vermillion">
                    Hard to read. Try the other text colour.
                  </span>
                ) : null}
              </div>

              <div className="flex flex-wrap gap-1">
                {STORY_ITEM_TRAITS.map((trait) => {
                  const on = (row.suits ?? []).includes(trait.id)
                  return (
                    <button
                      key={trait.id}
                      type="button"
                      onClick={() => toggleSuit(index, trait.id)}
                      aria-pressed={on}
                      className={cn(
                        "border px-2 py-0.5 text-[11px]",
                        on
                          ? "border-mad-black bg-mad-black text-mad-white"
                          : "border-mad-black/25 text-neutral-600 hover:border-mad-black"
                      )}
                    >
                      {trait.label}
                    </button>
                  )
                })}
              </div>
            </li>
          )
        })}
        {kit.length < MAX_BACKGROUNDS ? (
          <li>
            <button
              type="button"
              onClick={add}
              className="flex h-full min-h-32 w-full items-center justify-center gap-2 border-2 border-dashed border-mad-black/40 text-sm text-neutral-600 hover:border-mad-black hover:text-mad-black"
            >
              <Plus className="size-4" aria-hidden /> Add a background
            </button>
          </li>
        ) : null}
      </ul>
    </div>
  )
}
