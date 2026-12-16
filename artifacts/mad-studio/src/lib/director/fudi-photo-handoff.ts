/**
 * FÜDI drafts open in the photo maker: a real photo from the feed with a short
 * line on it, and the caption. The draft is put where the maker keeps its
 * working copy, so it opens filled in.
 */
import type { DirectorDraft, DraftsResponse } from "./client"

export type FudiPhoto = {
  id: string
  title: string
  image: string
  /** The eatery's name on FÜDI. */
  place?: string | null
  /** The eatery's Instagram handle, when FÜDI holds it. */
  instagram?: string | null
  /** What the post says on FÜDI. */
  about?: string | null
}

export type FudiPhotoDraft = {
  /** Feed photos to use, first one shown first. */
  photos: FudiPhoto[]
  /** The line on the photo. */
  line: string
  /** A short where and when under it, or empty. */
  subline: string
  /** Other lines to try, from the draft's alternatives. */
  suggestions: string[]
  caption: string
  format: "post" | "story"
  themeName: string
}

export const fudiPhotoKey = (entityId: string) => `mad.fudiPhoto.${entityId}`

function fullCaption(draft: DirectorDraft): string {
  const tags = draft.hashtags.length ? `\n\n${draft.hashtags.map((t) => `#${t}`).join(" ")}` : ""
  return `${draft.caption.trim()}${tags}`
}

/** Where a FÜDI draft opens, with the photo maker pre-filled. */
export function fudiPhotoHref(entityId: string, draft: DirectorDraft, pieces: DraftsResponse["pieces"]): string {
  const photos: FudiPhoto[] = draft.item_ids
    .map((id) => ({ id, piece: pieces[id] }))
    .filter((x) => x.piece?.image)
    .map((x) => ({
      id: x.id,
      title: x.piece.title,
      image: x.piece.image as string,
      place: x.piece.place ?? null,
      instagram: x.piece.instagram ?? null,
      about: x.piece.about ?? null,
    }))
  const first = draft.slides.find((s) => s.headline.trim()) ?? draft.slides[0]
  const value: FudiPhotoDraft = {
    photos,
    line: first?.headline.trim() || draft.hook,
    subline: first?.subhead.trim() ?? "",
    suggestions: [draft.hook, ...draft.alternatives.map((a) => a.hook)].map((x) => x.trim()).filter(Boolean),
    caption: fullCaption(draft),
    format: draft.format === "story" ? "story" : "post",
    themeName: draft.theme?.name ?? draft.title,
  }
  try {
    window.localStorage.setItem(fudiPhotoKey(entityId), JSON.stringify(value))
  } catch {
    // Storage off: the maker opens empty and you pick a photo.
  }
  return `/templates/fudi-photo?eid=${encodeURIComponent(entityId)}`
}
