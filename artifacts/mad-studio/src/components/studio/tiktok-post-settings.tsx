"use client"

import { useEffect, useState } from "react"
import { Check, Copy } from "lucide-react"
import { toast } from "sonner"

import {
  TIKTOK_NOT_AUDITED_NOTE,
  TIKTOK_PRIVACY_LABELS,
  isTikTokPrivacyLevel,
  tiktokDisclosureLabel,
  type TikTokCreatorInfo,
  type TikTokCreatorInfoState,
  type TikTokPostDraft,
  type TikTokPostMode,
} from "@/lib/social/tiktok-post-settings"
import { cn } from "@/lib/utils"

/**
 * Loads who the TikTok post goes to while `enabled`: in direct mode, what they
 * allow too; in inbox mode, just the connected account's name.
 */
export function useTikTokCreatorInfo(
  entityId: string,
  enabled: boolean
): TikTokCreatorInfoState {
  const [state, setState] = useState<TikTokCreatorInfoState>({ status: "loading" })

  useEffect(() => {
    if (!enabled) return
    let cancelled = false
    setState({ status: "loading" })
    void (async () => {
      try {
        const params = new URLSearchParams({ entityId })
        const response = await fetch(
          `/api/social/tiktok/creator-info?${params.toString()}`,
          { method: "GET", cache: "no-store" }
        )
        const payload = (await response.json().catch(() => ({}))) as Partial<
          TikTokCreatorInfo
        > & {
          ok?: boolean
          error?: string
          mode?: TikTokPostMode
          accountName?: string
        }
        if (cancelled) return
        if (!response.ok || payload.ok !== true) {
          setState({
            status: "error",
            error: payload.error || "Couldn't reach your TikTok account.",
          })
          return
        }
        if (payload.mode !== "direct") {
          setState({
            status: "inbox",
            accountName: payload.accountName?.trim() ?? "",
          })
          return
        }
        setState({
          status: "ready",
          info: {
            creatorAvatarUrl: payload.creatorAvatarUrl ?? null,
            creatorUsername: payload.creatorUsername ?? "",
            creatorNickname: payload.creatorNickname ?? "",
            privacyLevelOptions: payload.privacyLevelOptions ?? [],
            commentDisabled: payload.commentDisabled === true,
            duetDisabled: payload.duetDisabled === true,
            stitchDisabled: payload.stitchDisabled === true,
            maxVideoPostDurationSec: payload.maxVideoPostDurationSec ?? null,
            audited: payload.audited === true,
          },
        })
      } catch (error) {
        if (cancelled) return
        setState({
          status: "error",
          error:
            error instanceof Error ? error.message : "Couldn't reach your TikTok account.",
        })
      }
    })()
    return () => {
      cancelled = true
    }
  }, [entityId, enabled])

  return state
}

/** A video's length in seconds from its metadata, or null if it can't be read. */
export function useVideoDurationSec(videoUrl: string | null): number | null {
  const [duration, setDuration] = useState<number | null>(null)

  useEffect(() => {
    setDuration(null)
    if (!videoUrl || typeof document === "undefined") return
    const video = document.createElement("video")
    video.preload = "metadata"
    video.muted = true
    const onLoaded = () => {
      setDuration(Number.isFinite(video.duration) ? video.duration : null)
    }
    video.addEventListener("loadedmetadata", onLoaded, { once: true })
    video.src = videoUrl
    return () => {
      video.removeEventListener("loadedmetadata", onLoaded)
      video.removeAttribute("src")
      video.load()
    }
  }, [videoUrl])

  return duration
}

type Props = {
  creator: TikTokCreatorInfoState
  draft: TikTokPostDraft
  onChange: (draft: TikTokPostDraft) => void
  /** Photo posts have no Duet or Stitch. */
  isPhoto: boolean
  /** The card's caption, to copy into TikTok when the post goes as a draft. */
  caption: string
}

