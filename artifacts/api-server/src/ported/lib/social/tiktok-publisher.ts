import { createAdminClient } from "@/lib/supabase/admin"
import { TIKTOK_PHOTO_MAX } from "@/lib/social/tiktok-media-guard"
import { tiktokPostMode, type TikTokPostMode } from "@/lib/social/tiktok-mode"
import { refreshTikTokConnectionIfNeeded } from "@/lib/social/tiktok-token-refresh"
import type { TikTokPostSettings, TikTokPrivacyLevel } from "@/lib/social/types"

export { tiktokPostMode, type TikTokPostMode }

type DbClient = ReturnType<typeof createAdminClient> | {
  from: ReturnType<typeof createAdminClient>["from"]
}

const TIKTOK_API = "https://open.tiktokapis.com/v2"
/** Unaudited / sandbox apps must post as private until TikTok approves the client. */
const TIKTOK_POST_PRIVACY = "SELF_ONLY" as const
export const TIKTOK_UNAUDITED_PRIVACY_ERROR =
  "Public TikTok posts open once TikTok approves Mad Studio; choose Only me for now."
export const TIKTOK_BRANDED_PRIVATE_ERROR =
  "Branded content can't be private on TikTok. Pick who can see it, or turn off Branded content."

/** Set TIKTOK_APP_AUDITED=true once TikTok has approved the app for public posts. */
export function tiktokAppAudited(): boolean {
  return process.env.TIKTOK_APP_AUDITED?.trim() === "true"
}

/** Server-side check of the posting-screen choices; returns an error or null. */
export function tiktokPostSettingsError(
  settings: TikTokPostSettings,
  audited: boolean = tiktokAppAudited()
): string | null {
  if (settings.brandedContent && settings.privacyLevel === "SELF_ONLY") {
    return TIKTOK_BRANDED_PRIVATE_ERROR
  }
  if (!audited && settings.privacyLevel !== "SELF_ONLY") {
    return TIKTOK_UNAUDITED_PRIVACY_ERROR
  }
  return null
}
const CANONICAL_SITE = "https://madstudio.nz"

/** Wrap storage URLs so TikTok pulls from verified madstudio.nz, not supabase.co. */
export function tiktokVerifiedMediaUrl(originalMediaUrl: string): string {
  try {
    const parsed = new URL(originalMediaUrl)
    if (
      parsed.hostname === "madstudio.nz" &&
      parsed.pathname.startsWith("/api/media/proxy")
    ) {
      return originalMediaUrl
    }
  } catch {
    /* invalid — still attempt wrap below */
  }

  const base = (() => {
    const raw = process.env.NEXT_PUBLIC_SITE_URL?.trim()
    if (!raw) return CANONICAL_SITE
    try {
      const url = new URL(raw)
      if (url.hostname === "madstudio.nz") return url.origin
    } catch {
      /* fall through */
    }
    return CANONICAL_SITE
  })()

  return `${base.replace(/\/$/, "")}/api/media/proxy?url=${encodeURIComponent(originalMediaUrl)}`
}

export type TikTokConnection = {
  id: string
  accountId: string
  accountName: string
  accessToken: string
}

export type TikTokPublishResult =
  | {
      ok: true
      /** "inbox": a draft waiting in the creator's TikTok inbox; no privacy level yet. */
      mode: "inbox"
      publishId: string
      mediaType: "VIDEO" | "PHOTO"
    }
  | {
      ok: true
      mode: "direct"
      publishId: string
      privacyLevel: string
      mediaType: "VIDEO" | "PHOTO"
    }
  | { ok: false; error: string; status: number }

export type TikTokCreatorInfo = {
  creatorAvatarUrl: string | null
  creatorUsername: string
  creatorNickname: string
  privacyLevelOptions: string[]
  commentDisabled: boolean
  duetDisabled: boolean
  stitchDisabled: boolean
  maxVideoPostDurationSec: number | null
}

export type TikTokCreatorInfoResult =
  | { ok: true; info: TikTokCreatorInfo }
  | { ok: false; error: string; status: number }

/** TikTok's post states from /post/publish/status/fetch/. */
export type TikTokPublishStatus =
  | "PROCESSING_UPLOAD"
  | "PROCESSING_DOWNLOAD"
  | "SEND_TO_USER_INBOX"
  | "PUBLISH_COMPLETE"
  | "FAILED"

export type TikTokPublishStatusResult =
  | { ok: true; status: TikTokPublishStatus | string; failReason: string | null }
  | { ok: false; error: string; status: number }

