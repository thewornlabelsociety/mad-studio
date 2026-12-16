import { cookies, redirect } from "@/lib/next-compat"

import {
  getAccessibleEntities,
  getActiveOrganizationId,
  isCurrentUserOrgAdmin,
} from "@/lib/actions"
import { StudioAppShell } from "@/components/layout/studio-app-shell"
import { TeamInviteModal } from "@/components/team/team-invite-modal"
import { TodayDailyScreen } from "@/components/today/today-daily-screen"
import { formatAgendaLiveDate, getLocalDayBounds } from "@/lib/today/agenda"
import { readDispatchCronHealth } from "@/lib/cron/read-dispatch-health"
import { fetchPendingTodayDeck } from "@/lib/today/daily-queue"
import type { TodayPostRow } from "@/lib/today/daily-screen"
import { isWornLabelFashionEntity } from "@/lib/templates/wls-daily-story"
import { isFudiStudioEntity } from "@/lib/studio/fudi-tracks"
import { createClient } from "@/lib/supabase/client"
import { ENTITY_COOKIE } from "@/lib/types"
import type { VisualPresets } from "@/lib/entities/dna-schema"

export const metadata = {
  title: "Today",
}

type TodayPageProps = {
  searchParams: Promise<{ eid?: string; entityId?: string }>
}

export default async function TodayPage({ searchParams }: TodayPageProps) {
  const params = await searchParams
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()

  if (!user) {
    redirect("/login?redirect=/today")
  }

  const entities = await getAccessibleEntities(user.id)
  const cookieStore = await cookies()
  const cookieEntityId = cookieStore.get(ENTITY_COOKIE)?.value ?? null
  const requestedEntityId = params.eid ?? params.entityId ?? cookieEntityId
  const activeEntity =
    entities.find((entity) => entity.id === requestedEntityId) ??
    entities[0] ??
    null

  if (!activeEntity) {
    redirect("/studio")
  }

  if (params.eid !== activeEntity.id) {
    redirect(`/today?eid=${encodeURIComponent(activeEntity.id)}`)
  }

  const organizationId =
    activeEntity.organization_id ?? (await getActiveOrganizationId(user.id))
  const isOrgAdmin = organizationId
    ? await isCurrentUserOrgAdmin(organizationId)
    : false

  const activeEntityId = activeEntity.id

  const { data: entityRow } = await supabase
    .from("entities")
    .select(
      "id, name, industry, organization_id, website_url, brand_identity"
    )
    .eq("id", activeEntityId)
    .maybeSingle()

  const { start, end } = getLocalDayBounds()
  const [{ count: failedDispatchCountRaw }, { data: todayRowsRaw }] =
    await Promise.all([
      supabase
        .from("scheduled_posts")
        .select("id", { count: "exact", head: true })
        .eq("entity_id", activeEntityId)
        .eq("status", "failed"),
      supabase
        .from("scheduled_posts")
        .select(
          "id, platform, scheduled_time, published_at, status, caption, campaign_id, marketing_entity_id, error_message, last_error"
        )
        .eq("entity_id", activeEntityId)
        .in("status", ["scheduled", "processing", "published", "failed"])
        .gte("scheduled_time", start.toISOString())
        .lte("scheduled_time", end.toISOString())
        .order("scheduled_time", { ascending: true }),
    ])

  const failedDispatchCount = failedDispatchCountRaw ?? 0
  const dispatchCronHealth = await readDispatchCronHealth(activeEntityId)

  const deck = await fetchPendingTodayDeck({
    supabase,
    entityId: activeEntityId,
    brandName: activeEntity.name,
    industry: activeEntity.industry,
  })

  const todayRows = todayRowsRaw ?? []
  const campaignIds = [
    ...new Set(
      todayRows
        .map((row) => row.campaign_id)
        .filter((id): id is string => Boolean(id))
    ),
  ]
  const marketingIds = [
    ...new Set(
      todayRows
        .map((row) => row.marketing_entity_id)
        .filter((id): id is string => Boolean(id))
    ),
  ]

  const [{ data: campaignTitles }, { data: marketingTitles }] =
    await Promise.all([
      campaignIds.length
        ? supabase.from("campaigns").select("id, title").in("id", campaignIds)
        : Promise.resolve({ data: [] as { id: string; title: string }[] }),
      marketingIds.length
        ? supabase
            .from("marketing_entities")
            .select("id, title")
            .in("id", marketingIds)
        : Promise.resolve({ data: [] as { id: string; title: string }[] }),
    ])

  const titleByCampaign = new Map(
    (campaignTitles ?? []).map((row) => [row.id, row.title])
  )
  const titleByMarketing = new Map(
    (marketingTitles ?? []).map((row) => [row.id, row.title])
  )

  const rows: TodayPostRow[] = todayRows.map((row) => {
    const fromCampaign = row.campaign_id
      ? titleByCampaign.get(row.campaign_id)
      : null
    const fromItem = row.marketing_entity_id
      ? titleByMarketing.get(row.marketing_entity_id)
      : null
    const caption = typeof row.caption === "string" ? row.caption.trim() : ""
    return {
      id: row.id,
      platform: row.platform,
      scheduledTime: row.scheduled_time,
      publishedAt: row.published_at,
      status: row.status,
      title: fromCampaign || fromItem || caption.slice(0, 80) || "Post",
      caption,
      error: row.error_message ?? row.last_error ?? null,
    }
  })

  const isWls = isWornLabelFashionEntity({
    name: activeEntity.name,
    industry: activeEntity.industry,
  })
  const isFudi = isFudiStudioEntity({ name: activeEntity.name, industry: activeEntity.industry ?? "" })
  const storyBrandIdentity =
    entityRow?.brand_identity &&
    typeof entityRow.brand_identity === "object" &&
    !Array.isArray(entityRow.brand_identity)
      ? (entityRow.brand_identity as { visual_presets?: VisualPresets | null })
      : null
  const entityQuery = `?eid=${encodeURIComponent(activeEntityId)}`
  // Same place the sidebar's Create goes: Worn Label's template menu, else Studio.
  const createHref = isWls ? `/create${entityQuery}` : `/studio${entityQuery}&step=2`

  return (
    <StudioAppShell
      entities={entities}
      activeEntityId={activeEntityId}
      userEmail={user.email ?? null}
      isOrgAdmin={isOrgAdmin}
      organizationId={organizationId}
      mainClassName="mx-auto flex w-full max-w-[100rem] flex-col md:px-2"
      teamSlot={
        isOrgAdmin && organizationId ? (
          <TeamInviteModal
            organizationId={organizationId}
            entities={entities}
          />
        ) : null
      }
    >
      {/* One daily screen for every brand: today's draft, what needs a yes, what's gone out. */}
      <TodayDailyScreen
        entityId={activeEntityId}
        entityName={activeEntity.name}
        industry={activeEntity.industry ?? null}
        isWornLabel={isWls}
        isFudi={isFudi}
        websiteUrl={entityRow?.website_url ?? null}
        rows={rows}
        failedCount={failedDispatchCount}
        schedulerPaused={dispatchCronHealth?.stale !== false}
        deck={deck}
        liveDateLabel={formatAgendaLiveDate()}
        storyBrandIdentity={storyBrandIdentity}
        createHref={createHref}
      />
    </StudioAppShell>
  )
}
