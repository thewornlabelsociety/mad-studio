import assert from "node:assert/strict"
import { describe, it } from "node:test"

import type { SupabaseClient } from "@supabase/supabase-js"

import { captionHandles, cleanInstagramHandle, isCollaboratorRejection, resolveCollaborators } from "./collab.ts"
import { instagramCollaboratorsField } from "./meta-publisher.ts"

describe("collab invites", () => {
  it("cleans handles the way people type them", () => {
    assert.equal(cleanInstagramHandle("@Roost.Bank"), "roost.bank")
    assert.equal(cleanInstagramHandle("https://www.instagram.com/roost.bank/?hl=en"), "roost.bank")
    assert.equal(cleanInstagramHandle("roost bank"), null)
    assert.equal(cleanInstagramHandle(""), null)
  })

  it("finds tagged handles in a caption, not emails", () => {
    const caption = "Happy hour till 6pm. It's on FÜDI\n\nhello@fudi.nz\n📍 @Roost.Bank. Also @the_daily_grind"
    assert.deepEqual(captionHandles(caption), ["roost.bank", "the_daily_grind"])
  })

  it("puts up to three collaborators on the container as JSON", () => {
    assert.deepEqual(instagramCollaboratorsField(["@Roost", "roost", "a", "b", "c"]), { collaborators: '["roost","a","b"]' })
    assert.deepEqual(instagramCollaboratorsField([]), {})
    assert.deepEqual(instagramCollaboratorsField(null), {})
  })

  it("spots Meta turning down a collaborator", () => {
    assert.equal(isCollaboratorRejection("(#100) Invalid collaborators: user is private"), true)
    assert.equal(isCollaboratorRejection("Media download has failed"), false)
  })

  it("only invites tagged venues that said yes, never the brand itself", async () => {
    let asked: string[] = []
    const fake = {
      from: () => ({
        select: () => ({
          eq: () => ({
            eq: () => ({
              in: (_col: string, handles: string[]) => {
                asked = handles
                return Promise.resolve({ data: [{ instagram_handle: "roost.bank" }], error: null })
              },
            }),
          }),
        }),
      }),
    } as unknown as SupabaseClient
    const result = await resolveCollaborators({
      supabase: fake,
      entityId: "x",
      caption: "Lunch, sorted. @fudi.nz 📍 @roost.bank @nope",
      ownHandle: "fudi.nz",
    })
    assert.deepEqual(asked, ["roost.bank", "nope"])
    assert.deepEqual(result, ["roost.bank"])
  })

  it("posts as before when the tables aren't there yet", async () => {
    const fake = {
      from: () => ({ select: () => ({ eq: () => ({ eq: () => ({ in: () => Promise.resolve({ data: null, error: { code: "PGRST205", message: "collab_venues not in schema cache" } }) }) }) }) }),
    } as unknown as SupabaseClient
    assert.deepEqual(await resolveCollaborators({ supabase: fake, entityId: "x", caption: "@roost" }), [])
  })
})