/** Copies a caption so it can be pasted into the TikTok app. */
export function CopyCaptionButton({
  caption,
  className,
}: {
  caption: string
  className?: string
}) {
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    if (!copied) return
    const timer = setTimeout(() => setCopied(false), 2000)
    return () => clearTimeout(timer)
  }, [copied])

  async function copy() {
    try {
      await navigator.clipboard.writeText(caption)
      setCopied(true)
      toast.success("Caption copied.")
    } catch {
      toast.error("Couldn't copy. Select the caption and copy it yourself.")
    }
  }

  return (
    <button
      type="button"
      onClick={() => void copy()}
      disabled={!caption.trim()}
      className={cn(
        "inline-flex items-center gap-1.5 rounded-md border border-neutral-300 bg-white px-2.5 py-1 text-xs font-medium text-neutral-800 hover:bg-neutral-50 disabled:opacity-50",
        className
      )}
    >
      {copied ? (
        <Check className="size-3.5 text-emerald-600" aria-hidden />
      ) : (
        <Copy className="size-3.5" aria-hidden />
      )}
      {copied ? "Copied" : "Copy caption"}
    </button>
  )
}

/** Inbox mode: the post goes to the creator's TikTok inbox as a draft. */
function TikTokInboxPanel({
  accountName,
  caption,
  isPhoto,
}: {
  accountName: string
  caption: string
  isPhoto: boolean
}) {
  return (
    <div className="space-y-2 rounded-lg border border-neutral-200 bg-neutral-50 p-3">
      <p className="text-xs text-neutral-700">
        {accountName ? (
          <>
            Sends to{" "}
            <span className="font-semibold text-mad-black">{accountName}</span>
            &apos;s TikTok inbox as a draft.
          </>
        ) : (
          "Sends to your TikTok inbox as a draft."
        )}
      </p>
      <p className="text-[0.7rem] text-neutral-500">
        {isPhoto
          ? "Open TikTok, tap the notification, add a sound and check the caption, then post."
          : "Open TikTok, tap the notification, add a sound and paste the caption, then post."}{" "}
        Who can see it and comments are set in TikTok.
      </p>
      <CopyCaptionButton caption={caption} />
    </div>
  )
}

function Checkbox({
  label,
  checked,
  disabled,
  onChange,
  hint,
}: {
  label: string
  checked: boolean
  disabled?: boolean
  onChange: (checked: boolean) => void
  hint?: string
}) {
  return (
    <label
      className={cn(
        "flex items-start gap-2 text-xs",
        disabled ? "cursor-not-allowed text-neutral-400" : "cursor-pointer text-neutral-800"
      )}
    >
      <input
        type="checkbox"
        className="mt-0.5 size-3.5 accent-mad-black"
        checked={checked}
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
      />
      <span>
        {label}
        {hint ? <span className="block text-[0.7rem] text-neutral-400">{hint}</span> : null}
      </span>
    </label>
  )
}

