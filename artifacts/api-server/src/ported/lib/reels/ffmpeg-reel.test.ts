import assert from "node:assert/strict"
import { it } from "node:test"

import { execFileSync } from "node:child_process"

import { buildReelArgs, DEFAULT_REEL, reelDuration, renderReel } from "./ffmpeg-reel.ts"

it("overlaps cards by the fade and chains crossfades", () => {
  assert.equal(reelDuration(1, DEFAULT_REEL), 2.6)
  assert.equal(Number(reelDuration(4, DEFAULT_REEL).toFixed(2)), 9.05)
  const args = buildReelArgs({ cards: ["a.png", "b.png", "c.png"], music: null, out: "o.mp4", options: DEFAULT_REEL })
  const graph = args[args.indexOf("-filter_complex") + 1]
  assert.equal((graph.match(/xfade=/g) ?? []).length, 2)
  assert.ok(graph.includes("offset=2.150"))
  assert.ok(!args.includes("[aout]"))
  // Every still is read at the reel's frame rate, so each card lasts its full time.
  assert.equal(args.filter((a) => a === "-framerate").length, 3)
  // Held still by default, so the words stay crisp.
  assert.ok(!graph.includes("zoompan"))
  const slide = buildReelArgs({ cards: ["a.png", "b.png"], music: null, out: "o.mp4", options: { ...DEFAULT_REEL, transition: "slide" } })
  assert.ok(slide[slide.indexOf("-filter_complex") + 1].includes("transition=slideleft"))
})

it("fades the music out at the end", () => {
  const args = buildReelArgs({ cards: ["a.png", "b.png"], music: "m.mp3", out: "o.mp4", options: DEFAULT_REEL })
  const graph = args[args.indexOf("-filter_complex") + 1]
  assert.ok(graph.includes("afade=t=out"))
  assert.ok(args.includes("[aout]"))
})

it("renders with unset choices left to the defaults", async () => {
  const png = execFileSync("ffmpeg", ["-loglevel", "error", "-f", "lavfi", "-i", "color=c=gray:s=270x480", "-frames:v", "1", "-f", "image2pipe", "-vcodec", "png", "-"])
  const mp4 = await renderReel({ cards: [png, png], music: null, options: { secondsPerCard: undefined, motion: undefined } })
  assert.ok(mp4.length > 1000)
})
