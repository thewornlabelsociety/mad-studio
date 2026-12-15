import { existsSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"

import sharp from "sharp"

import type { TodayHours } from "@/lib/templates/wls-opening-hours"

/**
 * The "Open today" hours Story, drawn on the server so it can go up every
 * morning without the app being open. It follows OpeningHoursStory in
 * artifacts/mad-studio/src/components/templates/opening-hours-slides.tsx
 * (today mode, no link sticker): same sizes in cqw, same letter spacing,
 * same kit colours and display font. Keep the two in step.
 */

export type HoursStoryBackground = { color: string; text_color: string; accent_color: string }

/** Worn Label's Charcoal kit background, which the daily set uses for hours. */
export const CHARCOAL: HoursStoryBackground = { color: "#252525", text_color: "#F1EADB", accent_color: "#CBA977" }

type DisplayFont = {
  family: string
  file: string
  /** hhea ascent and descent, per em: what a browser uses for line boxes. */
  ascent: number
  descent: number
  /** The brand kit's size adjustment (lib/brands/template-fonts.ts). */
  scale: number
}

/** The brand kit's display choices (TEMPLATE_FONT_CHOICES.display), with the font files in assets/fonts. */
const DISPLAY_FONTS: Record<string, DisplayFont> = {
  josefin: { family: "Josefin Sans", file: "JosefinSans", ascent: 0.75, descent: 0.25, scale: 1 },
  jost: { family: "Jost", file: "Jost", ascent: 1.07, descent: 0.375, scale: 0.96 },
  montserrat: { family: "Montserrat", file: "Montserrat", ascent: 0.968, descent: 0.251, scale: 0.86 },
  oswald: { family: "Oswald", file: "Oswald", ascent: 1.193, descent: 0.289, scale: 1.06 },
}
const WEIGHTS = [400, 600, 700] as const
type Weight = (typeof WEIGHTS)[number]

export function displayFontFor(id: string | null | undefined): DisplayFont {
  return DISPLAY_FONTS[id ?? ""] ?? DISPLAY_FONTS.josefin
}

function fontDir(): string {
  const here = path.dirname(fileURLToPath(import.meta.url))
  const candidates = [
    // dist/index.mjs
    path.resolve(here, "../assets/fonts"),
    // src/ported/lib/templates (tests, tsx)
    path.resolve(here, "../../../../assets/fonts"),
    path.resolve(process.cwd(), "assets/fonts"),
    path.resolve(process.cwd(), "artifacts/api-server/assets/fonts"),
  ]
  const found = candidates.find((dir) => existsSync(path.join(dir, "Jost-400.ttf")))
  if (!found) throw new Error(`The hours Story fonts are missing (looked in ${candidates.join(", ")}).`)
  return found
}

function fontFile(font: DisplayFont, weight: Weight): string {
  return path.join(fontDir(), `${font.file}-${weight}.ttf`)
}

let registered: Promise<void> | null = null

/**
 * Text in an SVG only finds fonts that were added before the first SVG with
 * text was drawn in this process, so every display font is added at once.
 */
function registerFonts(): Promise<void> {
  registered ??= (async () => {
    for (const font of Object.values(DISPLAY_FONTS)) {
      for (const weight of WEIGHTS) {
        await sharp({ text: { text: "x", font: font.family, fontfile: fontFile(font, weight) } }).png().toBuffer()
      }
    }
  })().catch((error) => {
    registered = null
    throw error
  })
  return registered
}

function escapeXml(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;")
}

/** Width the browser would give the text, letter spacing after every letter included. */
async function textWidth(text: string, font: DisplayFont, weight: Weight, size: number, spacing: number): Promise<number> {
  if (!text.trim()) return 0
  const markup = `<span font_family="${escapeXml(font.family)}" font_weight="${weight}" font_size="${Math.round(size * 1024)}" letter_spacing="${Math.round(spacing * 1024)}">${escapeXml(text)}</span>`
  const { info } = await sharp({
    text: { text: markup, font: font.family, fontfile: fontFile(font, weight), dpi: 72, rgba: true },
  })
    .png()
    .toBuffer({ resolveWithObject: true })
  // Ink width, plus the trailing letter space and a little side bearing.
  return info.width + spacing + size * 0.04
}

/** Words onto lines no wider than `max`, as the browser wraps them. */
async function wrap(text: string, font: DisplayFont, weight: Weight, size: number, spacing: number, max: number): Promise<string[]> {
  // A time range ("11:30AM – 3PM") stays together on one line.
  const words = text.replace(/ ([–—-]) /g, "\u00a0$1\u00a0").split(/ +/).filter(Boolean)
  const lines: string[] = []
  let line = ""
  for (const word of words) {
    const next = line ? `${line} ${word}` : word
    if (line && (await textWidth(next, font, weight, size, spacing)) > max) {
      lines.push(line)
      line = word
    } else {
      line = next
    }
  }
  if (line) lines.push(line)
  return lines
}

type Run = {
  lines: string[]
  size: number
  weight: Weight
  /** In em, as CSS letter-spacing. */
  spacing: number
  /** CSS line-height; null for normal. */
  lineHeight: number | null
  color: string
  opacity?: number
}

const W = 1080
const H = 1920
const CQW = W / 100

async function makeRun(
  text: string,
  font: DisplayFont,
  opts: Omit<Run, "lines" | "size"> & { size: number; max: number; oneLine?: boolean }
): Promise<Run> {
  const upper = text.toUpperCase()
  let size = opts.size
  let lines = opts.oneLine ? [upper] : await wrap(upper, font, opts.weight, size, opts.spacing * size, opts.max)
  // A word too wide for the card comes down in size rather than running off it.
  for (let i = 0; i < 12; i++) {
    let widest = 0
    for (const line of lines) widest = Math.max(widest, await textWidth(line, font, opts.weight, size, opts.spacing * size))
    if (widest <= opts.max) break
    size *= Math.max(0.6, opts.max / widest) * 0.99
    if (!opts.oneLine) lines = await wrap(upper, font, opts.weight, size, opts.spacing * size, opts.max)
  }
  return { lines, size, weight: opts.weight, spacing: opts.spacing, lineHeight: opts.lineHeight, color: opts.color, opacity: opts.opacity }
}

function lineBox(run: Run, font: DisplayFont): number {
  return run.lineHeight != null ? run.lineHeight * run.size : (font.ascent + font.descent) * run.size
}

function runHeight(run: Run, font: DisplayFont): number {
  return lineBox(run, font) * run.lines.length
}

/** SVG text for a run whose first line box starts at `top`. */
function runSvg(run: Run, font: DisplayFont, top: number, x: number, anchor: "start" | "middle" | "end" = "start"): string {
  const box = lineBox(run, font)
  const glyphs = (font.ascent + font.descent) * run.size
  const spacing = run.spacing * run.size
  // The browser counts letter spacing after the last letter too, so centred and right-aligned text sits a little left.
  const ax = anchor === "start" ? x : anchor === "middle" ? x - spacing / 2 : x - spacing
  return run.lines
    .map((line, index) => {
      const baseline = top + index * box + (box - glyphs) / 2 + font.ascent * run.size
      return `<text x="${ax.toFixed(1)}" y="${baseline.toFixed(1)}" text-anchor="${anchor}" font-family="${escapeXml(font.family)}" font-weight="${run.weight}" font-size="${run.size.toFixed(2)}" letter-spacing="${spacing.toFixed(2)}" fill="${run.color}"${run.opacity != null ? ` fill-opacity="${run.opacity}"` : ""}>${escapeXml(line)}</text>`
    })
    .join("\n")
}

/** The 1080×1920 "Open today" Story as a PNG. */
export async function renderHoursStoryPng(input: {
  brandName: string
  today: TodayHours
  location: string
  background?: HoursStoryBackground
  displayFontId?: string | null
}): Promise<Buffer> {
  await registerFonts()
  const bg = input.background ?? CHARCOAL
  const font = displayFontFor(input.displayFontId)
  const left = 6 * CQW
  const right = W - 6 * CQW
  const max = right - left
  const t = input.today
  const parts: string[] = []

  // Header: the brand wordmark on the left, "Hours" on the right.
  const words = input.brandName.trim().toUpperCase().split(/\s+/).filter(Boolean)
  const top = words.length > 1 ? words.slice(0, -1).join(" ") : (words[0] ?? "")
  const bottom = words.length > 1 ? words[words.length - 1] : ""
  const headTop = 5.5 * CQW
  const mark = await makeRun(top, font, { size: 5.6 * CQW, weight: 600, spacing: 0.2, lineHeight: 1.15, color: bg.text_color, max: max * 0.75 })
  parts.push(runSvg(mark, font, headTop, left))
  if (bottom) {
    const markBottom = await makeRun(bottom, font, {
      size: 5.6 * 0.64 * CQW,
      weight: 400,
      spacing: 0.5,
      lineHeight: 1.15,
      color: bg.accent_color,
      max: max * 0.75,
    })
    parts.push(runSvg(markBottom, font, headTop + runHeight(mark, font), left))
  }
  const label = await makeRun("Hours", font, { size: 4 * CQW, weight: 400, spacing: 0.24, lineHeight: null, color: bg.accent_color, max, oneLine: true })
  parts.push(runSvg(label, font, headTop, right, "end"))

  // The middle: kicker, day and date, a rule, then the hours and any note.
  const closed = /^closed$/i.test(t.hours.trim())
  const kicker = t.kicker.trim()
    ? await makeRun(t.kicker, font, { size: 4.8 * CQW, weight: 400, spacing: 0.3, lineHeight: null, color: bg.accent_color, max })
    : null
  const dayRun = await makeRun(t.day, font, { size: 15 * CQW, weight: 700, spacing: 0.04, lineHeight: 0.98, color: bg.text_color, max })
  const dateRun = t.date.trim()
    ? await makeRun(t.date, font, { size: 4.6 * CQW, weight: 400, spacing: 0.24, lineHeight: null, color: bg.text_color, max })
    : null
  const hoursText = t.hours || "Hours"
  const hoursRun = await makeRun(hoursText, font, {
    size: 11 * (hoursText.length > 14 ? 0.8 : 1) * CQW * font.scale,
    weight: 600,
    spacing: 0.06,
    lineHeight: 1,
    color: bg.text_color,
    opacity: closed ? 0.85 : undefined,
    max,
  })
  const noteRun = t.note.trim()
    ? await makeRun(t.note, font, { size: 4.4 * CQW, weight: 400, spacing: 0.18, lineHeight: null, color: bg.accent_color, max })
    : null

  const gap = 3.4 * CQW
  const dateGap = 2 * CQW
  const rule = 0.3 * CQW
  const rulePad = 4.4 * CQW
  const innerGap = 2.6 * CQW
  const dayBlock = runHeight(dayRun, font) + (dateRun ? dateGap + runHeight(dateRun, font) : 0)
  const hoursBlock = rule + rulePad + runHeight(hoursRun, font) + (noteRun ? innerGap + runHeight(noteRun, font) : 0)
  const total = (kicker ? runHeight(kicker, font) + gap : 0) + dayBlock + gap + hoursBlock

  let y = H * 0.5 - total / 2
  if (kicker) {
    parts.push(runSvg(kicker, font, y, left))
    y += runHeight(kicker, font) + gap
  }
  parts.push(runSvg(dayRun, font, y, left))
  y += runHeight(dayRun, font)
  if (dateRun) {
    y += dateGap
    parts.push(runSvg(dateRun, font, y, left))
    y += runHeight(dateRun, font)
  }
  y += gap
  parts.push(`<rect x="${left.toFixed(1)}" y="${y.toFixed(1)}" width="${max.toFixed(1)}" height="${rule.toFixed(2)}" fill="${bg.text_color}"/>`)
  y += rule + rulePad
  parts.push(runSvg(hoursRun, font, y, left))
  y += runHeight(hoursRun, font)
  if (noteRun) {
    y += innerGap
    parts.push(runSvg(noteRun, font, y, left))
  }

  // Where the shop is, along the bottom.
  if (input.location.trim()) {
    const where = await makeRun(input.location, font, {
      size: 3.4 * CQW,
      weight: 400,
      spacing: 0.22,
      lineHeight: null,
      color: bg.text_color,
      opacity: 0.8,
      max,
    })
    const whereTop = H - 8 * CQW - runHeight(where, font)
    parts.push(runSvg(where, font, whereTop, W / 2, "middle"))
  }

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
<rect width="${W}" height="${H}" fill="${bg.color}"/>
${parts.join("\n")}
</svg>`
  return sharp(Buffer.from(svg)).png().toBuffer()
}
