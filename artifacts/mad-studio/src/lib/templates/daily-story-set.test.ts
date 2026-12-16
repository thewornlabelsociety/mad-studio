import assert from "node:assert/strict"
import test from "node:test"

import { chunkFrames, groupByVibe, percentOffOf, pickArrivals, pickSale, setPostTime, swapInSet } from "./daily-story-set.ts"

const piece = (id: string, extra: Partial<{ wasPrice: number; price: number; discountedAt: string; storySharedAt: string; storySetAt: string }> = {}) => ({
  id,
  price: extra.price ?? 40,
  wasPrice: extra.wasPrice ?? null,
  discountedAt: extra.discountedAt ?? null,
  storySharedAt: extra.storySharedAt ?? null,
  storySetAt: extra.storySetAt ?? null,
})

const TODAY = "2026-11-30T11:00:00.000Z"

test("arrivals in an earlier day's set are left out; today's set keeps its own", () => {
  const rows = [
    piece("yesterday", { storySetAt: "2026-11-29T19:00:00.000Z" }),
    piece("today", { storySetAt: "2026-11-30T19:00:00.000Z" }),
    piece("fresh"),
  ]
  assert.deepEqual(pickArrivals(rows, 10, TODAY).map((r) => r.id), ["today", "fresh"])
})

test("a markdown already in a set goes to the back until it's marked down again", () => {
  const rows = [
    piece("posted", { wasPrice: 60, price: 30, discountedAt: "2026-11-20", storySetAt: "2026-11-29T19:00:00.000Z" }),
    piece("deeper", { wasPrice: 60, price: 30, discountedAt: "2026-11-30T05:00:00.000Z", storySetAt: "2026-11-25T19:00:00.000Z" }),
    piece("as-arrival", { wasPrice: 60, price: 30, discountedAt: "2026-11-28", storySetAt: "2026-11-10T19:00:00.000Z" }),
  ]
  assert.deepEqual(pickSale(rows, 5, { todayStart: TODAY }).half.map((r) => r.id), ["deeper", "as-arrival", "posted"])
  assert.deepEqual(pickSale(rows, 2, { todayStart: TODAY }).half.map((r) => r.id), ["deeper", "as-arrival"])
})

test("with dot colours, sale is this week's dot specials and moves on each day", () => {
  const dot = (id: string, dotColour: string, storySetAt?: string) => ({
    ...piece(id, { wasPrice: 40, price: 20, ...(storySetAt ? { storySetAt } : {}) }),
    dotColour,
  })
  const rows = [
    dot("y1", "Yellow", "2026-11-30T19:00:00.000Z"),
    dot("y2", "Yellow"),
    dot("y3", "Yellow"),
    dot("o1", "Orange", "2026-11-25T19:00:00.000Z"),
    dot("o2", "Orange"),
    dot("old", "Green"),
  ]
  const picked = pickSale(rows, 2, {
    todayStart: "2026-12-01T11:00:00.000Z",
    weekStart: "2026-11-29T11:00:00.000Z",
    dots: { quarter: "Yellow", half: "Orange" },
  })
  // y1 went out yesterday so goes to the back; o1 went out last week, so it's fresh at 50%.
  assert.deepEqual(picked.quarter.map((r) => r.id), ["y2", "y3"])
  assert.deepEqual(picked.half.map((r) => r.id), ["o1", "o2"])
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

test("a piece swapped in by hand takes the place of the one taken out", () => {
  assert.deepEqual(swapInSet(["a", "b", "c"], { b: "x" }, ["a", "b", "c", "x"]), ["a", "x", "c"])
})

test("a swap follows on (a for x, then x for y) but skips sold or doubled pieces", () => {
  assert.deepEqual(swapInSet(["a", "b"], { a: "x", x: "y" }, ["a", "b", "x", "y"]), ["y", "b"])
  assert.deepEqual(swapInSet(["a", "b"], { a: "gone" }, ["a", "b"]), ["a", "b"])
  assert.deepEqual(swapInSet(["a", "b"], { a: "b" }, ["a", "b"]), ["a", "b"])
  assert.deepEqual(swapInSet(["a", "b"], { a: "x", b: "x" }, ["a", "b", "x"]), ["x", "b"])
})
