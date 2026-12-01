/**
 * Turns finished Story cards (9:16 PNGs from the templates) into a vertical
 * reel: a slow push-in on each card, soft crossfades between them, and an
 * optional music bed that fades out at the end. Pure ffmpeg, no network.
 */
import { execFile } from "node:child_process"
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { promisify } from "node:util"

const execFileAsync = promisify(execFile)

export class ReelError extends Error {}

/** The lines of ffmpeg's output that say what went wrong, not its closing summary. */
export function ffmpegDetail(error: unknown): string {
  const stderr = String((error as { stderr?: string })?.stderr ?? "").trim()
  const lines = stderr.split("\n").map((l) => l.trim()).filter(Boolean)
  const telling = lines.filter((l) => /error|invalid|cannot|could not|unknown|not divisible|failed/i.test(l) && !/Task finished|Terminating thread|Nothing was written/i.test(l))
  return (telling.length ? telling.slice(0, 3) : lines.slice(-3)).join(" | ").slice(0, 400)
}

export const REEL_WIDTH = 1080
export const REEL_HEIGHT = 1920
export const REEL_FPS = 30

export type ReelMotion = "push" | "still"
export type ReelTransition = "fade" | "slide"
export type ReelOptions = {
  /** Seconds each card is on screen, crossfade included. */
  secondsPerCard: number
  /** Crossfade length in seconds. */
  fadeSeconds: number
  motion: ReelMotion
  /** How one card gives way to the next. */
  transition: ReelTransition
}

// Cards hold still: a zoom makes small type shimmer as it moves across pixels.
export const DEFAULT_REEL: ReelOptions = { secondsPerCard: 2.6, fadeSeconds: 0.45, motion: "still", transition: "fade" }

/** Total length: cards overlap by the fade. */
export function reelDuration(cards: number, o: ReelOptions): number {
  if (cards <= 0) return 0
  return cards * o.secondsPerCard - (cards - 1) * o.fadeSeconds
}

/** The ffmpeg arguments for cards on disk (and an optional music file). */
export function buildReelArgs(input: { cards: string[]; music: string | null; out: string; options: ReelOptions }): string[] {
  const { cards, music, out, options: o } = input
  if (cards.length === 0) throw new Error("A reel needs at least one card.")
  const frames = Math.round(o.secondsPerCard * REEL_FPS)
  const args: string[] = ["-y", "-hide_banner", "-loglevel", "error"]
  for (const card of cards) args.push("-framerate", String(REEL_FPS), "-loop", "1", "-t", String(o.secondsPerCard), "-i", card)
  if (music) args.push("-i", music)

  const filters: string[] = []
  cards.forEach((_, n) => {
    // Fit to 1080x1920 on black, then a gentle push-in (or hold still).
    const fit = `scale=${REEL_WIDTH}:${REEL_HEIGHT}:force_original_aspect_ratio=decrease,pad=${REEL_WIDTH}:${REEL_HEIGHT}:(ow-iw)/2:(oh-ih)/2:color=black,setsar=1`
    const motion =
      o.motion === "push"
        ? `,scale=${REEL_WIDTH * 2}:${REEL_HEIGHT * 2},zoompan=z='1+0.06*on/${frames}':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=1:s=${REEL_WIDTH}x${REEL_HEIGHT}:fps=${REEL_FPS}`
        : `,fps=${REEL_FPS}`
    filters.push(`[${n}:v]${fit}${motion},trim=duration=${o.secondsPerCard},setpts=PTS-STARTPTS,fps=${REEL_FPS},settb=AVTB,format=yuv420p[c${n}]`)
  })

  let last = "c0"
  for (let n = 1; n < cards.length; n++) {
    const offset = (n * (o.secondsPerCard - o.fadeSeconds)).toFixed(3)
    const label = n === cards.length - 1 ? "vout" : `x${n}`
    filters.push(`[${last}][c${n}]xfade=transition=${o.transition === "slide" ? "slideleft" : "fade"}:duration=${o.fadeSeconds}:offset=${offset}[${label}]`)
    last = label
  }
  if (cards.length === 1) filters.push(`[c0]null[vout]`)
  // One clean, even-sized, square-pixel 30fps stream for the encoder.
  filters.push(`[vout]fps=${REEL_FPS},scale=${REEL_WIDTH}:${REEL_HEIGHT},setsar=1,format=yuv420p[vfinal]`)

  const total = reelDuration(cards.length, o)
  if (music) {
    const fadeStart = Math.max(0, total - 1.2).toFixed(3)
    filters.push(`[${cards.length}:a]atrim=0:${total.toFixed(3)},afade=t=in:d=0.3,afade=t=out:st=${fadeStart}:d=1.2,asetpts=PTS-STARTPTS[aout]`)
  }

  args.push("-filter_complex", filters.join(";"), "-map", "[vfinal]")
  if (music) args.push("-map", "[aout]", "-c:a", "aac", "-b:a", "160k")
  args.push(
    "-t", total.toFixed(3),
    "-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-pix_fmt", "yuv420p", "-profile:v", "high",
    "-r", String(REEL_FPS), "-movflags", "+faststart",
    out
  )
  return args
}

/** Render cards (image bytes) and optional music (audio bytes) to an MP4. */
export async function renderReel(input: { cards: Buffer[]; music: Buffer | null; options?: Partial<ReelOptions> }): Promise<Buffer> {
  // Leave out unset choices so they don't wipe the defaults.
  const set = Object.fromEntries(Object.entries(input.options ?? {}).filter(([, v]) => v !== undefined)) as Partial<ReelOptions>
  const options: ReelOptions = { ...DEFAULT_REEL, ...set }
  const dir = await mkdtemp(join(tmpdir(), "reel-"))
  try {
    const cardPaths: string[] = []
    for (const [n, card] of input.cards.entries()) {
      const path = join(dir, `card-${String(n).padStart(2, "0")}.png`)
      await writeFile(path, card)
      cardPaths.push(path)
    }
    let musicPath: string | null = null
    if (input.music) {
      musicPath = join(dir, "music")
      await writeFile(musicPath, input.music)
    }
    const out = join(dir, "reel.mp4")
    const run = (o: ReelOptions) =>
      execFileAsync("ffmpeg", buildReelArgs({ cards: cardPaths, music: musicPath, out, options: o }), {
        timeout: 240_000,
        maxBuffer: 8 * 1024 * 1024,
      })
    try {
      try {
        await run(options)
      } catch (first) {
        // Some ffmpeg builds choke on the push-in; a still version is better than none.
        if (options.motion !== "push" || (first as NodeJS.ErrnoException).code === "ENOENT") throw first
        console.warn("[reels] push-in failed, trying without motion:", ffmpegDetail(first))
        await run({ ...options, motion: "still" })
      }
    } catch (error) {
      const e = error as NodeJS.ErrnoException & { killed?: boolean }
      if (e.code === "ENOENT") throw new ReelError("The server can't make videos: ffmpeg isn't installed.")
      if (e.killed) throw new ReelError("Making the reel took too long. Try fewer cards.")
      const detail = ffmpegDetail(error)
      throw new ReelError(`ffmpeg couldn't make the reel${detail ? `: ${detail}` : "."}`)
    }
    return await readFile(out)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}
