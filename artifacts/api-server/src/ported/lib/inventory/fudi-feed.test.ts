import assert from "node:assert/strict"
import test from "node:test"

import { eaterySocialsFromRow } from "./fudi-feed.ts"

test("an eatery's handles come off the FÜDI row, cleaned", () => {
  assert.deepEqual(
    eaterySocialsFromRow({ instagram: "https://www.instagram.com/roost.whangarei/", tiktok_handle: "@roostnz" }),
    { instagram: "roost.whangarei", tiktok: "roostnz" }
  )
  assert.deepEqual(eaterySocialsFromRow({ eateries: { instagram_handle: "@amici" } }), { instagram: "amici" })
  assert.equal(eaterySocialsFromRow({ title: "Brunch" }), null)
})
