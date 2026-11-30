import assert from "node:assert/strict"
import { test } from "node:test"

import { mergeWornLabelCatalogue, type PulledArrival } from "./pull-arrivals.ts"

const row = (id: string, markdown: PulledArrival["markdown"]): PulledArrival => ({
  website_item_id: id,
  title: id,
  brand: null,
  price: 30,
  currency: "NZD",
  size: null,
  description: null,
  images: [],
  vibe: null,
  aesthetic_slugs: [],
  markdown,
  availability: "available",
  listing_url: null,
})

test("a marked-down listing takes its markdown date from the catalogue", () => {
  const listings = [
    row("1", { wasPrice: 40, discountedAt: null, dotColour: "Purple" }),
    row("2", { wasPrice: null, discountedAt: null, dotColour: "Blue" }),
  ]
  const catalogue = [
    row("1", { wasPrice: 40, discountedAt: "2026-11-24" }),
    row("2", { wasPrice: null, discountedAt: null }),
    row("3", { wasPrice: null, discountedAt: null }),
  ]
  const merged = mergeWornLabelCatalogue(listings, catalogue)
  assert.deepEqual(merged.map((r) => r.website_item_id), ["1", "2", "3"])
  assert.deepEqual(merged[0].markdown, { wasPrice: 40, discountedAt: "2026-11-24", dotColour: "Purple" })
  assert.deepEqual(merged[1].markdown, { wasPrice: null, discountedAt: null, dotColour: "Blue" })
})
