import type { CSSProperties } from "react"

import { KIT_DISPLAY } from "@/components/templates/kit-type"

/**
 * Split a detail line into its two columns: "25–28 Dec | Closed".
 * A line without a bar splits at " - ", " – " or the first ": ".
 */
export function splitDetail(line: string): [string, string] {
  const bar = line.indexOf("|")
  if (bar >= 0) return [line.slice(0, bar).trim(), line.slice(bar + 1).trim()]
  const dash = line.match(/\s[-–—]\s/)
  if (dash?.index != null) return [line.slice(0, dash.index).trim(), line.slice(dash.index + dash[0].length).trim()]
  const colon = line.indexOf(": ")
  if (colon > 0) return [line.slice(0, colon).trim(), line.slice(colon + 2).trim()]
  return [line.trim(), ""]
}

/** Closed and similar words take the accent colour so they stand out. */
const STANDS_OUT = /\b(closed|shut|sold out|no)\b/i

/**
 * Hours, dates and prices as a two-column table: label on the left, value on
 * the right, a hairline between rows. Used by both Kit and Editorial cards.
 */
export function DetailsTable({
  lines,
  ink,
  accent,
  story,
  width = "100%",
}: {
  lines: string[]
  ink: string
  accent: string
  story: boolean
  width?: string
}) {
  const cell: CSSProperties = {
    margin: 0,
    fontFamily: KIT_DISPLAY,
    textTransform: "uppercase",
    fontWeight: 600,
    fontSize: story ? "4.2cqw" : "3cqw",
    letterSpacing: "0.14em",
    lineHeight: 1.15,
  }
  return (
    <div style={{ width, display: "grid", borderTop: `0.25cqw solid ${ink}` }}>
      {lines.map((line, index) => {
        const [left, right] = splitDetail(line)
        return (
          <div
            key={`${index}-${line}`}
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "baseline",
              gap: "3cqw",
              padding: story ? "2.4cqw 0" : "1.8cqw 0",
              borderBottom: `0.18cqw solid ${ink}`,
            }}
          >
            <p style={{ ...cell, textAlign: "left" }}>{left}</p>
            {right ? (
              <p style={{ ...cell, textAlign: "right", color: STANDS_OUT.test(right) ? accent : ink, whiteSpace: "nowrap" }}>{right}</p>
            ) : null}
          </div>
        )
      })}
    </div>
  )
}
