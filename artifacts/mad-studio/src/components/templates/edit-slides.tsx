import { forwardRef } from "react"

import { AdjustableLayer, NO_ADJUST, type LayerAdjust } from "@/components/templates/adjustable-layer"
import { EDITORIAL_SERIF, EDITORIAL_SERIF_SCALE, EDITORIAL_SERIF_WEIGHT } from "@/components/templates/editorial-announcement"
import { kitCaps as caps, kitFrame as frame, KitWordmark as Wordmark } from "@/components/templates/kit-type"
import type { StoryBackground } from "@/lib/brands/story-kit"

export type CardAlign = "left" | "center" | "right"
/** The fabric pill's look: outlined, or filled in the accent, the text colour or cream. */
export type PillFill = "outline" | "accent" | "ink" | "cream"
export type PillShape = "round" | "soft" | "square"

/**
 * One piece of a themed edit, 4:5, laid out like a magazine page: a ruled
 * header, the cutout centred, then the eyebrow, the designer with its size
 * stacked under it, type and vibe, a short rule, and fabric and price, all
 * aligned left, centre or right. Any line given as null is left out.
 */
export const EditItemSlide = forwardRef<
  HTMLDivElement,
  {
    background: StoryBackground
    brandName: string
    /** The edit's name, small top left, e.g. RACE DAY READY. */
    editLabel: string
    /** Small line above the designer, e.g. NO. 01 or THE HAT. */
    eyebrow?: string | null
    /** A heading over the piece, under the header rule, e.g. the vibe. */
    heading?: string | null
    /** The title page's style: editorial sets the designer in the tall serif. */
    editorial?: boolean
    /** Where the words sit under the piece. */
    align?: CardAlign
    imageUrl: string | null
    designer: string | null
    /** The kind of piece, e.g. FORMAL DRESS. */
    categoryLabel?: string | null
    vibeLabel?: string | null
    sizeLabel: string | null
    /** e.g. LINEN: a pill on its own row above the words. */
    fabricLabel?: string | null
    /** The pill lines up on its own, apart from the words. */
    pillAlign?: CardAlign
    pillFill?: PillFill
    pillShape?: PillShape
    priceLabel: string | null
    /** Marked down: the old price, struck through before the new one. */
    wasLabel?: string | null
    /** 9:16 for Stories; 4:5 for the feed. */
    story?: boolean
    /** Hand placement of the cutout. */
    subject?: LayerAdjust
    /** Given, the cutout can be dragged, resized and tilted. */
    onSubjectChange?: (next: LayerAdjust) => void
    subjectSelected?: boolean
    onSubjectSelect?: (selected: boolean) => void
    /** Stories: a dashed link-sticker zone, never baked into the export. */
    showLinkGuide?: boolean
    /** A sale dot top right, e.g. 25% OFF, tilted like a swing tag. */
    percentOff?: number | null
    /** A dot special's tag colour for that dot; the accent otherwise. */
    dotColour?: { hex: string; text: string } | null
    /** False leaves the brand wordmark off the top right. */
    showWordmark?: boolean
    /** A word dot top right, e.g. NEW IN, where no % off dot sits. */
    badgeLabel?: string | null
    /** Words top right in place of the brand wordmark, e.g. INSTORE AND ONLINE. */
    cornerLabel?: string | null
    className?: string
  }
