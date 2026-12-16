/**
 * How Mad Studio hands posts to TikTok.
 * - "inbox" (default): the post lands in the creator's TikTok inbox as a draft
 *   (scope video.upload); they finish and post it in the TikTok app.
 * - "direct": Direct Post with the posting-screen settings (scope video.publish).
 * Set TIKTOK_POST_MODE=direct to switch Direct Post back on.
 */
export type TikTokPostMode = "inbox" | "direct"

export function tiktokPostMode(): TikTokPostMode {
  return process.env.TIKTOK_POST_MODE?.trim().toLowerCase() === "direct"
    ? "direct"
    : "inbox"
}
