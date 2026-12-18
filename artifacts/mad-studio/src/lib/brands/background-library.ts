/**
 * Ready-made photo backgrounds for type-only cards (Announcement and friends).
 * Files live in public/backgrounds/<collection>/ with 180px-wide thumbs.
 * `text` is the word colour that reads best on the image and `shade` the
 * starting wash (0-80) that keeps the words readable.
 */
import type { NzSeason } from "./story-kit"

export type BackgroundSet = "naturals" | "retro_surf" | "golden_hour" | "festival"

export type LibraryBackground = {
  id: string
  name: string
  set: BackgroundSet
  src: string
  thumb: string
  text: "light" | "dark"
  shade: number
}

export const BACKGROUND_SET_LABELS: Record<BackgroundSet, string> = {
  naturals: "Naturals",
  retro_surf: "Retro surf",
  golden_hour: "Golden hour",
  festival: "Festival",
}

const BASE = `${(import.meta.env?.BASE_URL ?? "/").replace(/\/?$/, "/")}backgrounds/summer/`

function bg(id: string, name: string, set: BackgroundSet, text: "light" | "dark", shade: number): LibraryBackground {
  return { id, name, set, src: `${BASE}${id}.jpg`, thumb: `${BASE}thumbs/${id}.jpg`, text, shade }
}

export const BACKGROUND_LIBRARY: LibraryBackground[] = [
  bg("natural-sand-ripples", "Sand ripples", "naturals", "dark", 15),
  bg("natural-mint-palm", "Mint wall, palm shadow", "naturals", "dark", 5),
  bg("natural-desert-zebra", "Desert zebra", "naturals", "dark", 30),
  bg("natural-cabana-stripes", "Cabana stripes", "naturals", "dark", 45),
  bg("natural-resort-towel", "Resort towel", "naturals", "dark", 0),
  bg("natural-rattan", "Rattan", "naturals", "dark", 40),
  bg("surf-towel-stripes", "Towel stripes", "retro_surf", "dark", 45),
  bg("surf-wave-lines", "Wave lines", "retro_surf", "dark", 25),
  bg("surf-sunset-arcs", "Sunset arcs", "retro_surf", "dark", 0),
  bg("surf-sky-and-sand", "Sky and sand", "retro_surf", "dark", 0),
  bg("surf-board-stripe", "Board stripe", "retro_surf", "dark", 10),
  bg("surf-poster-paper", "Poster paper", "retro_surf", "dark", 0),
  bg("surf-checkerboard", "Checkerboard", "retro_surf", "dark", 45),
  bg("surf-wood-grain", "Board wood", "retro_surf", "light", 25),
  bg("golden-sunset-walk", "Sunset walk", "golden_hour", "dark", 25),
  bg("golden-beach-picnic", "Beach picnic", "golden_hour", "dark", 15),
  bg("golden-dunes-bubbles", "Dunes and bubbles", "golden_hour", "dark", 15),
  bg("golden-bubbles-deck", "Bubbles on the deck", "golden_hour", "light", 35),
  bg("golden-dusk-candle", "Dusk candlelight", "golden_hour", "light", 25),
  bg("festival-field", "Festival field", "festival", "dark", 20),
  bg("festival-sequins", "Sequins", "festival", "light", 35),
  bg("festival-shibori", "Shibori", "festival", "dark", 35),
]

/**
 * The background sets each season brings, in the order they're offered.
 * Winter goes back to the plain deep-green kit, so it has none.
 */
export const SEASON_BACKGROUND_SETS: Record<NzSeason, BackgroundSet[]> = {
  summer: ["naturals", "retro_surf", "golden_hour", "festival"],
  autumn: ["naturals"],
  winter: [],
  spring: ["naturals"],
}

/** The library backgrounds a season offers, its first set first. */
export function seasonLibrary(season: NzSeason): LibraryBackground[] {
  return SEASON_BACKGROUND_SETS[season].flatMap((set) => BACKGROUND_LIBRARY.filter((row) => row.set === set))
}

/** The background a new card starts on in this season (summer: sand ripples), or null for plain colour. */
export function seasonStartingBackground(season: NzSeason): LibraryBackground | null {
  if (season !== "summer") return null
  return BACKGROUND_LIBRARY.find((row) => row.id === "natural-sand-ripples") ?? null
}

/** The library background a card's photo points at, if any. */
export function libraryBackgroundFor(photo: string | null | undefined): LibraryBackground | null {
  if (!photo) return null
  return BACKGROUND_LIBRARY.find((row) => row.src === photo) ?? null
}
