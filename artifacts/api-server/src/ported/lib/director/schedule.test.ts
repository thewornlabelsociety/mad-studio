import assert from "node:assert/strict"
import { describe, it } from "node:test"

import { dueThemes, nzDateKey, nzLocalToUtc, nzSeason, pickSlots, upcomingKeyDates, type ScheduledTheme } from "./schedule.ts"

// Tuesday 1 December 2026, 6:00am NZDT (UTC+13).
const NOW = new Date("2026-11-30T17:00:00Z")
const daysAgo = (n: number) => new Date(NOW.getTime() - n * 86_400_000).toISOString()

const theme = (over: Partial<ScheduledTheme> & Pick<ScheduledTheme, "key" | "goal">): ScheduledTheme => ({
  id: over.key, name: over.key, every_days: 7, preferred_weekdays: [], preferred_hour: null,
  enabled: true, last_posted_at: daysAgo(3), ...over,
})

describe("creative director schedule", () => {
  it("reads NZ dates and times", () => {
    assert.equal(nzDateKey(NOW), "2026-12-01")
    assert.equal(nzLocalToUtc("2026-12-01", 19).toISOString(), "2026-12-01T06:00:00.000Z")
    assert.equal(nzLocalToUtc("2026-07-01", 19).toISOString(), "2026-07-01T07:00:00.000Z")
    assert.equal(nzSeason(NOW), "summer")
  })

  it("finds due themes, most overdue first, with a plain reason", () => {
    const due = dueThemes([
      theme({ key: "reseller", goal: "sell", every_days: 14, last_posted_at: daysAgo(21) }),
      theme({ key: "fresh", goal: "inspire", every_days: 7, last_posted_at: daysAgo(2) }),
      theme({ key: "off", goal: "talk", every_days: 0 }),
      theme({ key: "never", goal: "talk", last_posted_at: null }),
    ], NOW)
    assert.deepEqual(due.map((d) => d.theme.key), ["reseller", "never"])
    assert.equal(due[0].why, "Overdue: every 14 days, last posted 21 days ago")
    assert.equal(due[1].why, "First time: set to post every 7 days")
  })

  it("waits for a theme's set day unless it has slipped well behind", () => {
    const saturdayOnly = theme({ key: "wants", goal: "talk", preferred_weekdays: [6], last_posted_at: daysAgo(8) })
    assert.equal(dueThemes([saturdayOnly], NOW).length, 0)
    const tuesday = theme({ key: "dots", goal: "sell", preferred_weekdays: [2], last_posted_at: daysAgo(7) })
    assert.equal(dueThemes([tuesday], NOW)[0].why, "Due: every 7 days, on Tuesdays")
    const slipped = theme({ key: "wants", goal: "talk", preferred_weekdays: [6], last_posted_at: daysAgo(12) })
    assert.equal(dueThemes([slipped], NOW).length, 1)
  })

  it("keeps sell posts to one in three and never side by side", () => {
    const due = dueThemes([
      theme({ key: "s1", goal: "sell", last_posted_at: daysAgo(30) }),
      theme({ key: "s2", goal: "sell", last_posted_at: daysAgo(28) }),
      theme({ key: "s3", goal: "sell", last_posted_at: daysAgo(26) }),
      theme({ key: "t1", goal: "talk", last_posted_at: daysAgo(10) }),
      theme({ key: "i1", goal: "inspire", last_posted_at: daysAgo(9) }),
    ], NOW)
    const three = pickSlots(due, 3).map((d) => d.theme.key)
    assert.deepEqual(three, ["s1", "t1", "i1"])
    const six = pickSlots(due, 6).map((d) => d.theme.goal)
    assert.ok(!six.some((g, n) => g === "sell" && six[n + 1] === "sell"))
  })

  it("knows the NZ dates coming up", () => {
    const names = upcomingKeyDates(NOW, 31).map((d) => `${d.name} ${d.daysAway}`)
    assert.deepEqual(names, ["Christmas Day 24", "Boxing Day 25", "New Year's Eve 30", "New Year's Day 31"])
    const easterish = upcomingKeyDates(new Date("2027-03-20T00:00:00Z"), 14).map((d) => d.date)
    assert.ok(easterish.includes("2027-03-26"), "Good Friday 2027 is 26 March")
  })
})
