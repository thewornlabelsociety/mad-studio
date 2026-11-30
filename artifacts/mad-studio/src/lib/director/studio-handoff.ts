/**
 * Hands an approved creative-director draft to Studio: the pieces go in the
 * tray (via ?items=), and the slide words, caption and hashtags wait here
 * until Studio has built the tray.
 */
export type DirectorSlide = { headline: string; subhead: string; item_id: string | null }

export type DirectorStudioHandoff = {
  draftId: string
  hook: string
  caption: string
  hashtags: string[]
  slides: DirectorSlide[]
}

const key = (entityId: string) => `studio-director-draft:${entityId}`

export function writeDirectorHandoff(entityId: string, handoff: DirectorStudioHandoff): void {
  try {
    sessionStorage.setItem(key(entityId), JSON.stringify(handoff))
  } catch {
    // Storage unavailable: Studio still gets the pieces from the address.
  }
}

export function takeDirectorHandoff(entityId: string, draftId: string | null): DirectorStudioHandoff | null {
  try {
    const raw = sessionStorage.getItem(key(entityId))
    if (!raw) return null
    sessionStorage.removeItem(key(entityId))
    const parsed = JSON.parse(raw) as DirectorStudioHandoff
    if (draftId && parsed.draftId !== draftId) return null
    return parsed
  } catch {
    return null
  }
}

/** Pair each tray photo with its slide's words: by piece first, then in order. */
export function overlaysForTray<T extends { id: string; marketingEntityId?: string | null }>(
  tray: T[],
  slides: DirectorSlide[]
): Map<string, { headline: string; subhead: string }> {
  const out = new Map<string, { headline: string; subhead: string }>()
  const unused = slides.map((s, n) => ({ ...s, n }))
  for (const asset of tray) {
    const index = unused.findIndex((s) => s.item_id && s.item_id === asset.marketingEntityId)
    if (index >= 0) {
      const [slide] = unused.splice(index, 1)
      out.set(asset.id, { headline: slide.headline, subhead: slide.subhead })
    }
  }
  for (const asset of tray) {
    if (out.has(asset.id) || unused.length === 0) continue
    const index = unused.findIndex((s) => !s.item_id)
    const [slide] = unused.splice(index >= 0 ? index : 0, 1)
    out.set(asset.id, { headline: slide.headline, subhead: slide.subhead })
  }
  return out
}
