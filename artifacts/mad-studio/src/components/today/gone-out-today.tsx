"use client"

import { Link } from "wouter"

import {
  GONE_OUT_LABEL,
  goneOutState,
  nzTime,
  platformName,
  sortTodayRows,
  type TodayPostRow,
} from "@/lib/today/daily-screen"
import { cn } from "@/lib/utils"

/** Everything booked for today, in time order, with how each one went. */
export function GoneOutToday({
  entityId,
  rows,
  tiktokInbox,
}: {
  entityId: string
  rows: TodayPostRow[]
  tiktokInbox: boolean
}) {
  const sorted = sortTodayRows(rows)

  if (!sorted.length) {
    return (
      <p className="text-sm text-neutral-600">
        Nothing has gone out yet today.{" "}
        <Link href={`/planner?eid=${encodeURIComponent(entityId)}`} className="font-semibold underline">
          See the week
        </Link>
      </p>
    )
  }

  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[36rem] border-separate border-spacing-0 text-sm">
        <thead>
          <tr className="text-left text-xs tracking-wide text-neutral-600 uppercase">
            <th scope="col" className="w-[14%] border-b border-neutral-200 px-3 py-2 font-semibold">Time</th>
            <th scope="col" className="w-[22%] border-b border-neutral-200 px-3 py-2 font-semibold">Where</th>
            <th scope="col" className="w-[40%] border-b border-neutral-200 px-3 py-2 font-semibold">What</th>
            <th scope="col" className="w-[24%] border-b border-neutral-200 px-3 py-2 font-semibold">How it went</th>
          </tr>
        </thead>
        <tbody>
          {sorted.map((row) => {
            const state = goneOutState(row, tiktokInbox)
            return (
              <tr key={row.id}>
                <td className="border-b border-neutral-100 px-3 py-2.5 whitespace-nowrap">
                  {nzTime(row.publishedAt ?? row.scheduledTime)}
                </td>
                <td className="border-b border-neutral-100 px-3 py-2.5">{platformName(row.platform)}</td>
                <td className="border-b border-neutral-100 px-3 py-2.5">
                  <span className="line-clamp-2">{row.title}</span>
                </td>
                <td
                  className={cn(
                    "border-b border-neutral-100 px-3 py-2.5",
                    state === "posted" && "font-semibold",
                    state === "failed" && "font-semibold text-mad-vermillion",
                    (state === "booked" || state === "inbox" || state === "sending") && "text-neutral-600"
                  )}
                  title={state === "failed" && row.error ? row.error : undefined}
                >
                  {GONE_OUT_LABEL[state]}
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}
