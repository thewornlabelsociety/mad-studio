"use client"

import { forwardRef, type CSSProperties } from "react"

import { KIT_DISPLAY, KIT_DISPLAY_SCALE, kitCaps, kitFrame, KitWordmark } from "@/components/templates/kit-type"
import type { StoryBackground } from "@/lib/brands/story-kit"
import { cn } from "@/lib/utils"

/** One side of a round: a cut-out piece and its words. */
export type ThisOrThatSide = {
  imageUrl: string | null
  designer: string
  detail: string | null
  price: string | null
}

const letterBadge = (background: StoryBackground): CSSProperties => ({
  ...kitCaps,
  display: "grid",
  placeItems: "center",
  width: "11cqw",
  height: "11cqw",
  borderRadius: "999px",
  background: background.text_color,
  color: background.color,
  fontWeight: 700,
  fontSize: "6cqw",
  lineHeight: 1,
})

function Side({
  side,
  letter,
  background,
  showPrice,
  vertical,
}: {
  side: ThisOrThatSide
  letter: "A" | "B"
  background: StoryBackground
  showPrice: boolean
  vertical: boolean
}) {
  return (
    <div
      style={{
        position: "relative",
        flex: 1,
        display: "flex",
        flexDirection: vertical ? "row" : "column",
        alignItems: "stretch",
        gap: vertical ? "3cqw" : "2.5cqw",
        minWidth: 0,
        minHeight: 0,
        padding: vertical ? "3cqw 5cqw" : "5cqw 4cqw 3cqw",
      }}
    >
      {/* The piece, kept inside its half whatever its shape. */}
      <div style={{ position: "relative", flex: vertical ? "0 0 52%" : 1, minHeight: 0, minWidth: 0 }}>
        {side.imageUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={side.imageUrl}
            alt=""
            crossOrigin="anonymous"
            style={{
              position: "absolute",
              inset: 0,
              width: "100%",
              height: "100%",
              objectFit: "contain",
              filter: "drop-shadow(0 1.2cqw 1.6cqw rgba(0,0,0,0.18))",
            }}
          />
        ) : null}
      </div>
      <div
        style={{
          textAlign: vertical ? "left" : "center",
          flex: vertical ? 1 : "0 0 auto",
          minWidth: 0,
          display: "flex",
          flexDirection: "column",
          justifyContent: "center",
        }}
      >
        <p style={{ ...kitCaps, fontWeight: 600, fontSize: "3.3cqw", letterSpacing: "0.14em", lineHeight: 1.2 }}>{side.designer}</p>
        {side.detail ? (
          <p style={{ ...kitCaps, fontSize: "2.4cqw", letterSpacing: "0.18em", marginTop: "0.8cqw", opacity: 0.75 }}>{side.detail}</p>
        ) : null}
        {showPrice && side.price ? (
          <p style={{ ...kitCaps, fontSize: "3cqw", letterSpacing: "0.1em", marginTop: "1cqw", color: background.accent_color, fontWeight: 600 }}>
            {side.price}
          </p>
        ) : null}
      </div>
      <span style={{ ...letterBadge(background), position: "absolute", top: vertical ? "3cqw" : "3.5cqw", left: "3.5cqw", zIndex: 2 }}>{letter}</span>
    </div>
  )
}

type RoundProps = {
  background: StoryBackground
  brandName: string
  a: ThisOrThatSide
  b: ThisOrThatSide
  round: number
  rounds: number
  showPrice: boolean
  /** Story: A above B, with room for the poll sticker between. */
  story?: boolean
  className?: string
}

