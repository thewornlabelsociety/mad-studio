import assert from "node:assert/strict"
import { test } from "node:test"

import {
  contrastRatio,
  pickSetBackgrounds,
  detectItemTraits,
  pickStoryBackground,
  readableTextOn,
  resolveStoryKit,
  WLS_STORY_KIT,
  WLS_SEASONAL_KITS,
  nzSeason,
} from "./story-kit.ts"

const pick = (text: string, previousId?: string, colour?: { r: number; g: number; b: number }) =>
  pickStoryBackground({
    kit: WLS_STORY_KIT,
    traits: detectItemTraits({ text, colour }),
    previousId,
  }).background.id

test("Worn Label's own notes decide the background", () => {
  assert.equal(pick("Cream cable knit jumper"), "deep_green")
  assert.equal(pick("Nike Air Max 90 sneakers"), "charcoal")
  assert.equal(pick("Levi's 501 raw indigo jeans"), "vintage_beige")
  assert.equal(pick("Khaki cargo trousers"), "faded_olive")
  assert.equal(pick("White linen shirt"), "worn_taupe")
  assert.equal(pick("Tan leather belt bag"), "deep_green")
})

test("the same best match twice in a row moves to the next-best", () => {
  assert.equal(pick("Cream cable knit jumper", "deep_green"), "faded_olive")
  assert.equal(pick("Black floral slip dress", "vintage_beige"), "worn_taupe")
})

test("no matching trait rotates through the kit", () => {
  assert.equal(pick("Mystery item", "charcoal"), "vintage_beige")
  assert.equal(pick("Mystery item"), "deep_green")
})

test("cutout colour fills in when the listing names no colour", () => {
  assert.equal(pick("Wool coat", undefined, { r: 18, g: 18, b: 20 }), "vintage_beige")
  assert.equal(pick("Wool coat", undefined, { r: 226, g: 40, b: 60 }), "charcoal")
  assert.equal(pick("Wool coat", undefined, { r: 236, g: 226, b: 205 }), "deep_green")
  // A named colour beats the photo.
  assert.equal(pick("Black wool coat", undefined, { r: 236, g: 226, b: 205 }), "vintage_beige")
})

test("denim splits on wash words, then on how light the cutout is", () => {
  assert.ok(detectItemTraits({ text: "Acid wash denim jacket" }).includes("washed_denim"))
  assert.ok(detectItemTraits({ text: "Denim jacket", colour: { r: 150, g: 175, b: 205 } }).includes("washed_denim"))
  assert.ok(detectItemTraits({ text: "Denim jacket", colour: { r: 30, g: 43, b: 70 } }).includes("dark_denim"))
})

test("text colour is whichever of cream or charcoal reads better", () => {
  assert.equal(readableTextOn("#07594F"), "#F1EADB")
  assert.equal(readableTextOn("#D7C4A6"), "#252525")
  assert.equal(readableTextOn("#A68D78"), "#252525")
  for (const background of WLS_STORY_KIT) {
    assert.ok(
      contrastRatio(background.color, background.text_color) >= 3,
      `${background.name} text must pass large-text contrast`
    )
  }
})

test("a saved kit wins; bad colours are dropped; text fills in", () => {
  const kit = resolveStoryKit({
    presets: {
      canvas_color: "#FFFFFF",
      text_color: "#000000",
      accent_color: "#FF0000",
      story_kit: [
        { id: "a", name: "Sea", color: "#0a3d62", text_color: "", accent_color: "", suits: ["cream", "nonsense"] },
        { id: "b", name: "Broken", color: "blue", text_color: "#fff", accent_color: "#fff" },
      ],
    },
    isWornLabel: true,
  })
  assert.equal(kit.length, 1)
  assert.equal(kit[0].color, "#0A3D62")
  assert.equal(kit[0].text_color, "#F1EADB")
  assert.deepEqual(kit[0].suits, ["cream"])
})

test("Worn Label without a saved kit gets its five; other brands get one", () => {
  const presets = { canvas_color: "#111111", text_color: "#FFFFFF", accent_color: "#CCFF00" }
  assert.equal(resolveStoryKit({ presets, isWornLabel: true }).length, 5)
  const other = resolveStoryKit({ presets, isWornLabel: false })
  assert.equal(other.length, 1)
  assert.equal(other[0].color, "#111111")
})

