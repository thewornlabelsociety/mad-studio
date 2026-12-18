/**
 * Starting themes and brand facts for the creative director, by kind of brand.
 * A brand gets these the first time its themes are opened or planned; after
 * that the brand's own rows are the source of truth and can be changed freely.
 */
import { isFudiStudioEntity } from "@/lib/studio/fudi-tracks"
import { isWornLabelFashionEntity } from "@/lib/templates/wls-daily-story"

export type ThemeGoal = "sell" | "talk" | "inspire"
export type ThemeFormat = "carousel" | "story" | "reel" | "single"
export type Autopilot = "auto" | "approve" | "finish"

export type ThemeSeed = {
  key: string
  name: string
  goal: ThemeGoal
  about: string
  format: ThemeFormat
  template_slug: string | null
  every_days: number
  preferred_weekdays: number[]
  preferred_hour: number | null
  autopilot: Autopilot
}

export type BrandKind = "worn_label" | "fudi" | "generic"

export function brandKindOf(entity: { name: string; industry?: string | null }): BrandKind {
  if (isWornLabelFashionEntity({ name: entity.name, industry: entity.industry ?? "" })) return "worn_label"
  if (isFudiStudioEntity({ name: entity.name, industry: entity.industry ?? "" })) return "fudi"
  return "generic"
}

const SUN = 0, MON = 1, TUE = 2, WED = 3, THU = 4, FRI = 5, SAT = 6

const t = (s: Partial<ThemeSeed> & Pick<ThemeSeed, "key" | "name" | "goal" | "about">): ThemeSeed => ({
  format: "carousel",
  template_slug: null,
  every_days: 7,
  preferred_weekdays: [],
  preferred_hour: null,
  autopilot: "approve",
  ...s,
})

const WORN_LABEL: ThemeSeed[] = [
  // Sell
  t({ key: "dot_specials", name: "Dot Specials", goal: "sell", about: "This week's dot colours and their discounts, with pieces wearing them. The template fills the pieces and prices itself.", format: "story", template_slug: "wls-specials", every_days: 7, preferred_weekdays: [TUE], preferred_hour: 8 }),
  t({ key: "designer_archive", name: "Designer archive drop", goal: "sell", about: "One hero designer piece with editorial stills and a little scarcity.", every_days: 7, preferred_weekdays: [SAT], preferred_hour: 9 }),
  t({ key: "shop_by_vibe", name: "Shop by vibe edit", goal: "sell", about: "Six pieces from one vibe, like Quiet Luxury or Street Archive.", template_slug: "wls-edit", every_days: 7, preferred_weekdays: [SAT] }),
  t({ key: "sale_rack", name: "Sale rack", goal: "sell", about: "Pieces on the $20 rack, refreshed.", format: "story", template_slug: "wls-sale-rack", every_days: 7, preferred_weekdays: [THU] }),
  // Marketplace
  t({ key: "reseller_plan", name: "Reseller plan", goal: "sell", about: "For people who sell regularly: lower commission, more listings, AI that writes listings. Sells the plan, not stock.", every_days: 14, preferred_hour: 19 }),
  t({ key: "sell_on_wls", name: "Sell on Worn Label", goal: "sell", about: "A short TikTok reel for people with clothes to sell: list free, shipping and payments handled, and grow it into a little business. Speaks to sellers, not buyers.", format: "reel", every_days: 7, preferred_weekdays: [SUN, WED], preferred_hour: 19 }),
  t({ key: "why_sell_wls", name: "Why sell on WLS", goal: "sell", about: "Shipping, payments and protection, handled. Free to list. Sells the marketplace to sellers.", format: "story", every_days: 7, preferred_hour: 20 }),
  t({ key: "seller_spotlight", name: "Seller spotlight", goal: "inspire", about: "One marketplace seller and their best pieces.", every_days: 7, preferred_weekdays: [WED], preferred_hour: 12 }),
  t({ key: "backroom", name: "Backroom for stores", goal: "sell", about: "The back office for vintage and consignment stores, synced to WLS. Sells Backroom to store owners.", every_days: 14 }),
  // Talk
  t({ key: "this_or_that", name: "This or that", goal: "talk", about: "Two pieces side by side, round by round: people comment A or B, or vote on the Story poll.", format: "carousel", template_slug: "wls-this-or-that", every_days: 7, autopilot: "finish" }),
  t({ key: "guess_the_label", name: "Guess the label", goal: "talk", about: "Fabric close-up first, the full piece, then the reveal and price on the last slide.", every_days: 14 }),
  t({ key: "wants", name: "We're searching for", goal: "talk", about: "The shop's wants list, to bring in consignors.", format: "single", template_slug: "wls-wants", every_days: 7, preferred_weekdays: [SAT], preferred_hour: 11 }),
  t({ key: "rate_the_fit", name: "Rate the fit", goal: "talk", about: "A styled look with a slider sticker.", format: "story", every_days: 14, autopilot: "finish" }),
  // Inspire
  t({ key: "trend_check", name: "Trend check", goal: "inspire", about: "A current trend, then how to get it for less on Worn Label.", every_days: 14 }),
  t({ key: "three_ways", name: "Three ways to wear", goal: "inspire", about: "One hero piece styled for three occasions.", template_slug: "wls-three-ways", every_days: 14 }),
  t({ key: "week_of_outfits", name: "A week of outfits", goal: "inspire", about: "Seven looks from current stock, one per day.", template_slug: "wls-week-outfits", every_days: 14, preferred_weekdays: [SUN] }),
  t({ key: "occasion", name: "Occasion dressing", goal: "inspire", about: "Wedding guest, races, festival, Christmas party: dressed in pre-loved pieces.", every_days: 14 }),
  t({ key: "inspo", name: "Inspo", goal: "inspire", about: "A mood and the pieces that match it.", format: "single", template_slug: "wls-inspo", every_days: 7 }),
]