/** A round: two pieces side by side (stacked on a Story), A or B. */
export const ThisOrThatRound = forwardRef<HTMLDivElement, RoundProps>(function ThisOrThatRound(
  { background, brandName, a, b, round, rounds, showPrice, story = false, className },
  ref
) {
  const divider = `0.4cqw solid ${background.text_color}`
  return (
    <div ref={ref} className={cn("select-none", className)} style={kitFrame(background, story ? "9 / 16" : "4 / 5")}>
      <div style={{ position: "absolute", inset: 0, display: "flex", flexDirection: "column" }}>
        <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", padding: "4.5cqw 5cqw 0" }}>
          <p style={{ ...kitCaps, fontSize: "2.6cqw", letterSpacing: "0.3em", opacity: 0.8 }}>
            {rounds > 1 ? `Round ${round} of ${rounds}` : "This or that"}
          </p>
          <KitWordmark brandName={brandName} accent={background.accent_color} size={2.6} />
        </div>
        <div
          style={{
            flex: 1,
            minHeight: 0,
            display: "grid",
            gridTemplateColumns: story ? "minmax(0,1fr)" : "minmax(0,1fr) minmax(0,1fr)",
            gridTemplateRows: story ? "minmax(0,1fr) auto minmax(0,1fr)" : "minmax(0,1fr)",
          }}
        >
          <div style={{ display: "flex", minHeight: 0, minWidth: 0 }}>
            <Side side={a} letter="A" background={background} showPrice={showPrice} vertical={story} />
          </div>
          {story ? (
            // Space for Instagram's poll sticker.
            <div style={{ display: "grid", placeItems: "center", borderTop: divider, borderBottom: divider, padding: "7cqw 0" }}>
              <p style={{ ...kitCaps, fontFamily: KIT_DISPLAY, fontWeight: 700, fontSize: `calc(7cqw * ${KIT_DISPLAY_SCALE})`, letterSpacing: "0.12em" }}>
                This <span style={{ color: background.accent_color, fontWeight: 400 }}>or</span> that
              </p>
            </div>
          ) : null}
          <div style={{ display: "flex", minHeight: 0, minWidth: 0, borderLeft: story ? undefined : divider }}>
            <Side side={b} letter="B" background={background} showPrice={showPrice} vertical={story} />
          </div>
        </div>
        {!story ? (
          <div style={{ position: "absolute", left: "50%", top: "48%", transform: "translate(-50%, -50%)", zIndex: 3 }}>
            <p
              style={{
                ...kitCaps,
                background: background.color,
                border: `0.4cqw solid ${background.text_color}`,
                borderRadius: "999px",
                padding: "1.6cqw 2.6cqw",
                fontWeight: 700,
                fontSize: "3cqw",
                letterSpacing: "0.12em",
              }}
            >
              or
            </p>
          </div>
        ) : null}
        <p style={{ ...kitCaps, textAlign: "center", fontSize: "2.5cqw", letterSpacing: "0.26em", padding: "0 5cqw 4.5cqw", opacity: 0.8 }}>
          {story ? "Vote in the poll" : "Comment A or B"}
        </p>
      </div>
    </div>
  )
})

type TitleProps = {
  background: StoryBackground
  brandName: string
  kicker: string
  headline: string
  line: string
  story?: boolean
  className?: string
}

/** The opening card: "Shall we play" / This or that. Also used for the last card. */
export const ThisOrThatTitle = forwardRef<HTMLDivElement, TitleProps>(function ThisOrThatTitle(
  { background, brandName, kicker, headline, line, story = false, className },
  ref
) {
  const words = headline.trim().split(/\s+or\s+/i)
  return (
    <div ref={ref} className={cn("select-none", className)} style={kitFrame(background, story ? "9 / 16" : "4 / 5")}>
      <div style={{ position: "absolute", inset: 0, display: "flex", flexDirection: "column", padding: "6cqw" }}>
        <div style={{ display: "flex", justifyContent: "flex-end" }}>
          <KitWordmark brandName={brandName} accent={background.accent_color} size={3} />
        </div>
        <div style={{ flex: 1, display: "grid", placeItems: "center", textAlign: "center" }}>
          <div>
            {kicker ? (
              <p style={{ ...kitCaps, fontSize: "3.2cqw", letterSpacing: "0.4em", marginBottom: "4cqw", color: background.accent_color }}>{kicker}</p>
            ) : null}
            <p style={{ ...kitCaps, fontWeight: 700, fontSize: `calc(13cqw * ${KIT_DISPLAY_SCALE})`, letterSpacing: "0.06em", lineHeight: 1 }}>
              {words.length === 2 ? (
                <>
                  {words[0]}
                  <span style={{ display: "block", fontWeight: 400, fontSize: "0.42em", letterSpacing: "0.5em", margin: "2.5cqw 0", color: background.accent_color }}>
                    or
                  </span>
                  {words[1]}
                </>
              ) : (
                headline
              )}
            </p>
            {line ? (
              <p style={{ ...kitCaps, fontSize: "2.8cqw", letterSpacing: "0.24em", marginTop: "6cqw", opacity: 0.85 }}>{line}</p>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  )
})
