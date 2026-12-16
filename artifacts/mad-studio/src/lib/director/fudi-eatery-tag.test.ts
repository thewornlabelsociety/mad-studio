import assert from "node:assert/strict"
import test from "node:test"

import { captionFromFudi, captionNamesEatery, cleanHandle, eateryKey, eateryPin, taggedEatery, withEateryTag } from "./fudi-eatery-tag.ts"

test("a handle is cleaned the way Instagram takes it", () => {
  assert.equal(cleanHandle(" @Roost "), "Roost")
  assert.equal(cleanHandle("https://www.instagram.com/roost.whangarei/?hl=en"), "roost.whangarei")
  assert.equal(cleanHandle("the roost!"), "theroost")
})

test("the eatery tag goes on its own line at the end, once", () => {
  const once = withEateryTag("Brunch sorted.\n#fudi", "@roost")
  assert.equal(once, "Brunch sorted.\n#fudi\n\n📍 @roost")
  assert.equal(taggedEatery(once), "roost")
  // Changing it replaces the tag rather than adding a second.
  assert.equal(withEateryTag(once, "nectar_cafe"), "Brunch sorted.\n#fudi\n\n📍 @nectar_cafe")
  // Clearing it takes the tag off.
  assert.equal(withEateryTag(once, ""), "Brunch sorted.\n#fudi")
  assert.equal(withEateryTag("", "roost"), "📍 @roost")
})

test("with no handle yet, the eatery is named, then swapped for its handle", () => {
  const named = withEateryTag("Favourite snack at Roost: cheesy cauliflower!", "", "Roost Restaurant & Bar")
  assert.equal(named, "Favourite snack at Roost: cheesy cauliflower!\n\n📍 Roost Restaurant & Bar")
  assert.equal(taggedEatery(named), null)
  assert.equal(eateryPin(named), "Roost Restaurant & Bar")
  assert.equal(withEateryTag(named, "roostwhangarei", "Roost Restaurant & Bar"), "Favourite snack at Roost: cheesy cauliflower!\n\n📍 @roostwhangarei")
})

test("FÜDI's two spellings of a place share one key", () => {
  assert.equal(eateryKey("Roost Restaurant & Bar"), eateryKey("Roost Bar and Restaurant"))
  assert.equal(eateryKey("Roost Bar and Restaurant"), "roost")
})

test("a caption about another place doesn't count as naming this one", () => {
  assert.equal(captionNamesEatery("Brunch at Nectar this Sunday.\n\n📍 Roost", "Roost Restaurant & Bar"), false)
  assert.equal(captionNamesEatery("Favourite snack at Roost!", "Roost Bar and Restaurant"), true)
  assert.equal(captionFromFudi("Cheesy  cauliflower!"), "Cheesy cauliflower!\n\nIt's on FÜDI. Link in bio.")
})
