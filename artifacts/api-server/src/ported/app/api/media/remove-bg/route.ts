import { HttpResponse } from "@server/http-response"
import { z } from "zod"

import { createClient } from "@/lib/supabase/server"
import { resolveRemoveBgSourceUrl } from "@/lib/media/resolve-remove-bg-source"
import { fetchPublicImage, LARGE_IMAGE_MAX_BYTES } from "@/lib/media/safe-image-fetch"

export const runtime = "nodejs"
export const maxDuration = 60

const bodySchema = z.object({
  /** Absolute HTTPS or same-origin `/api/media/image-proxy?url=…` from Studio tray. */
  imageUrl: z.string().min(1),
  entityId: z.string().uuid(),
  /** Optional marketing entity id for path namespacing */
  itemId: z.string().uuid().optional().nullable(),
})

/**
 * Drop near-white / studio-backdrop pixels to transparent.
 * Works well for flat white product photography without an external rembg key.
 */
async function loadSharp() {
  try {
    return (await import("sharp")).default
  } catch (error) {
    throw new Error(
      `Image processor unavailable on server (${error instanceof Error ? error.message : "sharp failed to load"}).`
    )
  }
}

/**
 * True when the photo already has a see-through background (a cutout made in
 * Photoroom or similar): enough fully clear pixels that it's not just a stray
 * transparent edge.
 */
async function isAlreadyCutout(input: Buffer): Promise<boolean> {
  const sharp = await loadSharp()
  const meta = await sharp(input).metadata()
  if (!meta.hasAlpha) return false
  const { data, info } = await sharp(input)
    .ensureAlpha()
    .resize(64, 64, { fit: "fill" })
    .raw()
    .toBuffer({ resolveWithObject: true })
  let clear = 0
  for (let i = 3; i < data.length; i += info.channels) if (data[i] < 16) clear++
  return clear / (info.width * info.height) >= 0.08
}

/** Longest side of a finished cutout: plenty for a 1080px Story, without 20 MB files. */
const CUTOUT_MAX_SIDE = 2000

/**
 * The photo the right way up (phone photos are often stored sideways with an
 * orientation tag that image tools ignore), and no bigger than needed.
 */
async function uprightPhoto(input: Buffer): Promise<Buffer> {
  const sharp = await loadSharp()
  return sharp(input)
    .rotate()
    .resize({ width: CUTOUT_MAX_SIDE, height: CUTOUT_MAX_SIDE, fit: "inside", withoutEnlargement: true })
    .png()
    .toBuffer()
}

/** A cutout, right way up and no bigger than needed, as PNG. */
async function finishCutout(input: Buffer): Promise<Buffer> {
  const sharp = await loadSharp()
  return sharp(input)
    .rotate()
    .resize({ width: CUTOUT_MAX_SIDE, height: CUTOUT_MAX_SIDE, fit: "inside", withoutEnlargement: true })
    .png()
    .toBuffer()
}

/**
 * The same background removal Worn Label uses for seller covers: a model that
 * runs on this server, no account or credits needed. Takes a few seconds.
 */
async function removeBackgroundLocally(upright: Buffer): Promise<Buffer> {
  const { removeBackground } = await import("@imgly/background-removal-node")
  const result = await (removeBackground as (src: Blob) => Promise<Blob>)(new Blob([new Uint8Array(upright)], { type: "image/png" }))
  return Buffer.from(await result.arrayBuffer())
}

async function removeNearWhiteBackground(input: Buffer): Promise<Buffer> {
  const sharp = await loadSharp()
  const { data, info } = await sharp(input)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true })

  const pixels = Buffer.from(data)
  const channels = info.channels
  const threshold = 248
  const softness = 18

  for (let i = 0; i < pixels.length; i += channels) {
    const r = pixels[i]
    const g = pixels[i + 1]
    const b = pixels[i + 2]
    const min = Math.min(r, g, b)
    const max = Math.max(r, g, b)
    const chroma = max - min

    // Near-white + low chroma → treat as studio backdrop
    if (min >= threshold - softness && chroma <= 18) {
      const whiteness = (r + g + b) / 3
      const alpha =
        whiteness >= threshold
          ? 0
          : Math.round(
              255 * (1 - (whiteness - (threshold - softness)) / softness)
            )
      pixels[i + 3] = Math.max(0, Math.min(255, alpha))
    }
  }

  return sharp(pixels, {
    raw: {
      width: info.width,
      height: info.height,
      channels: 4,
    },
  })
    .png()
    .toBuffer()
}

