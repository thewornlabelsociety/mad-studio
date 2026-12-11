type ArrivalLike = {
  website_item_id?: string | null
  created_at?: string | null
}

const NUMERIC_ID = /^\d+$/

/**
 * Newest stock first: the day a piece first came into Studio, newest day first.
 * Within a day, Worn Label's higher number is the newer piece.
 *
 * The day comes first because Worn Label numbers its own stock and marketplace
 * sellers' listings differently (shop items are in the thousands, seller
 * listings in the hundreds), so by number alone a seller's piece listed today
 * sorted behind every shop item and never showed as new.
 */
export function compareNewestArrival(a: ArrivalLike, b: ArrivalLike): number {
  const aDay = (a.created_at ?? "").slice(0, 10)
  const bDay = (b.created_at ?? "").slice(0, 10)
  if (aDay !== bDay) return bDay.localeCompare(aDay)
  const aId = a.website_item_id?.trim() ?? ""
  const bId = b.website_item_id?.trim() ?? ""
  if (NUMERIC_ID.test(aId) && NUMERIC_ID.test(bId)) {
    const diff = Number(bId) - Number(aId)
    if (diff !== 0) return diff
  }
  return (b.created_at ?? "").localeCompare(a.created_at ?? "")
}