const FUDI: ThemeSeed[] = [
  // Diners: reasons to open the app
  t({ key: "deal_today", name: "Today's deal", goal: "sell", about: "One current deal from the feed: its photo with a short line on it, then what, where and until when.", format: "story", every_days: 2, preferred_hour: 11 }),
  t({ key: "this_weekend", name: "What's on this weekend", goal: "inspire", about: "One event coming up from the feed: its photo with a line on it, then when and where.", format: "single", every_days: 7, preferred_weekdays: [THU], preferred_hour: 12 }),
  t({ key: "craving", name: "Craving prompt", goal: "talk", about: "A real photo from the feed with a nudge on it, like 'Afternoon drinks, anyone?' or 'Who's doing brunch?', timed to the moment.", format: "single", every_days: 2, preferred_hour: 15 }),
  t({ key: "spotted", name: "Spotted on FÜDI", goal: "talk", about: "Re-share a recent post from the feed, credit the venue, and send people to FÜDI to see more.", format: "single", every_days: 7, preferred_weekdays: [SUN], preferred_hour: 10 }),
  // Foodies: get them posting
  t({ key: "post_your_find", name: "Post your find", goal: "talk", about: "Get foodies posting: share your plate on FÜDI, and the best ones get featured in Spotted on FÜDI.", format: "single", every_days: 14, preferred_weekdays: [WED], preferred_hour: 18 }),
  // Eateries: get them on board
  t({ key: "venue_spotlight", name: "Venue spotlight", goal: "inspire", about: "One venue on FÜDI now, with its photo: shows diners where to go and other venues what they'd get. Only call it new to FÜDI if the briefing says so.", format: "single", every_days: 7, preferred_weekdays: [TUE], preferred_hour: 12 }),
  t({ key: "for_venues", name: "For venues", goal: "sell", about: "To venue owners: list on FÜDI and a deal reaches locals the same day. No prices or offers that aren't in the facts.", format: "single", every_days: 14, preferred_weekdays: [MON], preferred_hour: 9 }),
]

const GENERIC: ThemeSeed[] = [
  t({ key: "new_in", name: "What's new", goal: "sell", about: "The newest products or offers.", every_days: 7 }),
  t({ key: "offer", name: "Offer", goal: "sell", about: "A current deal or reason to buy now.", format: "story", every_days: 7 }),
  t({ key: "behind_the_scenes", name: "Behind the scenes", goal: "inspire", about: "How the business works, the people, the process.", every_days: 14 }),
  t({ key: "tips", name: "Tips", goal: "inspire", about: "Useful know-how for customers.", every_days: 14 }),
  t({ key: "ask", name: "Ask your followers", goal: "talk", about: "A poll or question for followers.", format: "story", every_days: 7, autopilot: "finish" }),
  t({ key: "customer_story", name: "Customer story", goal: "talk", about: "A customer, their words, with permission.", every_days: 14 }),
]

/**
 * Themes added after brands were first set up. A brand that already has its
 * themes gets these once, the next time its themes are read. Turn one off
 * (rather than delete it) to keep it away.
 */
export const ADDED_LATER = new Set(["sell_on_wls"])

export function defaultThemesFor(kind: BrandKind): ThemeSeed[] {
  return kind === "worn_label" ? WORN_LABEL : kind === "fudi" ? FUDI : GENERIC
}

/**
 * Facts the brain must get right, used when the brand has not written its own
 * (brand_identity.director_facts). Kept to what the brand's platform does today.
 */
export function defaultFactsFor(kind: BrandKind): string[] {
  if (kind === "worn_label") {
    return [
      "Worn Label Society is a preloved retail store in Whangārei and a NZ online marketplace for good labels: designer, vintage and NZ brands, no fast fashion.",
      "Selling on the marketplace: free for up to 20 active listings; 12% commission when it sells, plus postage taken from the sale at the courier's price. Card fees are covered by the commission.",
      "Reseller plan: NZ$39 a month incl. GST, 10% commission, 100 active listings, 7-day free trial, cancel any time. Check it is open before inviting sign-ups.",
      "Shipping is handled: when a buyer pays, WLS books a tracked courier and emails the seller the label. Payouts release 3 days after delivery; withdraw from $20.",
      "Backroom by Worn Label is back-office software for consignment and vintage stores (consignors, intake, markdowns, till, payouts, GST) that syncs stock to WLS.",
      "Weekly Dot Specials: certain dot colours are 25% or 50% off in store and online.",
      "Never claim: commission-free or first-month offers, '15% total', verified-only sellers, quality-screened or authenticity-checked items, money-back guarantees, instant alerts.",
      "Say 'found', never 'cheap'. No emojis.",
      "Never name other marketplaces or apps (Depop, Designer Wardrobe and the like) or claim anything about their fees. Make the case by what Worn Label does.",
    ]
  }
  if (kind === "fudi") {
    return [
      "FÜDI is a local hospitality social network: venues post deals and events, people find food worth leaving home for, and locals share homegrown food on the exchange.",
      "Two audiences: diners (most posts) and venues (why list on FÜDI).",
      "Only post deals and events that are current; never invent a venue, a price or a time.",
    ]
  }
  return []
}
