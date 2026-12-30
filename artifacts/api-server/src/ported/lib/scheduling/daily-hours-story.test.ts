import assert from "node:assert/strict"
import { describe, it } from "node:test"

import type { SupabaseClient } from "@supabase/supabase-js"

import { ensureDailyHoursStories, hoursAlreadyCovered, hoursPostTime, closuresFromNotice, readClosures } from "./daily-hours-story.ts"

const WLS = "ff62adda-3c81-421a-9c9a-e817d4169f74"
const CONTACT = {
  hours_weekday: "Tue–Wed  11:30am–3pm",
  hours_thursday: "Thu Late Night  11:30am–7pm",
  hours_friday: "Fri  11:30am–5pm",
  hours_saturday: "Sat  10am–3pm",
  hours_sunday: "Sun–Mon  Closed",
  location: "Whangārei",
}

type Post = { entity_id: string; status: string; scheduled_time: string; platform?: string; payload: Record<string, unknown> }

/** Just enough of the Supabase client for the job: entities, and scheduled_posts read and insert. */
function fakeDb(posts: Post[]) {
  const inserted: Post[] = []
  const client = {
    from(table: string) {
      if (table === "entities") {
        return {
          select: async () => ({
            data: [
              { id: WLS, name: "Worn Label Society", industry: "Fashion / Apparel", brand_identity: {} },
              { id: "fudi", name: "FÜDI", industry: "Food Tech & Hospitality", brand_identity: {} },
            ],
            error: null,
          }),
        }
      }
      const filters: Array<(row: Post) => boolean> = []
      const query = {
        select: () => query,
        eq: (column: string, value: string) => (filters.push((row) => (row as never)[column] === value), query),
        gte: (_: string, value: string) => (filters.push((row) => row.scheduled_time >= value), query),
        lt: (_: string, value: string) => {
          filters.push((row) => row.scheduled_time < value)
          const rows = [...posts, ...inserted].filter((row) => filters.every((f) => f(row)))
          return Promise.resolve({
            data: rows.map((row) => ({
              status: row.status,
              kind: row.payload.draft_kind ?? null,
              includes_hours:
                (row.payload.draft_data as Record<string, unknown> | undefined)?.includes_hours != null
                  ? String((row.payload.draft_data as Record<string, unknown>).includes_hours)
                  : null,
            })),
            error: null,
          })
        },
        insert: async (rows: Post[]) => {
          inserted.push(...rows)
          return { error: null }
        },
      }
      return query
    },
  }
  return { admin: client as unknown as SupabaseClient, inserted }
}

const deps = {
  contact: async () => CONTACT,
  render: async () => Buffer.from("png"),
  upload: async () => "https://example.test/hours.png",
}

// Wednesday 16 December 2026, 6:00am NZDT.
const WED_6AM = new Date("2026-12-15T17:00:00Z")

describe("daily hours Story", () => {
  it("books 8am on Instagram and Facebook Stories when nothing covers today", async () => {
    const { admin, inserted } = fakeDb([])
    const results = await ensureDailyHoursStories(admin, WED_6AM, deps)
    assert.deepEqual(results.map((r) => r.status), ["booked"])
    assert.equal(inserted.length, 2)
    assert.deepEqual(inserted.map((row) => row.platform).sort(), ["facebook", "instagram_story"])
    assert.equal(inserted[0].scheduled_time, "2026-12-15T19:00:00.000Z")
    assert.equal(inserted.find((row) => row.platform === "facebook")?.payload.placement, "story")
    const today = (inserted[0].payload.draft_data as { today: { hours: string; day: string } }).today
    assert.equal(today.day, "Wednesday")
    assert.equal(today.hours, "11:30am – 3pm")
  })

  it("books once: the next run sees its own booking", async () => {
    const { admin, inserted } = fakeDb([])
    await ensureDailyHoursStories(admin, WED_6AM, deps)
    const again = await ensureDailyHoursStories(admin, new Date(WED_6AM.getTime() + 60_000), deps)
    assert.deepEqual(again.map((r) => r.status), ["covered"])
    assert.equal(inserted.length, 2)
  })

  it("leaves today alone when the Story set already carries the hours", async () => {
    const { admin, inserted } = fakeDb([
      {
        entity_id: WLS,
        status: "scheduled",
        scheduled_time: "2026-12-15T19:00:00.000Z",
        payload: { draft_kind: "daily_story_set_1", draft_data: { includes_hours: true } },
      },
    ])
    const results = await ensureDailyHoursStories(admin, WED_6AM, deps)
    assert.deepEqual(results.map((r) => r.status), ["covered"])
    assert.equal(inserted.length, 0)
  })

  it("still books when the day's set left the hours out", async () => {
    const { admin } = fakeDb([
      {
        entity_id: WLS,
        status: "scheduled",
        scheduled_time: "2026-12-15T19:00:00.000Z",
        payload: { draft_kind: "daily_story_set_1", draft_data: { includes_hours: false } },
      },
    ])
    const results = await ensureDailyHoursStories(admin, WED_6AM, deps)
    assert.deepEqual(results.map((r) => r.status), ["booked"])
  })

  it("posts closed days too, saying when the shop is back", async () => {
    // Monday 21 December 2026, 6:00am NZDT.
    const { admin, inserted } = fakeDb([])
    await ensureDailyHoursStories(admin, new Date("2026-12-20T17:00:00Z"), deps)
    const today = (inserted[0].payload.draft_data as { today: { hours: string; note: string } }).today
    assert.equal(today.hours, "Closed")
    assert.equal(today.note, "Back tomorrow 11:30am – 3pm")
  })

  it("leaves public holidays for the owner", async () => {
    // Christmas Day 2026, 6:00am NZDT.
    const { admin, inserted } = fakeDb([])
    const results = await ensureDailyHoursStories(admin, new Date("2026-12-24T17:00:00Z"), deps)
    assert.equal(results[0].status, "skipped")
    assert.equal(inserted.length, 0)
  })

  it("does nothing after 2pm", async () => {
    const { admin } = fakeDb([])
    // Wednesday 16 December, 2:30pm NZDT.
    assert.deepEqual(await ensureDailyHoursStories(admin, new Date("2026-12-16T01:30:00Z"), deps), [])
  })

  it("books five minutes ahead once 8am has gone", () => {
    // 9:02am NZDT.
    assert.equal(hoursPostTime("2026-12-16", new Date("2026-12-15T20:02:00Z")).toISOString(), "2026-12-15T20:10:00.000Z")
  })

  it("counts what covers today's hours", () => {
    assert.equal(hoursAlreadyCovered([{ status: "cancelled", kind: "daily_hours_story", includes_hours: null }]), true)
    assert.equal(hoursAlreadyCovered([{ status: "cancelled", kind: "opening_hours_story", includes_hours: null }]), false)
    assert.equal(hoursAlreadyCovered([{ status: "scheduled", kind: "opening_hours_story", includes_hours: null }]), true)
    assert.equal(hoursAlreadyCovered([{ status: "scheduled", kind: "edit", includes_hours: null }]), false)
  })
})

