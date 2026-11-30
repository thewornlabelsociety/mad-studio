import assert from "node:assert/strict"
import test from "node:test"

import { chunkFrames, currentShopDots, groupByVibe, percentOffOf, pickArrivals, pickSale, setPostTime } from "./daily-story-set.ts"

const piece = (id: string, extra: Partial<{ wasPrice: number; price: number; discountedAt: string; storySharedAt: string }> = {}) => ({
  id,
  price: extra.price ?? 40,
  wasPrice: extra.wasPrice ?? null,
  discountedAt: extra.discountedAt ?? null,
  storySharedAt: extra.storySharedAt ?? null,
})

test("arrivals are the newest unshared pieces that aren't marked down", () => {
  const rows = [piece("a"), piece("sale", { wasPrice: 60, price: 30 }), piece("shared", { storySharedAt: "2026-11-01" }), piece("b"), piece("c")]
  assert.deepEqual(pickArrivals(rows, 2).map((r) => r.id), ["a", "b"])
})

test("pieces sharing a vibe sit together, vibes in first-seen order", () => {
  const items = [
    { id: 1, vibe: "Surf" },
    { id: 2, vibe: "Heritage" },
    { id: 3, vibe: "surf" },
    { id: 4, vibe: null },
    { id: 5, vibe: "Heritage" },
  ]
  assert.deepEqual(groupByVibe(items, (i) => i.vibe).map((i) => i.id), [1, 3, 2, 5, 4])
})

test("sale splits into about 25% and about 50% off, newest markdown first", () => {
  const rows = [
    piece("q-old", { wasPrice: 40, price: 30, discountedAt: "2026-11-01" }),
    piece("q-new", { wasPrice: 50, price: 37.5, discountedAt: "2026-11-10" }),
    piece("h", { wasPrice: 60, price: 30, discountedAt: "2026-11-05" }),
    piece("ten", { wasPrice: 50, price: 45, discountedAt: "2026-11-11" }),
    piece("new-in"),
  ]
  const { quarter, half } = pickSale(rows, 5)
  assert.deepEqual(quarter.map((r) => r.id), ["q-new", "q-old"])
  assert.deepEqual(half.map((r) => r.id), ["h"])
  assert.equal(percentOffOf(60, 30), 50)
})

test("frames go up in batches of ten", () => {
  assert.deepEqual(chunkFrames([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12], 10).map((c) => c.length), [10, 2])
})

test("the set posts at 8am, or in the next five minutes once 8am has gone", () => {
  assert.equal(setPostTime(new Date(2026, 10, 20, 6, 30)).getHours(), 8)
  const late = setPostTime(new Date(2026, 10, 20, 9, 12))
  assert.equal(late.getHours(), 9)
  assert.equal(late.getMinutes(), 20)
})

test("sale picks come from the latest week and step on with each rotation", () => {
  const week = Array.from({ length: 12 }, (_, i) =>
    piece(`w${i}`, { wasPrice: 40, price: 30, discountedAt: `2026-11-${String(24 - (i % 3)).padStart(2, "0")}` })
  )
  const old = Array.from({ length: 6 }, (_, i) => piece(`o${i}`, { wasPrice: 40, price: 30, discountedAt: "2026-11-12" }))
  const first = pickSale([...old, ...week], 5, 0).quarter.map((r) => r.id)
  const next = pickSale([...old, ...week], 5, 1).quarter.map((r) => r.id)
  assert.equal(first.length, 5)
  assert.ok(first.every((id) => id.startsWith("w")), "last week's markdowns are left out")
  assert.equal(new Set([...first, ...next]).size, 10, "the next rotation shows different pieces")
  // Wraps round rather than running out.
  assert.equal(pickSale([...old, ...week], 5, 2).quarter.length, 5)
})

test("the dot special is the colour most marked down in the latest week", () => {
  const dot = (id: string, colour: string, at: string, was = 40, price = 30) => ({
    ...piece(id, { wasPrice: was, price, discountedAt: at }),
    dotColour: colour,
  })
  const rows = [
    ...Array.from({ length: 6 }, (_, i) => dot(`p${i}`, "Purple", "2026-11-24")),
    ...Array.from({ length: 4 }, (_, i) => dot(`h${i}`, "Purple", "2026-11-23", 60, 30)),
    dot("o1", "Orange", "2026-11-23"),
    ...Array.from({ length: 9 }, (_, i) => dot(`y${i}`, "Yellow", "2026-11-12", 60, 30)),
  ]
  assert.deepEqual(currentShopDots(rows, "2026-11-30"), [{ color: "PURPLE", discount: "50% off", since: "2026-11-24" }])
  // A week after the newest markdown, there's no current dot.
  assert.equal(currentShopDots(rows, "2026-12-01").length, 1)
  assert.deepEqual(currentShopDots(rows, "2026-12-02"), [])
  // A strong second colour comes too.
  const two = [...rows, ...Array.from({ length: 4 }, (_, i) => dot(`k${i}`, "Pink", "2026-11-24"))]
  assert.deepEqual(currentShopDots(two, "2026-11-30").map((d) => [d.color, d.discount]), [["PURPLE", "50% off"], ["PINK", "25% off"]])
})
