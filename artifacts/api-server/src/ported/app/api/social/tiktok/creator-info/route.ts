import { HttpResponse } from "@server/http-response"
import { z } from "zod"

import {
  queryTikTokCreatorInfo,
  resolveTikTokConnection,
  tiktokAppAudited,
  tiktokPostMode,
} from "@/lib/social/tiktok-publisher"
import { createClient } from "@/lib/supabase/server"

export const runtime = "nodejs"

const querySchema = z.object({
  entityId: z.string().uuid(),
})

/**
 * Creator info for the TikTok posting screen: who the post goes to, which
 * privacy levels they can pick and which interactions they've turned off.
 * Inbox mode only names the connected account: creator_info needs video.publish.
 */
export async function GET(request: Request) {
  try {
    const url = new URL(request.url)
    const parsed = querySchema.safeParse({
      entityId: url.searchParams.get("entityId"),
    })
    if (!parsed.success) {
      return HttpResponse.json({ error: "entityId is required." }, { status: 400 })
    }

    const supabase = await createClient()
    const {
      data: { user },
    } = await supabase.auth.getUser()
    if (!user) {
      return HttpResponse.json({ error: "Unauthorized" }, { status: 401 })
    }

    const { data: canAccess, error: accessError } = await supabase.rpc(
      "has_entity_access",
      {
        ent_id: parsed.data.entityId,
        allowed_roles: ["entity_manager", "creator"],
      }
    )
    if (accessError) {
      return HttpResponse.json({ error: accessError.message }, { status: 500 })
    }
    if (!canAccess) {
      return HttpResponse.json({ error: "Forbidden" }, { status: 403 })
    }

    const connection = await resolveTikTokConnection(supabase, parsed.data.entityId)
    if (!connection) {
      return HttpResponse.json(
        {
          error:
            "TikTok isn't connected for this brand (or the login has run out). Reconnect TikTok in Settings > Social.",
        },
        { status: 400 }
      )
    }

    if (tiktokPostMode() === "inbox") {
      return HttpResponse.json({
        ok: true,
        mode: "inbox",
        accountName: connection.accountName,
      })
    }

    const result = await queryTikTokCreatorInfo(connection.accessToken)
    if (!result.ok) {
      return HttpResponse.json({ error: result.error }, { status: result.status })
    }

    return HttpResponse.json({
      ok: true,
      mode: "direct",
      ...result.info,
      audited: tiktokAppAudited(),
    })
  } catch (error) {
    return HttpResponse.json(
      {
        error:
          error instanceof Error ? error.message : "Couldn't reach TikTok.",
      },
      { status: 500 }
    )
  }
}
