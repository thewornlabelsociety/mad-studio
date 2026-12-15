import type { SupabaseClient } from "@supabase/supabase-js"

import { looksLikeFashionCatalogContamination } from "@/lib/inventory/entity-intake"
import {
  mapMarketingEntityRow,
  type MarketingEntity,
} from "@/lib/inventory/types"
import { isFudiStudioEntity } from "@/lib/studio/fudi-tracks"
import { compareNewestArrival } from "@/lib/inventory/arrival-order"
import { buildTodayQueueView, type TodayQueueView } from "@/lib/today/queue"
import {
  fetchDismissedMarketingEntityIds,
  readTodayDeckDismissStatus,
} from "@/lib/today/today-deck-dismiss"

export type TodayDeckCard = TodayQueueView & {
  queueId: string
}

/** null until checked: whether daily_queue has the columns this code uses. */
let dailyQueueReady: boolean | null = null
const READY_KEY = "mad.dailyQueueReady"

/**
 * Whether daily_queue has the columns this code uses. Checked once and
 * remembered for the browser session, so a database without them isn't sent
 * failing requests on every page.
 */
async function dailyQueueHasColumns(supabase: SupabaseClient, entityId: string): Promise<boolean> {
  if (dailyQueueReady !== null) return dailyQueueReady
  try {
    const saved = typeof sessionStorage === "undefined" ? null : sessionStorage.getItem(READY_KEY)
    if (saved === "yes" || saved === "no") return (dailyQueueReady = saved === "yes")
  } catch {
    // No session storage: check the database instead.
  }
  const { error } = await supabase.from("daily_queue").select("marketing_entity_id").eq("entity_id", entityId).limit(1)
  dailyQueueReady = !error
  try {
    if (typeof sessionStorage !== "undefined") sessionStorage.setItem(READY_KEY, dailyQueueReady ? "yes" : "no")
  } catch {
    // Remembered for this page only.
  }
  return dailyQueueReady
}

/** Today shows the newest drops to post, not the whole back catalogue. */
const TODAY_DECK_SIZE = 24

const MARKETING_SELECT =
  "id, entity_id, website_item_id, title, brand, price, description, images, status, metrics, scheduled_at, channels, copy_draft, published_media_ids, trackable_slug, published_at, created_at, updated_at"

function isHiddenFromTodayDeck(
  item: Pick<MarketingEntity, "status" | "copy_draft">
): boolean {
  if (item.status !== "unfeatured") return true
  const dismissed = readTodayDeckDismissStatus(item.copy_draft ?? null)
  return dismissed === "skipped" || dismissed === "archived"
}

export async function syncDailyQueueFromIntake(
  supabase: SupabaseClient,
  entityId: string
): Promise<void> {
  if (!(await dailyQueueHasColumns(supabase, entityId))) return
  const { data: intakeRows } = await supabase
    .from("marketing_entities")
    .select("id, status, copy_draft")
    .eq("entity_id", entityId)
    .eq("status", "unfeatured")

  const ids = (intakeRows ?? [])
    .filter(
      (row) =>
        !isHiddenFromTodayDeck({
          status: row.status as MarketingEntity["status"],
          copy_draft: row.copy_draft as MarketingEntity["copy_draft"],
        })
    )
    .map((row) => row.id)

  if (ids.length === 0) return

  const inserts = ids.map((marketingEntityId) => ({
    entity_id: entityId,
    marketing_entity_id: marketingEntityId,
    status: "pending_review" as const,
  }))

  await supabase.from("daily_queue").upsert(inserts, {
    onConflict: "entity_id,marketing_entity_id",
    ignoreDuplicates: true,
  })
}