export type TikTokVerifyResult =
  | { ok: true; accountId: string; accountName: string; message: string }
  | { ok: false; error: string; status: number }

type TikTokEnvelope<T> = {
  data?: T
  error?: { code?: string; message?: string; log_id?: string }
}

export async function resolveTikTokConnection(
  supabase: DbClient,
  entityId: string
): Promise<TikTokConnection | null> {
  const { data } = await supabase
    .from("social_connections")
    .select(
      "id, entity_id, account_id, account_name, access_token, refresh_token, token_expires_at"
    )
    .eq("entity_id", entityId)
    .eq("platform", "tiktok")
    .eq("is_active", true)
    .order("updated_at", { ascending: false })
    .limit(1)
    .maybeSingle()

  if (!data?.access_token?.trim()) return null

  const row = {
    id: data.id,
    entity_id: data.entity_id,
    account_id: data.account_id,
    account_name: data.account_name,
    access_token: data.access_token,
    refresh_token: data.refresh_token,
    token_expires_at: data.token_expires_at,
  }
  // Prefer a live refresh when we have a refresh_token — TikTok can revoke access
  // while token_expires_at still looks valid (common after reconnect / account switch).
  const fresh = await refreshTikTokConnectionIfNeeded(createAdminClient(), row, {
    force: Boolean(data.refresh_token?.trim()),
  })
  if (!fresh.ok) {
    console.warn("[tiktok] token refresh before publish:", fresh.error)
    return null
  }

  return {
    id: data.id,
    accountId: data.account_id,
    accountName: data.account_name,
    accessToken: fresh.accessToken,
  }
}

function isVideoUrl(url: string): boolean {
  try {
    return /\.(mp4|mov|m4v|webm)$/i.test(new URL(url).pathname)
  } catch {
    return false
  }
}

async function tiktokPost<T>(
  path: string,
  accessToken: string,
  body: unknown
): Promise<{ status: number; envelope: TikTokEnvelope<T> }> {
  const response = await fetch(`${TIKTOK_API}${path}`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json; charset=UTF-8",
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(20_000),
  })
  const envelope = (await response.json().catch(() => ({}))) as TikTokEnvelope<T>
  return { status: response.status, envelope }
}

function describeError(envelope: TikTokEnvelope<unknown>, status: number): string {
  const code = envelope.error?.code
  if (code === "access_token_invalid" || code === "token_expired" || status === 401) {
    return "TikTok access token expired — reconnect TikTok under Settings → Social."
  }
  if (code === "url_ownership_unverified") {
    return "TikTok rejected the media URL: verify the media domain (URL prefix) in the TikTok developer portal."
  }
  if (code === "unaudited_client_can_only_post_to_private_accounts") {
    return "TikTok app is unaudited: posts must be private (SELF_ONLY) and the account set to private."
  }
  if (code === "scope_not_authorized") {
    return "TikTok hasn't given Mad Studio permission for this. Reconnect TikTok under Settings → Social."
  }
  if (code === "spam_risk_too_many_posts" || code === "reached_active_user_cap") {
    return "This TikTok account can't take more posts right now. Try again later."
  }
  return `TikTok ${code ?? status}: ${envelope.error?.message || "publish failed"}`
}

/** Who the post goes to and what they allow (required before showing the posting screen). */
export async function queryTikTokCreatorInfo(
  accessToken: string
): Promise<TikTokCreatorInfoResult> {
  try {
    const { status, envelope } = await tiktokPost<{
      creator_avatar_url?: string
      creator_username?: string
      creator_nickname?: string
      privacy_level_options?: string[]
      comment_disabled?: boolean
      duet_disabled?: boolean
      stitch_disabled?: boolean
      max_video_post_duration_sec?: number
    }>("/post/publish/creator_info/query/", accessToken, {})
    const code = envelope.error?.code
    const data = envelope.data
    if (status >= 400 || (code && code !== "ok") || !data) {
      return {
        ok: false,
        error: describeError(envelope, status),
        status: status === 401 ? 401 : 502,
      }
    }
    return {
      ok: true,
      info: {
        creatorAvatarUrl: data.creator_avatar_url?.trim() || null,
        creatorUsername: data.creator_username?.trim() || "",
        creatorNickname: data.creator_nickname?.trim() || "",
        privacyLevelOptions: Array.isArray(data.privacy_level_options)
          ? data.privacy_level_options.filter(
              (level): level is string => typeof level === "string"
            )
          : [],
        commentDisabled: data.comment_disabled === true,
        duetDisabled: data.duet_disabled === true,
        stitchDisabled: data.stitch_disabled === true,
        maxVideoPostDurationSec:
          typeof data.max_video_post_duration_sec === "number"
            ? data.max_video_post_duration_sec
            : null,
      },
    }
  } catch (error) {
    return {
      ok: false,
      error:
        error instanceof Error
          ? `TikTok creator info failed: ${error.message}`
          : "TikTok creator info failed.",
      status: 502,
    }
  }
}

