/**
 * Worn Label drafts open in the brand's own designed templates (the Edit, Dot
 * Specials, Sale rack and so on), not the plain Studio canvas. The draft's
 * pieces, title and caption are put where each template keeps its working
 * draft, so the template opens already filled in.
 */
import type { DirectorDraft } from "./client"

/** Themes that have their own template screen, by theme key. */
const OWN_TEMPLATE: Record<string, string> = {
  dot_specials: "wls-specials",
  sale_rack: "wls-sale-rack",
  three_ways: "wls-three-ways",
  week_of_outfits: "wls-week-outfits",
  inspo: "wls-inspo",
  wants: "wls-wants",
  this_or_that: "wls-this-or-that",
}

const KNOWN_TEMPLATES = new Set(["wls-this-or-that", "wls-specials", "wls-sale-rack", "wls-three-ways", "wls-week-outfits", "wls-inspo", "wls-wants", "wls-edit", "wls-announcement"])

/** Key the Edit template reads the draft caption from (see wls-edit-workspace). */
export const editCaptionKey = (entityId: string) => `mad.editDraft.${entityId}.directorCaption`

function readJson<T>(key: string): T | null {
  try {
    const raw = window.localStorage.getItem(key)
    return raw ? (JSON.parse(raw) as T) : null
  } catch {
    return null
  }
}

function writeJson(key: string, value: unknown): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(value))
  } catch {
    // Storage off: the template opens with its usual start.
  }
}

function fullCaption(draft: DirectorDraft): string {
  const tags = draft.hashtags.length ? `\n\n${draft.hashtags.map((t) => `#${t}`).join(" ")}` : ""
  return `${draft.caption.trim()}${tags}`
}

/** Where a Worn Label draft opens, with the template pre-filled. */
export function wlsTemplateHref(entityId: string, draft: DirectorDraft): string {
  const eid = encodeURIComponent(entityId)
  const themeKey = draft.theme?.key ?? ""
  const slug = OWN_TEMPLATE[themeKey] ?? (draft.theme?.template_slug && KNOWN_TEMPLATES.has(draft.theme.template_slug) ? draft.theme.template_slug : null)

  if (slug === "wls-three-ways" && draft.item_ids.length > 0) {
    // One hero piece; the template builds the three looks around it.
    const base = `mad.threeWays.${entityId}`
    writeJson(`${base}.hero`, draft.item_ids[0])
    writeJson(`${base}.looks`, null)
    const first = draft.slides[0]
    if (first && !first.item_id) writeJson(`${base}.cover`, { kicker: first.subhead.slice(0, 30) || "One piece", title: first.headline.slice(0, 40) })
    return `/templates/wls-three-ways?eid=${eid}`
  }

  if (slug === "wls-this-or-that") {
    // Rounds from the draft's pieces, two at a time; the template pairs its own when there are none.
    const base = `mad.thisOrThat.${entityId}`
    const ids = draft.item_ids
    const pairs: string[][] = []
    for (let i = 0; i + 1 < ids.length; i += 2) pairs.push([ids[i], ids[i + 1]])
    writeJson(`${base}.pairs`, pairs)
    writeJson(`${base}.directorCaption`, fullCaption(draft))
    return `/templates/wls-this-or-that?eid=${eid}`
  }

  // An Inspo idea is a mood and its pieces. The Inspo template needs your own
  // inspiration photo first, so an idea with pieces opens as the Edit: the
  // mood as the title card, then a card per piece, ready to post.
  const moodWithPieces = slug === "wls-inspo" && draft.item_ids.length > 0

  if (slug && slug !== "wls-edit" && slug !== "wls-announcement" && !moodWithPieces) {
    // These build themselves from this week's dots, rack or wants.
    return `/templates/${slug}?eid=${eid}`
  }

  if (draft.item_ids.length > 0) {
    // The Edit: a title card, then a designed card per piece.
    const base = `mad.editDraft.${entityId}`
    const savedTitle = readJson<Record<string, unknown>>(`${base}.title`) ?? {}
    const first = draft.slides[0]
    writeJson(`${base}.title`, {
      style: "kit",
      headlineFont: "serif",
      accent: "brush",
      align: "center",
      details: [],
      ...savedTitle,
      tag: (draft.theme?.name ?? "The edit").slice(0, 24),
      kicker: "",
      headline: (first && !first.item_id ? first.headline : draft.title).slice(0, 60),
    })
    writeJson(`${base}.slides`, draft.item_ids.map((id) => ({ kind: "piece", id })))
    // Each piece card's small label from the draft's words for it, e.g. SWIMWEAR.
    const eyebrows = readJson<Record<string, string>>(`${base}.eyebrows`) ?? {}
    for (const slide of draft.slides) {
      if (slide.item_id && slide.headline.trim() && slide.headline.length <= 24) eyebrows[slide.item_id] = slide.headline.trim()
    }
    writeJson(`${base}.eyebrows`, eyebrows)
    writeJson(editCaptionKey(entityId), fullCaption(draft))
    return `/templates/wls-edit?eid=${eid}`
  }

  // Words only: the editorial announcement card.
  const first = draft.slides[0]
  const details = draft.slides.slice(1, 5).map((s) => [s.headline, s.subhead].filter(Boolean).join(": ").slice(0, 60))
  try {
    window.sessionStorage.setItem(
      "mad.announcement.prefill",
      JSON.stringify({
        kicker: (draft.theme?.name ?? "").toUpperCase().slice(0, 30),
        headline: (first?.headline ?? draft.hook).slice(0, 60),
        script: first?.subhead?.slice(0, 40) || undefined,
        details,
        background: "charcoal",
      })
    )
  } catch {
    // opens with the usual cards
  }
  return `/templates/wls-announcement?eid=${eid}&prefill=1`
}
