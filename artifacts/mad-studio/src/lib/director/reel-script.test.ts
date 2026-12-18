import assert from "node:assert/strict"
import test from "node:test"

import { reelScript } from "./reel-script.ts"

test("a reel draft copies as a scene-by-scene script with its caption", () => {
  const script = reelScript({
    slides: [
      { headline: "Your wardrobe could pay you", subhead: "Opening a packed wardrobe" },
      { headline: "Start selling on Worn Label", subhead: "" },
    ],
    caption: "List free. We handle the courier.",
    hashtags: ["preloved", "nzfashion"],
  })
  assert.equal(
    script,
    "1. On screen: Your wardrobe could pay you\n   Film: Opening a packed wardrobe\n2. On screen: Start selling on Worn Label\n\nCaption:\nList free. We handle the courier.\n\n#preloved #nzfashion"
  )
})