describe("daily hours Story over the holidays", () => {
  const withClosures = (closures: unknown) => ({
    ...deps,
    contact: async () => ({ contact: CONTACT, closures: readClosures(closures) }),
  })
  const SUMMER = [
    { id: "cxmas", name: "Christmas", startsOn: "2026-12-25", endsOn: "2026-12-28", shopClosed: true, enabled: true },
    { id: "cjan", name: "Summer break", startsOn: "2027-01-01", endsOn: "2027-01-11", shopClosed: true, enabled: true },
  ]

  it("leaves Boxing Day alone when it falls on a Saturday", async () => {
    // Saturday 26 December 2026, 6:00am NZDT. The holiday is observed on Monday 28.
    const { admin, inserted } = fakeDb([])
    const results = await ensureDailyHoursStories(admin, new Date("2026-12-25T17:00:00Z"), deps)
    assert.equal(results[0].status, "skipped")
    assert.equal(inserted.length, 0)
  })

  it("leaves the day after New Year's alone on a Saturday", async () => {
    // Saturday 2 January 2027, 6:00am NZDT.
    const { admin, inserted } = fakeDb([])
    await ensureDailyHoursStories(admin, new Date("2027-01-01T17:00:00Z"), deps)
    assert.equal(inserted.length, 0)
  })

  it("posts nothing on days the admin has the shop closed", async () => {
    // Tuesday 5 January 2027, 6:00am NZDT, inside the summer break.
    const { admin, inserted } = fakeDb([])
    const results = await ensureDailyHoursStories(admin, new Date("2027-01-04T17:00:00Z"), withClosures(SUMMER))
    assert.equal(results[0].status, "skipped")
    assert.match(results[0].detail ?? "", /Summer break/)
    assert.equal(inserted.length, 0)
  })

  it("still posts open days between closures", async () => {
    // Tuesday 29 December 2026, 6:00am NZDT.
    const { admin, inserted } = fakeDb([])
    await ensureDailyHoursStories(admin, new Date("2026-12-28T17:00:00Z"), withClosures(SUMMER))
    const today = (inserted[0].payload.draft_data as { today: { kicker: string; hours: string } }).today
    assert.equal(today.kicker, "Open today")
    assert.equal(today.hours, "11:30am – 3pm")
  })

  it("a closed day before a break says the real day the shop is back", async () => {
    // Sunday 3 January 2027, 6:00am NZDT, with the break from Tuesday 5 to Saturday 9.
    const { admin, inserted } = fakeDb([])
    await ensureDailyHoursStories(
      admin,
      new Date("2027-01-02T17:00:00Z"),
      withClosures([{ name: "Summer break", startsOn: "2027-01-05", endsOn: "2027-01-09" }])
    )
    const today = (inserted[0].payload.draft_data as { today: { hours: string; note: string } }).today
    assert.equal(today.hours, "Closed")
    assert.equal(today.note, "Back Tuesday 12 January 11:30am – 3pm")
  })

  it("reads only closures that are on and shut the shop", () => {
    assert.deepEqual(
      readClosures([
        { startsOn: "2026-12-25", endsOn: "2026-12-28", name: "Christmas" },
        { startsOn: "2027-01-01", endsOn: "2027-01-11", enabled: false },
        { startsOn: "2027-02-01", endsOn: "2027-02-02", shopClosed: false },
        { startsOn: "not a date" },
        "nonsense",
      ]),
      [{ startsOn: "2026-12-25", endsOn: "2026-12-28", name: "Christmas" }]
    )
  })
})

describe("the website's holiday notice", () => {
  it("turns today's or the next closure into closed days", () => {
    const notice = {
      active: false,
      upcoming: true,
      name: "Summer break January 2027",
      startsOn: "2027-01-01",
      endsOn: "2027-01-11",
      reopensOn: "2027-01-12",
      shopClosed: true,
      onlineOpen: true,
    }
    assert.deepEqual(closuresFromNotice(notice), [{ startsOn: "2027-01-01", endsOn: "2027-01-11", name: "Summer break January 2027" }])
  })

  it("ignores a notice that's off, or one that leaves the shop open", () => {
    assert.deepEqual(closuresFromNotice({ active: false, upcoming: false }), [])
    assert.deepEqual(closuresFromNotice({ active: true, startsOn: "2027-01-01", endsOn: "2027-01-11", shopClosed: false }), [])
    assert.deepEqual(closuresFromNotice(null), [])
  })
})