/** TikTok's posting screen for one TikTok card on Review before scheduling. */
export function TikTokPostSettingsPanel({
  creator,
  draft,
  onChange,
  isPhoto,
  caption,
}: Props) {
  if (creator.status === "inbox") {
    return (
      <TikTokInboxPanel
        accountName={creator.accountName}
        caption={caption}
        isPhoto={isPhoto}
      />
    )
  }
  // While loading, or on an error, the card's own message says what's up.
  if (creator.status !== "ready") return null

  const { info } = creator
  const set = (patch: Partial<TikTokPostDraft>) => onChange({ ...draft, ...patch })
  const brandedOn = draft.disclose && draft.brandedContent
  const disclosureLabel = tiktokDisclosureLabel(draft)
  const options = info.privacyLevelOptions.filter(isTikTokPrivacyLevel)

  return (
    <div className="space-y-3 rounded-lg border border-neutral-200 bg-neutral-50 p-3">
      <div className="flex items-center gap-2">
        {info.creatorAvatarUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={info.creatorAvatarUrl}
            alt=""
            className="size-7 shrink-0 rounded-full border border-neutral-200 object-cover"
          />
        ) : null}
        <p className="text-xs text-neutral-700">
          Posting to TikTok as{" "}
          <span className="font-semibold text-mad-black">
            {info.creatorNickname || info.creatorUsername}
          </span>
          {info.creatorUsername ? ` (@${info.creatorUsername})` : null}
        </p>
      </div>

      <label className="block space-y-1">
        <span className="text-xs font-semibold text-mad-black">Who can see this post</span>
        <select
          className="w-full rounded-md border border-neutral-300 bg-white px-2 py-1.5 text-xs"
          value={draft.privacyLevel ?? ""}
          onChange={(event) => {
            const value = event.target.value
            set({ privacyLevel: isTikTokPrivacyLevel(value) ? value : null })
          }}
        >
          <option value="" disabled>
            Choose who can see it
          </option>
          {options.map((level) => (
            <option
              key={level}
              value={level}
              disabled={
                (!info.audited && level !== "SELF_ONLY") ||
                (brandedOn && level === "SELF_ONLY")
              }
            >
              {TIKTOK_PRIVACY_LABELS[level]}
              {brandedOn && level === "SELF_ONLY"
                ? " (branded content can't be private)"
                : ""}
            </option>
          ))}
        </select>
        {!info.audited ? (
          <span className="block text-[0.7rem] text-neutral-500">{TIKTOK_NOT_AUDITED_NOTE}</span>
        ) : null}
      </label>

      <div className="space-y-1.5">
        <p className="text-xs font-semibold text-mad-black">Let people</p>
        <Checkbox
          label="Allow comments"
          checked={draft.allowComment && !info.commentDisabled}
          disabled={info.commentDisabled}
          hint={info.commentDisabled ? "Turned off in your TikTok settings." : undefined}
          onChange={(checked) => set({ allowComment: checked })}
        />
        {!isPhoto ? (
          <>
            <Checkbox
              label="Allow Duet"
              checked={draft.allowDuet && !info.duetDisabled}
              disabled={info.duetDisabled}
              hint={info.duetDisabled ? "Turned off in your TikTok settings." : undefined}
              onChange={(checked) => set({ allowDuet: checked })}
            />
            <Checkbox
              label="Allow Stitch"
              checked={draft.allowStitch && !info.stitchDisabled}
              disabled={info.stitchDisabled}
              hint={info.stitchDisabled ? "Turned off in your TikTok settings." : undefined}
              onChange={(checked) => set({ allowStitch: checked })}
            />
          </>
        ) : null}
      </div>

      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-semibold text-mad-black">Disclose post content</span>
          <button
            type="button"
            role="switch"
            aria-label="Disclose post content"
            aria-checked={draft.disclose}
            onClick={() => set({ disclose: !draft.disclose })}
            className={cn(
              "relative inline-flex h-4 w-7 shrink-0 items-center rounded-full transition-colors",
              draft.disclose ? "bg-mad-black" : "bg-neutral-300"
            )}
          >
            <span
              className={cn(
                "inline-block size-3 rounded-full bg-white transition-transform",
                draft.disclose ? "translate-x-3.5" : "translate-x-0.5"
              )}
            />
          </button>
        </div>
        <p className="text-[0.7rem] text-neutral-500">
          Turn this on if the post promotes you, a brand, a product or a service.
        </p>
        {draft.disclose ? (
          <div className="space-y-1.5 pl-1">
            <Checkbox
              label="Your brand"
              hint="You're promoting yourself or your own business."
              checked={draft.brandOrganic}
              onChange={(checked) => set({ brandOrganic: checked })}
            />
            <Checkbox
              label="Branded content"
              hint="You're promoting another brand or a third party."
              checked={draft.brandedContent}
              onChange={(checked) =>
                set({
                  brandedContent: checked,
                  // "Only me" isn't allowed for branded content.
                  privacyLevel:
                    checked && draft.privacyLevel === "SELF_ONLY" ? null : draft.privacyLevel,
                })
              }
            />
            {disclosureLabel ? (
              <p className="text-[0.7rem] text-neutral-600">{disclosureLabel}</p>
            ) : null}
          </div>
        ) : null}
      </div>

      <p className="text-[0.7rem] text-neutral-500">
        After you post, TikTok can take a few minutes to process it.
      </p>
    </div>
  )
}