test("a set keeps matched colours without forcing a change each frame", () => {
  const set = pickSetBackgrounds({
    kit: WLS_STORY_KIT,
    pieces: [
      { id: "pink", traits: ["bright"] },
      { id: "red", traits: ["bright"] },
      { id: "mystery", traits: [] },
      { id: "mine", traits: ["bright"], chosenId: "deep_green" },
    ],
  })
  assert.equal(set.get("pink")?.id, "charcoal")
  assert.equal(set.get("red")?.id, "charcoal")
  // Nothing matched: joins the set's most used colour.
  assert.equal(set.get("mystery")?.id, "charcoal")
  // Picked by hand always wins.
  assert.equal(set.get("mine")?.id, "deep_green")
})

test("a set with nothing matched goes on the darkest background", () => {
  const set = pickSetBackgrounds({ kit: WLS_STORY_KIT, pieces: [{ id: "a", traits: [] }] })
  assert.equal(set.get("a")?.id, "charcoal")
})

test("a pastel pink photo reads as bright, so it goes on a dark ground", () => {
  assert.deepEqual(detectItemTraits({ text: "Top", colour: { r: 245, g: 190, b: 210 } }), ["bright"])
})

test("Worn Label's backgrounds follow the NZ season", () => {
  assert.equal(nzSeason(new Date(2026, 11, 18)), "summer")
  assert.equal(nzSeason(new Date(2027, 1, 28)), "summer")
  assert.equal(nzSeason(new Date(2027, 2, 1)), "autumn")
  assert.equal(nzSeason(new Date(2027, 6, 1)), "winter")
  assert.equal(nzSeason(new Date(2027, 9, 1)), "spring")
  const summer = resolveStoryKit({ presets: {}, isWornLabel: true, date: new Date(2026, 11, 18) })
  assert.equal(summer[0].name, "Fluoro Mint")
  const winter = resolveStoryKit({ presets: {}, isWornLabel: true, date: new Date(2027, 6, 1) })
  assert.deepEqual(winter, WLS_STORY_KIT)
})

test("every season keeps the same background ids and readable text", () => {
  const ids = WLS_STORY_KIT.map((bg) => bg.id).join()
  for (const [season, kit] of Object.entries(WLS_SEASONAL_KITS)) {
    assert.equal(kit.map((bg) => bg.id).join(), ids, `${season} ids`)
    for (const bg of kit) {
      assert.ok(contrastRatio(bg.color, bg.text_color) >= 3, `${season} ${bg.name} text`)
      // Winter is the original kit; the new seasons also keep accents readable.
      if (season !== "winter") assert.ok(contrastRatio(bg.color, bg.accent_color) >= 3, `${season} ${bg.name} accent`)
    }
  }
})

test("a saved kit still wins over the season", () => {
  const own = [{ id: "x", name: "Mine", color: "#123456", text_color: "#FFFFFF", accent_color: "#FFFFFF", suits: [] }]
  assert.equal(resolveStoryKit({ presets: { story_kit: own }, isWornLabel: true, date: new Date(2026, 11, 18) })[0].name, "Mine")
})

test("season mode: auto follows the calendar, a held season overrides it", async () => {
  const { activeSeason, wlsKitFor, WLS_SEASONAL_KITS } = await import("./story-kit")
  const march = new Date(2027, 2, 10)
  assert.equal(activeSeason("auto", march), "autumn")
  assert.equal(activeSeason(undefined, march), "autumn")
  assert.equal(activeSeason("summer", march), "summer")
  assert.equal(activeSeason("nonsense", march), "autumn")
  assert.deepEqual(wlsKitFor(march, "summer"), WLS_SEASONAL_KITS.summer)
})

test("season backgrounds: summer offers Naturals first and starts on sand, winter is plain", async () => {
  const { seasonLibrary, seasonStartingBackground } = await import("./background-library")
  assert.equal(seasonLibrary("summer")[0].set, "naturals")
  assert.equal(seasonStartingBackground("summer")?.id, "natural-sand-ripples")
  assert.equal(seasonLibrary("winter").length, 0)
  assert.equal(seasonStartingBackground("winter"), null)
})

test("story set colours: switched-off colours are left out, never all of them", async () => {
  const { setColoursKit } = await import("../templates/use-kit-stories")
  const kit = [{ id: "a" }, { id: "b" }, { id: "c" }]
  assert.deepEqual(setColoursKit(kit, ["a"]).map((k) => k.id), ["b", "c"])
  assert.deepEqual(setColoursKit(kit, ["a", "b", "c"]).map((k) => k.id), ["a", "b", "c"])
})
