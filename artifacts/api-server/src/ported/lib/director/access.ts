import type { SupabaseClient } from "@supabase/supabase-js"

import { createClient } from "@/lib/supabase/server"

/** The signed-in user's client, if they can work on this brand. */
export async function directorClient(entityId: string): Promise<
  { ok: true; supabase: SupabaseClient } | { ok: false; status: number; error: string }
> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { ok: false, status: 401, error: "Unauthorized" }
  const { data: allowed, error } = await supabase.rpc("has_entity_access", {
    ent_id: entityId,
    allowed_roles: ["entity_manager", "creator"],
  })
  if (error || !allowed) return { ok: false, status: 403, error: "Forbidden" }
  return { ok: true, supabase: supabase as unknown as SupabaseClient }
}

/** Find a draft's brand, then check access to it. */
export async function draftClient(draftId: string) {
  const supabase = (await createClient()) as unknown as SupabaseClient
  const { data } = await supabase.from("director_drafts").select("entity_id").eq("id", draftId).maybeSingle()
  if (!data) return { ok: false as const, status: 404, error: "Draft not found." }
  return directorClient(data.entity_id as string)
}

export function errorMessage(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback
}
