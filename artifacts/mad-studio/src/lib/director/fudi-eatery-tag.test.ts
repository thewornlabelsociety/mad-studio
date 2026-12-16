import assert from "node:assert/strict"
import test from "node:test"

import { cleanHandle, taggedEatery, withEateryTag } from "./fudi-eatery-tag.ts"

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
