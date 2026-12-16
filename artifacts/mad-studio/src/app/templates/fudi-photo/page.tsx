import { cookies, redirect } from "@/lib/next-compat"

import {
  getAccessibleEntities,
  getActiveOrganizationId,
  isCurrentUserOrgAdmin,
} from "@/lib/actions"
import { BackButton } from "@/components/layout/back-button"
import { StudioAppShell } from "@/components/layout/studio-app-shell"
import { TeamInviteModal } from "@/components/team/team-invite-modal"
import { FudiPhotoWorkspace } from "@/components/templates/fudi-photo-workspace"

/** The brand's own logo from Brand and settings, if one was uploaded. */
function brandLogoUrl(brandIdentity: unknown): string | null {
  if (!brandIdentity || typeof brandIdentity !== "object" || Array.isArray(brandIdentity)) return null
  const presets = (brandIdentity as { visual_presets?: { logo_url?: unknown } }).visual_presets
  return typeof presets?.logo_url === "string" && presets.logo_url.trim() ? presets.logo_url : null
}
import { createClient } from "@/lib/supabase/client"
import { ENTITY_COOKIE } from "@/lib/types"

export const metadata = {
  title: "FÜDI photo post",
}

type PageProps = {
  searchParams: Promise<{ eid?: string; entityId?: string }>
}

export default async function FudiPhotoPage({ searchParams }: PageProps) {
  const params = await searchParams
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()

  if (!user) {
    redirect("/login?redirect=/templates/fudi-photo")
  }

  const entities = await getAccessibleEntities(user.id)
  const cookieStore = await cookies()
  const cookieEntityId = cookieStore.get(ENTITY_COOKIE)?.value ?? null
  const requestedEntityId = params.eid ?? params.entityId ?? cookieEntityId
  const activeSummary =
    entities.find((entity) => entity.id === requestedEntityId) ??
    entities[0] ??
    null

  if (!activeSummary) {
    redirect("/studio")
  }

  if (params.eid !== activeSummary.id) {
    redirect(
      `/templates/fudi-photo?eid=${encodeURIComponent(activeSummary.id)}`
    )
  }

  const { data: entityRow } = await supabase
    .from("entities")
    .select("id, organization_id, brand_identity")
    .eq("id", activeSummary.id)
    .maybeSingle()

  const organizationId =
    entityRow?.organization_id ??
    activeSummary.organization_id ??
    (await getActiveOrganizationId(user.id))
  const isOrgAdmin = organizationId
    ? await isCurrentUserOrgAdmin(organizationId)
    : false

  return (
    <StudioAppShell
      className="bg-mad-white"
      mainClassName="mx-auto flex w-full max-w-7xl flex-col overflow-hidden px-4 py-3"
      entities={entities}
      activeEntityId={activeSummary.id}
      userEmail={user.email ?? null}
      isOrgAdmin={isOrgAdmin}
      organizationId={organizationId}
      teamSlot={
        isOrgAdmin && organizationId ? (
          <TeamInviteModal
            organizationId={organizationId}
            entities={entities}
          />
        ) : null
      }
    >
      <BackButton fallback={`/today?eid=${encodeURIComponent(activeSummary.id)}`} />
      <FudiPhotoWorkspace entityId={activeSummary.id} logoUrl={brandLogoUrl(entityRow?.brand_identity)} />
    </StudioAppShell>
  )
}
