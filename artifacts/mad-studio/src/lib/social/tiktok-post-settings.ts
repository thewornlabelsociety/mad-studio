/**
 * TikTok posting screen (Content Sharing Guidelines): who can see the post,
 * interactions and content disclosure. Mirrors `TikTokPostSettings` in the
 * api-server's `lib/social/types.ts`, which is what gets sent and stored.
 *
 * The server's TIKTOK_POST_MODE picks how posts go: "inbox" (default) sends a
 * draft to the creator's TikTok inbox and skips this screen; "direct" uses it.
 */

export type TikTokPostMode = "inbox" | "direct"

export const TIKTOK_PRIVACY_LEVELS = [
  "PUBLIC_TO_EVERYONE",
  "MUTUAL_FOLLOW_FRIENDS",
  "FOLLOWER_OF_CREATOR",
  "SELF_ONLY",
] as const
export type TikTokPrivacyLevel = (typeof TIKTOK_PRIVACY_LEVELS)[number]

export const TIKTOK_PRIVACY_LABELS: Record<TikTokPrivacyLevel, string> = {
  PUBLIC_TO_EVERYONE: "Everyone",
  MUTUAL_FOLLOW_FRIENDS: "Friends",
  FOLLOWER_OF_CREATOR: "Followers",
  SELF_ONLY: "Only me",
}

export function isTikTokPrivacyLevel(value: string): value is TikTokPrivacyLevel {
  return (TIKTOK_PRIVACY_LEVELS as readonly string[]).includes(value)
}

/** What's sent to the server and saved on the TikTok queue row. */
export type TikTokPostSettings = {
  privacyLevel: TikTokPrivacyLevel
  allowComment: boolean
  allowDuet: boolean
  allowStitch: boolean
  brandOrganic: boolean
  brandedContent: boolean
}

/** What the screen holds while the creator is still choosing. */
export type TikTokPostDraft = {
  privacyLevel: TikTokPrivacyLevel | null
  allowComment: boolean
  allowDuet: boolean
  allowStitch: boolean
  disclose: boolean
  brandOrganic: boolean
  brandedContent: boolean
}

/** Nothing picked, everything off: the creator chooses each one. */
export const EMPTY_TIKTOK_POST_DRAFT: TikTokPostDraft = {
  privacyLevel: null,
  allowComment: false,
  allowDuet: false,
  allowStitch: false,
  disclose: false,
  brandOrganic: false,
  brandedContent: false,
}

/** GET /api/social/tiktok/creator-info in direct mode */
export type TikTokCreatorInfo = {
  creatorAvatarUrl: string | null
  creatorUsername: string
  creatorNickname: string
  privacyLevelOptions: string[]
  commentDisabled: boolean
  duetDisabled: boolean
  stitchDisabled: boolean
  maxVideoPostDurationSec: number | null
  audited: boolean
}

export type TikTokCreatorInfoState =
  | { status: "loading" }
  | { status: "error"; error: string }
  /** Direct mode: the posting screen's choices come from `info`. */
  | { status: "ready"; info: TikTokCreatorInfo }
  /** Inbox mode: posts go to this account's TikTok inbox as drafts. */
  | { status: "inbox"; accountName: string }

export const TIKTOK_MUSIC_USAGE_URL =
  "https://www.tiktok.com/legal/page/global/music-usage-confirmation/en"
export const TIKTOK_BRANDED_CONTENT_POLICY_URL =
  "https://www.tiktok.com/legal/page/global/bc-policy/en"

export const TIKTOK_NOT_AUDITED_NOTE =
  "Public posts open once TikTok approves Mad Studio."

/** TikTok's own wording for how a disclosed post gets labelled. */
export function tiktokDisclosureLabel(draft: TikTokPostDraft): string | null {
  if (!draft.disclose) return null
  if (draft.brandedContent) {
    return "Your photo/video will be labeled as 'Paid partnership'"
  }
  if (draft.brandOrganic) {
    return "Your photo/video will be labeled as 'Promotional content'"
  }
  return null
}

/** Why the TikTok post can't go yet (empty when it's good to go). */
export function tiktokPostProblems(input: {
  draft: TikTokPostDraft
  creator: TikTokCreatorInfoState
  isPhoto: boolean
  /** Seconds, when the video's length is known. */
  videoDurationSec: number | null
}): string[] {
  const { draft, creator } = input
  if (creator.status === "loading") return ["Checking your TikTok account…"]
  // Inbox drafts: who can see it and comments are set in the TikTok app.
  if (creator.status === "inbox") return []
  if (creator.status === "error") {
    return [
      /settings/i.test(creator.error)
        ? creator.error
        : `${creator.error} Try reconnecting TikTok in Settings > Social.`,
    ]
  }
  const { info } = creator
  const problems: string[] = []
  if (!draft.privacyLevel || !info.privacyLevelOptions.includes(draft.privacyLevel)) {
    problems.push("Pick who can see this TikTok post.")
  } else if (draft.brandedContent && draft.disclose && draft.privacyLevel === "SELF_ONLY") {
    problems.push("Branded content can't be private. Pick who can see it.")
  } else if (!info.audited && draft.privacyLevel !== "SELF_ONLY") {
    problems.push(`${TIKTOK_NOT_AUDITED_NOTE} Choose Only me for now.`)
  }
  if (draft.disclose && !draft.brandOrganic && !draft.brandedContent) {
    problems.push(
      "Tick Your brand or Branded content, or turn off Disclose post content."
    )
  }
  if (
    !input.isPhoto &&
    input.videoDurationSec != null &&
    info.maxVideoPostDurationSec != null &&
    input.videoDurationSec > info.maxVideoPostDurationSec
  ) {
    problems.push(
      `This video runs ${Math.ceil(input.videoDurationSec)}s, and this TikTok account takes up to ${info.maxVideoPostDurationSec}s.`
    )
  }
  return problems
}

/** The settings to send, or null while nothing's picked for privacy. */
export function tiktokPostSettingsFromDraft(
  draft: TikTokPostDraft,
  input: { info: TikTokCreatorInfo | null; isPhoto: boolean }
): TikTokPostSettings | null {
  if (!draft.privacyLevel) return null
  const info = input.info
  return {
    privacyLevel: draft.privacyLevel,
    allowComment: draft.allowComment && !info?.commentDisabled,
    allowDuet: !input.isPhoto && draft.allowDuet && !info?.duetDisabled,
    allowStitch: !input.isPhoto && draft.allowStitch && !info?.stitchDisabled,
    brandOrganic: draft.disclose && draft.brandOrganic,
    brandedContent: draft.disclose && draft.brandedContent,
  }
}
