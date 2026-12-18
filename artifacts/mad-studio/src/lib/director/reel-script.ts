/** A reel is filmed on a phone, so its draft is a script to copy, scene by scene. */
export type ReelDraft = {
  slides: Array<{ headline: string; subhead: string }>
  caption: string
  hashtags: string[]
}

export function reelScript(draft: ReelDraft): string {
  const scenes = draft.slides.map((s, n) => {
    const film = s.subhead.trim() ? `\n   Film: ${s.subhead.trim()}` : ""
    return `${n + 1}. On screen: ${s.headline.trim()}${film}`
  })
  const tags = draft.hashtags.length ? `\n\n${draft.hashtags.map((t) => `#${t}`).join(" ")}` : ""
  return `${scenes.join("\n")}\n\nCaption:\n${draft.caption.trim()}${tags}`
}
