import assert from "node:assert/strict"
import { it } from "node:test"

import { overlaysForTray } from "./studio-handoff.ts"

it("puts each slide's words on its own piece, then fills the rest in order", () => {
  const tray = [
    { id: "a", marketingEntityId: "p2" },
    { id: "b", marketingEntityId: "p1" },
    { id: "c", marketingEntityId: "p9" },
  ]
  const words = overlaysForTray(tray, [
    { headline: "Hook", subhead: "", item_id: null },
    { headline: "One", subhead: "s1", item_id: "p1" },
    { headline: "Two", subhead: "s2", item_id: "p2" },
  ])
  assert.equal(words.get("a")?.headline, "Two")
  assert.equal(words.get("b")?.headline, "One")
  assert.equal(words.get("c")?.headline, "Hook")
})