/** Where TikTok is up to with a post or draft (download, processing, inbox, live, failed). */
export async function fetchTikTokPublishStatus(
  accessToken: string,
  publishId: string
): Promise<TikTokPublishStatusResult> {
  try {
    const { status, envelope } = await tiktokPost<{
      status?: string
      fail_reason?: string
    }>("/post/publish/status/fetch/", accessToken, { publish_id: publishId })
    const code = envelope.error?.code
    const postStatus = envelope.data?.status
    if (status >= 400 || (code && code !== "ok") || !postStatus) {
      return {
        ok: false,
        error: describeError(envelope, status),
        status: status === 401 ? 401 : 502,
      }
    }
    return {
      ok: true,
      status: postStatus,
      failReason: envelope.data?.fail_reason?.trim() || null,
    }
  } catch (error) {
    return {
      ok: false,
      error:
        error instanceof Error
          ? `TikTok status check failed: ${error.message}`
          : "TikTok status check failed.",
      status: 502,
    }
  }
}

const TIKTOK_FINAL_STATUSES = new Set([
  "PUBLISH_COMPLETE",
  "SEND_TO_USER_INBOX",
  "FAILED",
])

/**
 * Polls the post status until TikTok finishes (or the wait runs out).
 * `settled: false` means TikTok is still processing; the last status is kept.
 */
export async function waitForTikTokPublish(input: {
  accessToken: string
  publishId: string
  timeoutMs?: number
  intervalMs?: number
}): Promise<{
  settled: boolean
  status: string | null
  failReason: string | null
  lastError: string | null
}> {
  const timeoutMs = input.timeoutMs ?? 45_000
  const intervalMs = input.intervalMs ?? 5_000
  const deadline = Date.now() + timeoutMs
  let status: string | null = null
  let failReason: string | null = null
  let lastError: string | null = null

  while (Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, intervalMs))
    const result = await fetchTikTokPublishStatus(input.accessToken, input.publishId)
    if (!result.ok) {
      lastError = result.error
      continue
    }
    status = result.status
    failReason = result.failReason
    if (TIKTOK_FINAL_STATUSES.has(result.status)) {
      return { settled: true, status, failReason, lastError: null }
    }
  }
  return { settled: false, status, failReason, lastError }
}

export async function verifyTikTokConnection(input: {
  accessToken: string
  accountId: string
}): Promise<TikTokVerifyResult> {
  try {
    const response = await fetch(
      "https://open.tiktokapis.com/v2/user/info/?fields=open_id,display_name",
      {
        headers: { Authorization: `Bearer ${input.accessToken}` },
        signal: AbortSignal.timeout(12_000),
      }
    )
    const payload = (await response.json().catch(() => ({}))) as TikTokEnvelope<{
      user?: { open_id?: string; display_name?: string }
    }>
    const code = payload.error?.code
    if (response.status >= 400 || (code && code !== "ok")) {
      return {
        ok: false,
        error: describeError(payload, response.status),
        status: response.status === 401 ? 401 : 400,
      }
    }
    const user = payload.data?.user
    const openId = user?.open_id ?? input.accountId
    const displayName = user?.display_name?.trim() || "TikTok Account"
    return {
      ok: true,
      accountId: openId,
      accountName: displayName,
      message: `TikTok verified — ${displayName} (${openId.slice(0, 8)}…).`,
    }
  } catch (error) {
    return {
      ok: false,
      error:
        error instanceof Error
          ? `TikTok verify failed: ${error.message}`
          : "TikTok verify failed.",
      status: 502,
    }
  }
}

/**
 * Sends a post via the TikTok Content Posting API, pulling media from a public URL.
 * With 2+ `photoUrls` (JPEG/WEBP) it sends one photo-mode carousel instead.
 * Inbox mode (default) uploads a draft to the creator's TikTok inbox and ignores
 * the posting-screen settings; direct mode publishes with them.
 */
