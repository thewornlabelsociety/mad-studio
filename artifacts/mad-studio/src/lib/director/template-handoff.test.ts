import assert from "node:assert/strict"
import test from "node:test"

import type { DirectorDraft } from "./client.ts"
import { wlsTemplateHref } from "./template-handoff.ts"

// The handoff writes the template's working draft to localStorage.
const store = new Map<string, string>()
;(globalThis as { window?: unknown }).window = {
  localStorage: {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => void store.set(key, value),
  },
  sessionStorage: { setItem: () => undefined },
}

const draft = (themeKey: string, itemIds: string[]): DirectorDraft =>
  ({
    title: "Surf mood, salt air and shorts",
    hook: "Salt air, easy days, nothing precious.",
    caption: "Salt air and shorts.",
    hashtags: ["nzsummer"],
    slides: [{ headline: "Salty days", subhead: "", item_id: null }],
    item_ids: itemIds,
    theme: { key: themeKey, name: "Inspo", goal: "inspire", autopilot: "off", template_slug: "wls-inspo" },
  }) as unknown as DirectorDraft

test("an Inspo idea with pieces opens as the Edit, filled in", () => {
  store.clear()
  assert.equal(wlsTemplateHref("e1", draft("inspo", ["a", "b"])), "/templates/wls-edit?eid=e1")
  assert.deepEqual(JSON.parse(store.get("mad.editDraft.e1.slides")!), [
    { kind: "piece", id: "a" },
    { kind: "piece", id: "b" },
  ])
  assert.equal(JSON.parse(store.get("mad.editDraft.e1.title")!).headline, "Salty days")
})

test("an Inspo idea without pieces still opens the Inspo template", () => {
  assert.equal(wlsTemplateHref("e1", draft("inspo", [])), "/templates/wls-inspo?eid=e1")
})
