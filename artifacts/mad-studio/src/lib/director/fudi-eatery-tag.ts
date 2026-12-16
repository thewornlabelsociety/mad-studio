/**
 * Tagging the eatery on a FÜDI post: the venue goes on its own line at the
 * end of the caption, as its Instagram handle when known ("📍 @roost") or
 * else by name ("📍 Roost Restaurant & Bar") until the handle is added.
 * Kept free of imports so it can be tested on its own.
 */

/** Any eatery line: a handle or a name after the pin. */
const PIN_LINE = /^📍\s*\S.*$/
const HANDLE_LINE = /^📍\s*@[A-Za-z0-9._]+\s*$/

/** A handle as Instagram takes it: no @, no spaces, letters, numbers, dots and underscores, 30 at most. */
export function cleanHandle(raw: string): string {
  return raw
    .trim()
    .replace(/^https?:\/\/(www\.)?instagram\.com\//i, "")
    .replace(/^@+/, "")
    .replace(/[/?#].*$/, "")
    .replace(/[^A-Za-z0-9._]/g, "")
    .slice(0, 30)
}

/** The eatery's handle already tagged in a caption, or null (a name-only pin isn't a tag). */
export function taggedEatery(caption: string): string | null {
  const line = caption.split("\n").reverse().find((row) => HANDLE_LINE.test(row.trim()))
  return line ? line.trim().replace(/^📍\s*@/, "") : null
}

/** The eatery line in a caption, handle or name, without the pin; or null. */
export function eateryPin(caption: string): string | null {
  const line = caption.split("\n").reverse().find((row) => PIN_LINE.test(row.trim()))
  return line ? line.trim().replace(/^📍\s*/, "") : null
}

function withoutPin(caption: string): string {
  return caption
    .split("\n")
    .filter((row) => !PIN_LINE.test(row.trim()))
    .join("\n")
    .replace(/\s+$/, "")
}

/**
 * The caption with its eatery line set: `@handle` when there's a handle,
 * else the eatery's `name`; taken off when both are empty.
 */
export function withEateryTag(caption: string, handle: string, name = ""): string {
  const clean = cleanHandle(handle)
  const label = clean ? `@${clean}` : name.replace(/\s+/g, " ").trim()
  const rest = withoutPin(caption)
  if (!label) return rest
  return rest ? `${rest}\n\n📍 ${label}` : `📍 ${label}`
}

/**
 * One key for an eatery whatever way FÜDI spells it, so "Roost Bar and
 * Restaurant" and "Roost Restaurant & Bar" share the handle you saved.
 */
export function eateryKey(name: string): string {
  return name
    .toLowerCase()
    .replace(/&/g, " and ")
    .split(/[^a-z0-9]+/)
    .filter((w) => w && !["and", "the", "bar", "restaurant", "cafe", "café", "eatery", "kitchen"].includes(w))
    .sort()
    .join(" ") || name.trim().toLowerCase()
}

/** Whether a caption already names this eatery (by its main word, e.g. "Roost"). */
export function captionNamesEatery(caption: string, name: string): boolean {
  const words = eateryKey(name).split(" ").filter((w) => w.length >= 3)
  const text = withoutPin(caption).toLowerCase()
  return words.length > 0 && words.some((w) => new RegExp(`\\b${w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`).test(text))
}

/** A caption from the FÜDI post's own words, for a photo picked by hand. */
export function captionFromFudi(about: string): string {
  const words = about.replace(/\s+/g, " ").trim()
  return words ? `${words}\n\nIt's on FÜDI. Link in bio.` : "It's on FÜDI. Link in bio."
}