export async function publishToTikTok(input: {
  accessToken: string
  mediaUrl: string
  caption: string
  autoAddMusic?: boolean
  photoUrls?: string[] | null
  /** Direct mode only: posting-screen choices; absent → private with interactions on. */
  settings?: TikTokPostSettings | null
  /** Defaults to TIKTOK_POST_MODE. */
  mode?: TikTokPostMode
}): Promise<TikTokPublishResult> {
  const mode = input.mode ?? tiktokPostMode()
  const carousel =
    input.photoUrls && input.photoUrls.length >= 2
      ? input.photoUrls.slice(0, TIKTOK_PHOTO_MAX)
      : null
  const video = !carousel && isVideoUrl(input.mediaUrl)
  const mediaUrl = tiktokVerifiedMediaUrl(input.mediaUrl)
  const photoImages = carousel
    ? carousel.map(tiktokVerifiedMediaUrl)
    : [mediaUrl]
  const mediaType = video ? "VIDEO" : "PHOTO"
  const photoPostInfo = {
    title: input.caption.split("\n")[0].slice(0, 90),
    description: input.caption.slice(0, 4000),
  }
  const photoSource = {
    source: "PULL_FROM_URL",
    photo_cover_index: 0,
    photo_images: photoImages,
  }

  if (mode === "inbox") {
    // Video drafts carry no caption; the creator adds it in the TikTok app.
    const sent = await initTikTokPost(
      input.accessToken,
      video
        ? {
            path: "/post/publish/inbox/video/init/",
            body: { source_info: { source: "PULL_FROM_URL", video_url: mediaUrl } },
          }
        : {
            path: "/post/publish/content/init/",
            body: {
              post_info: photoPostInfo,
              source_info: photoSource,
              post_mode: "MEDIA_UPLOAD",
              media_type: "PHOTO",
            },
          }
    )
    return sent.ok
      ? { ok: true, mode: "inbox", publishId: sent.publishId, mediaType }
      : sent
  }

  const settings = input.settings ?? null
  if (settings) {
    const settingsError = tiktokPostSettingsError(settings)
    if (settingsError) return { ok: false, error: settingsError, status: 400 }
  }
  const privacyLevel: TikTokPrivacyLevel = settings?.privacyLevel ?? TIKTOK_POST_PRIVACY
  const disclosure = settings
    ? {
        brand_content_toggle: settings.brandedContent,
        brand_organic_toggle: settings.brandOrganic,
      }
    : {}

  const sent = await initTikTokPost(
    input.accessToken,
    video
      ? {
          path: "/post/publish/video/init/",
          body: {
            post_info: {
              title: input.caption.slice(0, 2200),
              privacy_level: privacyLevel,
              disable_comment: settings ? !settings.allowComment : false,
              disable_duet: settings ? !settings.allowDuet : false,
              disable_stitch: settings ? !settings.allowStitch : false,
              ...disclosure,
            },
            source_info: { source: "PULL_FROM_URL", video_url: mediaUrl },
          },
        }
      : {
          path: "/post/publish/content/init/",
          body: {
            post_info: {
              ...photoPostInfo,
              privacy_level: privacyLevel,
              disable_comment: settings ? !settings.allowComment : false,
              auto_add_music: input.autoAddMusic ?? false,
              ...disclosure,
            },
            source_info: photoSource,
            post_mode: "DIRECT_POST",
            media_type: "PHOTO",
          },
        }
  )
  return sent.ok
    ? { ok: true, mode: "direct", publishId: sent.publishId, privacyLevel, mediaType }
    : sent
}

/** Calls a Content Posting init endpoint and returns TikTok's publish_id. */
async function initTikTokPost(
  accessToken: string,
  request: { path: string; body: unknown }
): Promise<
  { ok: true; publishId: string } | { ok: false; error: string; status: number }
> {
  try {
    const { status, envelope } = await tiktokPost<{ publish_id?: string }>(
      request.path,
      accessToken,
      request.body
    )
    const publishId = envelope.data?.publish_id
    const code = envelope.error?.code
    if (status >= 400 || (code && code !== "ok") || !publishId) {
      return {
        ok: false,
        error: describeError(envelope, status),
        status: status === 401 ? 401 : 502,
      }
    }
    return { ok: true, publishId }
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? `TikTok request failed: ${error.message}` : "TikTok request failed.",
      status: 502,
    }
  }
}
