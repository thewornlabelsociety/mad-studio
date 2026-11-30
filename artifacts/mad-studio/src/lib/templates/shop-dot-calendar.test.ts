import assert from "node:assert/strict"
import test from "node:test"

import { mondayOf, shopDotSpecials } from "./shop-dot-calendar.ts"

test("this week's dot specials match the shop's calendar", () => {
  // Week of 30 Nov 2026: Yellow (week of 2 Nov) 25%, Orange (week of 26 Oct) 50%.
  assert.deepEqual(shopDotSpecials("2026-12-01"), [
    { colour: "YELLOW", percent: 25 },
    { colour: "ORANGE", percent: 50 },
  ])
  // Week of 7 Dec: the swapped Green week (9 Nov) is 25%, Yellow moves to 50%.
  assert.deepEqual(shopDotSpecials("2026-12-07"), [
    { colour: "GREEN", percent: 25 },
    { colour: "YELLOW", percent: 50 },
  ])
})

test("weeks run Monday to Sunday", () => {
  assert.equal(mondayOf("2026-12-06"), "2026-11-30")
  assert.equal(mondayOf("2026-11-30"), "2026-11-30")
})