export async function fetchPendingTodayDeck(input: {
  supabase: SupabaseClient
  entityId: string
  brandName: string
  industry?: string | null
}): Promise<TodayDeckCard[]> {
  const { supabase, entityId, brandName, industry } = input
  const isFudi = isFudiStudioEntity({ name: brandName, industry })

  // Some databases don't have the daily_queue columns yet. Check once, and
  // use the intake list without retrying failing queries every visit.
  if (!(await dailyQueueHasColumns(supabase, entityId))) {
    return fetchIntakeFallbackDeck({
      supabase,
      entityId,
      brandName,
      industry,
      dismissedIds: new Set(),
    })
  }

  await syncDailyQueueFromIntake(supabase, entityId)

  const dismissedIds = await fetchDismissedMarketingEntityIds({
    supabase,
    entityId,
  })

  const { data: queueRows, error } = await supabase
    .from("daily_queue")
    .select(
      `id, entity_id, marketing_entity_id, status, proposed_hook, proposed_headline, marketing_entities (${MARKETING_SELECT})`
    )
    .eq("entity_id", entityId)
    .eq("status", "pending_review")
    .order("sort_order", { ascending: true })
    .order("created_at", { ascending: false })

  if (error) {
    console.warn(
      "[today] daily_queue unavailable, falling back to intake:",
      error.message
    )
    return fetchIntakeFallbackDeck({
      supabase,
      entityId,
      brandName,
      industry,
      dismissedIds,
    })
  }

  const cards: TodayDeckCard[] = []

  for (const row of queueRows ?? []) {
    if (dismissedIds.has(row.marketing_entity_id)) continue

    const nestedRaw = row.marketing_entities as
      | Record<string, unknown>
      | Record<string, unknown>[]
      | null
    const nested = Array.isArray(nestedRaw) ? nestedRaw[0] : nestedRaw
    if (!nested || typeof nested !== "object") continue
    const item = mapMarketingEntityRow(
      nested as Parameters<typeof mapMarketingEntityRow>[0]
    )
    if (isHiddenFromTodayDeck(item)) continue
    if (isFudi && looksLikeFashionCatalogContamination(item)) continue

    const view = buildTodayQueueView({ item, brandName, industry })
    if (row.proposed_headline?.trim()) {
      view.recommendedHook = row.proposed_headline.trim()
      view.item = {
        ...view.item,
        copy_draft: {
          ...view.item.copy_draft,
          headline: row.proposed_headline.trim(),
          caption: row.proposed_hook?.trim() || view.item.copy_draft?.caption,
        },
      }
    } else if (row.proposed_hook?.trim()) {
      view.recommendedHook = row.proposed_hook.trim()
    }

    cards.push({
      ...view,
      queueId: row.id,
    })
  }

  // Newest shop stock first, not the order things were imported.
  return cards
    .sort((a, b) => compareNewestArrival(a.item, b.item))
    .slice(0, TODAY_DECK_SIZE)
}

async function fetchIntakeFallbackDeck(input: {
  supabase: SupabaseClient
  entityId: string
  brandName: string
  industry?: string | null
  dismissedIds: Set<string>
}): Promise<TodayDeckCard[]> {
  const isFudi = isFudiStudioEntity({
    name: input.brandName,
    industry: input.industry,
  })
  const { data: rows } = await input.supabase
    .from("marketing_entities")
    .select(MARKETING_SELECT)
    .eq("entity_id", input.entityId)
    .eq("status", "unfeatured")
    .order("created_at", { ascending: false })
    .limit(500)

  return (rows ?? [])
    .map(mapMarketingEntityRow)
    .sort(compareNewestArrival)
    .filter((item) => !input.dismissedIds.has(item.id))
    .filter((item) => !isHiddenFromTodayDeck(item))
    .filter((item) =>
      isFudi ? !looksLikeFashionCatalogContamination(item) : true
    )
    .slice(0, TODAY_DECK_SIZE)
    .map((item) => ({
      ...buildTodayQueueView({
        item,
        brandName: input.brandName,
        industry: input.industry,
      }),
      queueId: item.id,
    }))
}