export async function POST(request: Request) {
  try {
    const supabase = await createClient()
    const {
      data: { user },
    } = await supabase.auth.getUser()

    if (!user) {
      return HttpResponse.json({ error: "Unauthorized" }, { status: 401 })
    }

    const raw = await request.json()
    const parsed = bodySchema.safeParse(raw)
    if (!parsed.success) {
      return HttpResponse.json(
        { error: "imageUrl and entityId are required." },
        { status: 400 }
      )
    }

    const { imageUrl, entityId, itemId } = parsed.data

    let fetchUrl: string
    try {
      fetchUrl = resolveRemoveBgSourceUrl(imageUrl)
    } catch (error) {
      return HttpResponse.json(
        {
          error:
            error instanceof Error
              ? error.message
              : "Invalid image URL for cutout.",
        },
        { status: 400 }
      )
    }

    const { data: canEdit, error: accessError } = await supabase.rpc(
      "has_entity_access",
      {
        ent_id: entityId,
        allowed_roles: ["entity_manager", "creator"],
      }
    )
    if (accessError || !canEdit) {
      return HttpResponse.json({ error: "Forbidden" }, { status: 403 })
    }

    const cloudName = process.env.CLOUDINARY_CLOUD_NAME?.trim()
    const cloudKey = process.env.CLOUDINARY_API_KEY?.trim()
    const cloudSecret = process.env.CLOUDINARY_API_SECRET?.trim()

    // Already cut out (e.g. Photoroom PNGs on the shop): use it as it is,
    // with no Cloudinary credit spent and no white parts of the garment lost.
    const source = await fetchPublicImage(fetchUrl, {}, { maxBytes: LARGE_IMAGE_MAX_BYTES })
    if (await isAlreadyCutout(source.bytes)) {
      return HttpResponse.json({ transparentUrl: fetchUrl, mode: "already_transparent" })
    }

    // Right way up first: every way of cutting out below works on the upright photo.
    const upright = await uprightPhoto(source.bytes)
    let pngBuffer: Buffer | null = null
    let mode: "cloudinary" | "local_model" | "sharp_threshold" = "sharp_threshold"

    if (cloudName && cloudKey && cloudSecret) {
      try {
        const auth = Buffer.from(`${cloudKey}:${cloudSecret}`).toString("base64")
        const delivery = `https://res.cloudinary.com/${cloudName}/image/fetch/e_background_removal/${encodeURIComponent(fetchUrl)}`
        const deliveryRes = await fetch(delivery, {
          headers: { Authorization: `Basic ${auth}` },
        })
        if (!deliveryRes.ok) {
          throw new Error(`Cloudinary ${deliveryRes.status}`)
        }
        pngBuffer = await finishCutout(Buffer.from(await deliveryRes.arrayBuffer()))
        mode = "cloudinary"
      } catch (error) {
        console.warn("[remove-bg] Cloudinary failed, trying the local model:", error)
      }
    }
    if (!pngBuffer) {
      try {
        pngBuffer = await finishCutout(await removeBackgroundLocally(upright))
        mode = "local_model"
      } catch (error) {
        // Last resort: only clears a plain white backdrop.
        console.warn("[remove-bg] local model failed, falling back to the white-backdrop cut:", error)
        pngBuffer = await removeNearWhiteBackground(upright)
      }
    }

    // The white-backdrop cut (and now and then a model) can leave a busy photo
    // as it was. Don't save that or call it a cutout: say it failed, so the app
    // can try in the browser instead of showing the photo with its background.
    if (!(await isAlreadyCutout(pngBuffer))) {
      console.warn(`[remove-bg] ${mode} left the background in place for ${fetchUrl}`)
      return HttpResponse.json(
        { error: "Couldn't cut this photo out on the server.", mode },
        { status: 422 }
      )
    }

    const path = `cutouts/${entityId}/${itemId ?? "item"}/${Date.now()}-cutout.png`
    const { error: uploadError } = await supabase.storage
      .from("entity-assets")
      .upload(path, pngBuffer, {
        contentType: "image/png",
        upsert: false,
      })

    if (uploadError) {
      return HttpResponse.json({ error: uploadError.message }, { status: 500 })
    }

    const {
      data: { publicUrl },
    } = supabase.storage.from("entity-assets").getPublicUrl(path)

    return HttpResponse.json({
      transparentUrl: publicUrl,
      mode,
    })
  } catch (error) {
    console.error("[media/remove-bg]", error)
    const message =
      error instanceof Error ? error.message : "Background removal failed."
    return HttpResponse.json({ error: message }, { status: 500 })
  }
}