>(function EditItemSlide(
  { background, brandName, editLabel, eyebrow = null, heading = null, editorial = false, align = "center", imageUrl, designer, categoryLabel = null, vibeLabel = null, sizeLabel, fabricLabel = null, pillAlign = "right", pillFill = "outline", pillShape = "round", priceLabel, wasLabel = null, story = false, subject = NO_ADJUST, onSubjectChange, subjectSelected = false, onSubjectSelect, showLinkGuide = false, percentOff = null, dotColour = null, showWordmark = true, badgeLabel = null, cornerLabel = null, className },
  ref
) {
  const ink = background.text_color
  const accent = background.accent_color
  const pillColours: Record<PillFill, { background: string; color: string; borderColor: string }> = {
    outline: { background: "transparent", color: ink, borderColor: ink },
    accent: { background: accent, color: background.color, borderColor: accent },
    ink: { background: ink, color: background.color, borderColor: ink },
    cream: { background: "#F4F1EA", color: "#1A1A1A", borderColor: "#F4F1EA" },
  }
  const pill = {
    ...caps,
    ...pillColours[pillFill],
    fontWeight: 600,
    fontSize: "2.6cqw",
    letterSpacing: "0.22em",
    padding: "1cqw 2.4cqw 0.7cqw",
    borderWidth: "0.3cqw",
    borderStyle: "solid",
    borderRadius: pillShape === "round" ? 999 : pillShape === "soft" ? "1.2cqw" : 0,
  }
  // The designer fits one line where it can, stepping down for long names.
  const name = designer?.trim() ?? ""
  const designerSize = Math.min(editorial ? 6 : 4.8, 84 / Math.max(name.length * (editorial ? 0.62 : 0.72), 1))
  const meta = [categoryLabel, vibeLabel].map((part) => part?.trim()).filter(Boolean).join(" · ")
  const hasLine = Boolean(priceLabel)
  const toFlex = (side: CardAlign) => (side === "left" ? "flex-start" : side === "right" ? "flex-end" : "center")
  const flexAlign = toFlex(align)
  // Stories keep clear of Instagram's top bar and the reply box at the bottom.
  const top = story ? 13 : 6
  const badgeWords = badgeLabel?.trim() ? badgeLabel.trim().split(/\s+/) : []
  return (
    <div
      ref={ref}
      className={className}
      style={frame(background, story ? "9 / 16" : "4 / 5")}
      onPointerDown={onSubjectChange ? () => onSubjectSelect?.(false) : undefined}
    >
      <div style={{ position: "absolute", left: "7cqw", right: "7cqw", top: `${top}cqw` }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end", gap: "4cqw" }}>
          <p style={{ ...caps, fontSize: "2.4cqw", letterSpacing: "0.34em", lineHeight: 1.4, color: accent }}>{editLabel}</p>
          {cornerLabel?.trim() ? (
            <p style={{ ...caps, fontWeight: 600, fontSize: "2.4cqw", letterSpacing: "0.28em", lineHeight: 1.4, textAlign: "right" }}>
              {cornerLabel.trim()}
            </p>
          ) : showWordmark ? (
            <Wordmark brandName={brandName} accent={accent} size={2.6} />
          ) : null}
        </div>
        <span style={{ display: "block", height: "0.25cqw", background: ink, opacity: 0.5, marginTop: "2.4cqw" }} />
        {heading?.trim() ? (
          <p
            style={{
              ...caps,
              fontWeight: 600,
              fontSize: "3.6cqw",
              letterSpacing: "0.32em",
              lineHeight: 1.3,
              color: accent,
              textAlign: align,
              marginTop: "4cqw",
              // Sits a touch left so it reads as centred over the item, and follows
              // the item when it is dragged sideways (the item area is 76cqw wide).
              transform: `translateX(${(subject.dx * 0.76 - (align === "center" ? 1.2 : 0)).toFixed(2)}cqw)`,
            }}
          >
            {heading.trim()}
          </p>
        ) : null}
        {/* The fabric pill sits under the header, top right unless moved. */}
        {fabricLabel ? (
          <div style={{ display: "flex", justifyContent: toFlex(pillAlign), marginTop: "3cqw" }}>
            <p style={pill}>{fabricLabel}</p>
          </div>
        ) : null}
      </div>

      {!(percentOff && percentOff > 0) && badgeWords.length ? (
        <div
          style={{
            ...caps,
            position: "absolute",
            zIndex: 2,
            right: "7cqw",
            top: story ? "21%" : "20%",
            width: story ? "17cqw" : "18cqw",
            height: story ? "17cqw" : "18cqw",
            borderRadius: "50%",
            background: dotColour?.hex ?? accent,
            color: dotColour?.text ?? background.color,
            display: "grid",
            placeItems: "center",
            textAlign: "center",
            fontWeight: 700,
            // Long words step down so they stay inside the dot.
            fontSize: `${Math.min(3.4, 13 / Math.max(...badgeWords.map((word) => word.length), 1)).toFixed(2)}cqw`,
            letterSpacing: "0.12em",
            lineHeight: 1.05,
            transform: "rotate(-10deg)",
          }}
        >
          <span>
            {badgeWords.map((word, i) => (
              <span key={i} style={{ display: "block" }}>
                {word}
              </span>
            ))}
          </span>
        </div>
      ) : null}

      {percentOff && percentOff > 0 ? (
        <div
          style={{
            ...caps,
            position: "absolute",
            zIndex: 2,
            right: "7cqw",
            top: story ? "21%" : "20%",
            width: story ? "17cqw" : "18cqw",
            height: story ? "17cqw" : "18cqw",
            borderRadius: "50%",
            background: dotColour?.hex ?? accent,
            color: dotColour?.text ?? background.color,
            // A dot the same colour as the card needs a ring to show.
            boxShadow:
              dotColour && dotColour.hex.toLowerCase() === background.color.toLowerCase()
                ? `0 0 0 0.6cqw ${background.color}, 0 0 0 0.9cqw ${ink}`
                : undefined,
            display: "grid",
            placeItems: "center",
            textAlign: "center",
            fontWeight: 700,
            fontSize: story ? "4.6cqw" : "4.8cqw",
            lineHeight: 0.95,
            transform: "rotate(-10deg)",
          }}
        >
          <span>
            {percentOff}%
            <span style={{ display: "block", fontSize: "2.8cqw", letterSpacing: "0.16em" }}>off</span>
          </span>
        </div>
      ) : null}

      <div style={{ position: "absolute", left: "12cqw", right: "12cqw", top: story ? "22%" : "21%", bottom: story ? "30%" : "35%" }}>
        {imageUrl ? (
          <AdjustableLayer
            base={{ left: 0, top: 0, width: 100, height: 100 }}
            adjust={subject}
            zIndex={1}
            editable={Boolean(onSubjectChange)}
            selected={subjectSelected}
            label="Item"
            onSelect={() => onSubjectSelect?.(true)}
            onChange={onSubjectChange}
          >
            {/* Keyed so a new item never shows the last one's photo while it loads. */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              key={imageUrl}
              src={imageUrl}
              alt=""
              crossOrigin="anonymous"
              draggable={false}
              style={{
                width: "100%",
                height: "100%",
                objectFit: "contain",
                pointerEvents: "none",
                filter: "drop-shadow(0 3cqw 3cqw rgba(0,0,0,0.28))",
              }}
            />
          </AdjustableLayer>
        ) : null}
      </div>

      <div
        style={{
          position: "absolute",
          left: "7cqw",
          right: "7cqw",
          bottom: story ? "22cqw" : "7cqw",
          display: "flex",
          flexDirection: "column",
          alignItems: flexAlign,
          textAlign: align,
          gap: "2.4cqw",
        }}
      >
        {eyebrow?.trim() ? (
          <p style={{ ...caps, fontSize: "2.2cqw", letterSpacing: "0.34em", color: accent }}>{eyebrow.trim()}</p>
        ) : null}
        {/* Brand with its size stacked under it, no pill. */}
        {name || sizeLabel ? (
          <div style={{ display: "flex", flexDirection: "column", alignItems: flexAlign, gap: "1.2cqw" }}>
            {name ? (
              <p
                style={
                  editorial
                    ? { margin: 0, fontFamily: EDITORIAL_SERIF, textTransform: "uppercase", fontWeight: EDITORIAL_SERIF_WEIGHT, fontSize: `calc(${designerSize}cqw * ${EDITORIAL_SERIF_SCALE})`, letterSpacing: "0.04em", lineHeight: 1.05 }
                    : { ...caps, fontWeight: 600, fontSize: `${designerSize}cqw`, letterSpacing: "0.16em", lineHeight: 1.1 }
                }
              >
                {name}
              </p>
            ) : null}
            {sizeLabel ? (
              <p style={{ ...caps, fontSize: "2.5cqw", letterSpacing: "0.3em" }}>{sizeLabel}</p>
            ) : null}
          </div>
        ) : null}
        {meta ? (
          <p style={{ ...caps, fontSize: "2.3cqw", letterSpacing: "0.26em", opacity: 0.85 }}>{meta}</p>
        ) : null}
        {hasLine ? <span style={{ display: "block", width: "10cqw", height: "0.25cqw", background: accent }} /> : null}
        <div style={{ display: "flex", alignItems: "center", justifyContent: flexAlign, gap: "2.4cqw", flexWrap: "wrap" }}>
          {wasLabel ? (
            <p style={{ ...caps, fontSize: "3cqw", letterSpacing: "0.14em", textDecoration: "line-through", opacity: 0.6 }}>{wasLabel}</p>
          ) : null}
          {priceLabel ? (
            <p style={{ ...caps, fontWeight: 600, fontSize: "4.2cqw", letterSpacing: "0.12em", color: accent }}>{priceLabel}</p>
          ) : null}
        </div>
      </div>

      {story && showLinkGuide ? (
        <div
          data-export-ignore="true"
          style={{
            ...caps,
            position: "absolute",
            left: "19%",
            right: "19%",
            bottom: "7cqw",
            padding: "3cqw 0 2.6cqw",
            border: `0.4cqw dashed ${ink}`,
            borderRadius: "3cqw",
            opacity: 0.5,
            textAlign: "center",
            fontSize: "3cqw",
            letterSpacing: "0.2em",
          }}
        >
          Link sticker
        </div>
      ) : null}
    </div>
  )
})

/** A full-bleed photo between the pieces: a styled look or mood shot, the wordmark in the corner. */
export const EditPhotoSlide = forwardRef<
  HTMLDivElement,
  {
    background: StoryBackground
    brandName: string
    /** Same-origin photo. */
    photoUrl: string
    /** Words over the photo, e.g. SHORTS, and a smaller line under it. */
    headline?: string
    line?: string
    /** 9:16 for Stories; 4:5 for the feed. */
    story?: boolean
    className?: string
  }
>(function EditPhotoSlide({ background, brandName, photoUrl, headline = "", line = "", story = false, className }, ref) {
  const hasWords = Boolean(headline.trim() || line.trim())
  return (
    <div ref={ref} className={className} style={{ ...frame(background, story ? "9 / 16" : "4 / 5"), isolation: "isolate" }}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={photoUrl}
        alt=""
        crossOrigin="anonymous"
        draggable={false}
        style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "cover", zIndex: -1 }}
      />
      {/* A soft shade behind the wordmark so it reads on any photo. */}
      <div style={{ position: "absolute", inset: "0 0 auto", height: "26%", background: "linear-gradient(rgba(0,0,0,0.38), rgba(0,0,0,0))" }} />
      <div style={{ position: "absolute", top: "6cqw", right: "6cqw", color: "#FFFFFF" }}>
        <Wordmark brandName={brandName} accent="#F1EADB" size={story ? 5 : 3.4} />
      </div>
      {hasWords ? (
        <>
          {/* A shade from the bottom so the words read on any photo. */}
          <div style={{ position: "absolute", inset: "auto 0 0", height: "48%", background: "linear-gradient(rgba(0,0,0,0), rgba(0,0,0,0.55))" }} />
          <div style={{ position: "absolute", left: "7cqw", right: "7cqw", bottom: story ? "16cqw" : "8cqw", color: "#FFFFFF", textAlign: "center" }}>
            {headline.trim() ? (
              <p style={{ ...caps, fontWeight: 700, fontSize: `${story ? 13 : 11}cqw`, letterSpacing: "0.08em", lineHeight: 1 }}>{headline}</p>
            ) : null}
            {line.trim() ? (
              <p style={{ ...caps, fontSize: `${story ? 3.6 : 3}cqw`, letterSpacing: "0.26em", marginTop: "3cqw", color: "#F1EADB" }}>{line}</p>
            ) : null}
          </div>
        </>
      ) : null}
    </div>
  )
})
