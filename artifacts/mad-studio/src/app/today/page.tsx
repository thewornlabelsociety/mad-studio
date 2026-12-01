import { cookies, redirect } from "@/lib/next-compat"

import { TodayHeader } from "@/components/today/today-header"
import { PostingPause } from "@/components/today/posting-pause"
import { MorningDrafts } from "@/components/director/morning-drafts"
import {
  getAccessibleEntities,
  getActiveOrganizationId,
  isCurrentUserOrgAdmin,
} from "@/lib/actions"
import { StudioAppShell } from "@/components/layout/studio-app-shell"
import { TeamInviteModal } from "@/components/team/team-invite-modal"
import {
  TodayCommandDashboard,
  type ArmedTodayRow,
} from "@/components/today/today-command-dashboard"
import { parseStudioEntity } from "@/lib/campaigns/entity-dna"
import {
  formatAgendaLiveDate,
  getLocalDayBounds,
  resolveBrainDirective,
} from "@/lib/today/agenda"
import { readDispatchCronHealth } from "@/lib/cron/read-dispatch-health"
import { resolveIntakeCaptionDefaultSource } from "@/lib/inventory/intake-caption-default"
import { fetchPendingTodayDeck } from "@/lib/today/daily-queue"
import { ComingUp } from "@/components/planner/coming-up"
import { MorningStoryFeed } from "@/components/today/morning-story-feed"
import { DailyStorySet } from "@/components/today/daily-story-set"
import { ShopCalloutCard } from "@/components/today/shop-callout-card"
import { TodayAlerts, TodayFeedPost } from "@/components/today/today-feed-post"
import { TodayActionDeck } from "@/components/today/action-deck"
import { isWornLabelFashionEntity } from "@/lib/templates/wls-daily-story"
import { isFudiStudioEntity } from "@/lib/studio/fudi-tracks"
import { TodayChecklist } from "@/components/today/today-checklist"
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
      "id, name, industry, organization_id, website_url, brand_identity, audience_segments, value_propositions, conversion_goals, content_pillars, local_context"
    )
    .eq("id", activeEntityId)
    .maybeSingle()

  const entityDna = entityRow ? parseStudioEntity(entityRow) : null
  const intakeCaptionDefault = resolveIntakeCaptionDefaultSource(
    entityDna?.brand_identity ?? null
  )

  const [
    { count: unfeaturedCountRaw },
    { count: failedDispatchCountRaw },
    { data: takeawayRows },
    { data: scheduledRows },
  ] = await Promise.all([
    supabase
      .from("marketing_entities")
      .select("id", { count: "exact", head: true })
      .eq("entity_id", activeEntityId)
      .eq("status", "unfeatured"),
    supabase
      .from("scheduled_posts")
      .select("id", { count: "exact", head: true })
      .eq("entity_id", activeEntityId)
      .eq("status", "failed"),
    supabase
      .from("campaigns")
      .select("ai_takeaway")
      .eq("entity_id", activeEntityId)
      .not("ai_takeaway", "is", null)
      .order("updated_at", { ascending: false })
      .limit(1),
    (() => {
      const { start, end } = getLocalDayBounds()
      return supabase
        .from("scheduled_posts")
        .select(
          "id, platform, scheduled_time, status, caption, campaign_id, marketing_entity_id"
        )
        .eq("entity_id", activeEntityId)
        .eq("status", "scheduled")
        .gte("scheduled_time", start.toISOString())
        .lte("scheduled_time", end.toISOString())
        .order("scheduled_time", { ascending: true })
    })(),
  ])

  const unfeaturedCount = unfeaturedCountRaw ?? 0
  const failedDispatchCount = failedDispatchCountRaw ?? 0

  const dispatchCronHealth = await readDispatchCronHealth(activeEntityId)

  const deck = await fetchPendingTodayDeck({
    supabase,
    entityId: activeEntityId,
    brandName: activeEntity.name,
    industry: activeEntity.industry,
  })

  const queue = deck

  const campaignIds = [
    ...new Set(
      (scheduledRows ?? [])
        .map((row) => row.campaign_id)
        .filter((id): id is string => Boolean(id))
    ),
  ]
  const marketingIds = [
    ...new Set(
      (scheduledRows ?? [])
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

  const armedRows: ArmedTodayRow[] = (scheduledRows ?? []).map((row) => {
    const fromCampaign = row.campaign_id
      ? titleByCampaign.get(row.campaign_id)
      : null
    const fromItem = row.marketing_entity_id
      ? titleByMarketing.get(row.marketing_entity_id)
      : null
    const caption =
      typeof row.caption === "string" ? row.caption.trim().slice(0, 80) : ""
    return {
      id: row.id,
      platform: row.platform,
      scheduledTime: row.scheduled_time,
      title: fromCampaign || fromItem || caption || "Scheduled post",
      status: row.status,
    }
  })

  const brainDirective = entityDna
    ? resolveBrainDirective(
        entityDna,
        takeawayRows?.[0]?.ai_takeaway as string | undefined
      )
    : "Load Brand Brain to set seasonal focus."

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
      {isWls ? (
        // Worn Label: one line of what today is, then the posts, then the Stories.
        <div className="min-h-0 flex-1 overflow-y-auto">
          <div className="mx-auto grid w-full min-w-0 max-w-6xl grid-cols-1 gap-5 px-3 py-4 md:px-4">
            <TodayHeader
              entityId={activeEntityId}
              booked={armedRows}
              failedCount={failedDispatchCount}
              schedulerPaused={dispatchCronHealth?.stale !== false}
            />

            <section aria-labelledby="today-posts" className="grid gap-2">
              <h2 id="today-posts" className="font-typewriter text-xs font-bold tracking-widest uppercase">Posts</h2>
              {/* The creative director's posts for today, made in the brand templates. */}
              <MorningDrafts entityId={activeEntityId} designedTemplates wide />
            </section>

            <section aria-labelledby="today-stories" className="grid gap-2">
              <h2 id="today-stories" className="font-typewriter text-xs font-bold tracking-widest uppercase">Stories</h2>
              {/* The day's Story set: hours, arrivals, dot specials, sale, for Instagram and Facebook. */}
              <DailyStorySet
                entityId={activeEntityId}
                entityName={activeEntity.name}
                industry={activeEntity.industry}
                brandIdentity={storyBrandIdentity}
              />
              <details className="group border-2 border-mad-black/20 bg-mad-white">
                <summary className="cursor-pointer list-none px-3 py-2 text-sm font-semibold">
                  Post one piece on its own
                  <span className="ml-2 font-normal text-neutral-500">A single Story for any new arrival</span>
                </summary>
                <div className="border-t border-neutral-200 p-3">
                  <MorningStoryFeed
                    entityId={activeEntityId}
                    entityName={activeEntity.name}
                    industry={activeEntity.industry}
                    brandIdentity={storyBrandIdentity}
                  />
                </div>
              </details>
            </section>

            {/* A stock call-out the shop has just emailed, ready for socials. */}
            <ShopCalloutCard entityId={activeEntityId} />
            <ComingUp entityId={activeEntityId} compact />
          </div>
        </div>
      ) : (
        <>
          <div className="min-h-0 flex-1 overflow-y-auto md:hidden">
            <div className="mx-3 mt-3 flex justify-end">
              <PostingPause entityId={activeEntityId} />
            </div>
            <div className="mx-3 mt-2">
              <MorningDrafts entityId={activeEntityId} photoPosts={isFudi} />
            </div>
            <TodayChecklist
              entityId={activeEntityId}
              failedCount={failedDispatchCount}
              scheduledCount={armedRows.length}
              newDropsCount={deck.length}
              newDropsHref="#todays-deck"
              className="mx-3 mt-3"
            />
            <div id="todays-deck" className="scroll-mt-4">
            <TodayActionDeck
              entityId={activeEntityId}
              entityName={activeEntity.name}
              industry={activeEntity.industry}
              websiteUrl={entityRow?.website_url ?? null}
              liveDateLabel={formatAgendaLiveDate()}
              initialDeck={deck}
            />
            </div>
          </div>
          <div className="hidden min-h-0 flex-1 flex-col overflow-hidden px-4 py-3 md:flex">
            <TodayCommandDashboard
              entityId={activeEntityId}
              entityName={activeEntity.name}
              industry={activeEntity.industry}
              websiteUrl={entityRow?.website_url ?? null}
              liveDateLabel={formatAgendaLiveDate()}
              brainDirective={brainDirective}
              unfeaturedCount={unfeaturedCount}
              armedCount={armedRows.length}
              initialQueue={queue}
              armedRows={armedRows}
              dispatchCronHealth={dispatchCronHealth}
              failedDispatchCount={failedDispatchCount}
              intakeCaptionDefault={intakeCaptionDefault}
            />
          </div>
        </>
      )}
    </StudioAppShell>
  )
}
