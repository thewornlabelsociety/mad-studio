import { test } from "node:test"
import assert from "node:assert/strict"
import { compareNewestArrival } from "./arrival-order"

test("a seller's piece that arrived today comes before older shop stock", () => {
  const shopItem = { website_item_id: "8673", created_at: "2026-11-23T05:00:00Z" }
  const sellerPiece = { website_item_id: "673", created_at: "2026-12-07T05:00:00Z" }
  assert.deepEqual([shopItem, sellerPiece].sort(compareNewestArrival), [sellerPiece, shopItem])
})

test("within the same day, the higher Worn Label number is newer", () => {
  const a = { website_item_id: "8700", created_at: "2026-12-07T05:00:00Z" }
  const b = { website_item_id: "8701", created_at: "2026-12-07T05:01:00Z" }
  assert.deepEqual([a, b].sort(compareNewestArrival), [b, a])
})
