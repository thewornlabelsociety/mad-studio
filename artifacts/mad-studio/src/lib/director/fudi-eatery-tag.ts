/**
 * Tagging the eatery on a FÜDI post: the venue's Instagram handle goes on
 * its own line at the end of the caption, e.g. "📍 @roost". Kept free of
 * imports so it can be tested on its own.
 */

const TAG_LINE = /^📍\s*@[A-Za-z0-9._]+\s*$/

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

/** The eatery already tagged in a caption, or null. */
export function taggedEatery(caption: string): string | null {
  const line = caption.split("\n").reverse().find((row) => TAG_LINE.test(row.trim()))
  return line ? line.trim().replace(/^📍\s*@/, "") : null
}

/** The caption with its eatery tag set to `handle`, or taken off when `handle` is empty. */
export function withEateryTag(caption: string, handle: string): string {
  const clean = cleanHandle(handle)
  const rest = caption
    .split("\n")
    .filter((row) => !TAG_LINE.test(row.trim()))
    .join("\n")
    .replace(/\s+$/, "")
  if (!clean) return rest
  return rest ? `${rest}\n\n📍 @${clean}` : `📍 @${clean}`
}
