import { proxiedImageUrl } from "@/lib/studio/final-artwork"

/**
 * Background-removed PNG of a photo. Returns its public URL.
 *
 * Tries the server first; if the server can't cut it out (or only manages a
 * "cutout" that still has its background), cuts it out in the browser and
 * saves that instead.
 */
export async function requestCutout(input: {
  imageUrl: string
  entityId: string
  itemId?: string | null
}): Promise<string> {
  let serverError: unknown
  try {
    return await serverCutout(input)
  } catch (error) {
    serverError = error
  }
  try {
    return await browserCutout(input)
  } catch (error) {
    console.warn("[cutout] browser cutout failed:", error)
    throw serverError instanceof Error ? serverError : new Error("Cutout failed.")
  }
}

async function serverCutout(input: { imageUrl: string; entityId: string; itemId?: string | null }): Promise<string> {
  // Server accepts proxy paths; send tray URL as-is so cutoutSourceUrl matches.
  const response = await fetch("/api/media/remove-bg", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      imageUrl: input.imageUrl.trim(),
      entityId: input.entityId,
      ...(input.itemId ? { itemId: input.itemId } : {}),
    }),
  })
  const payload = (await response.json().catch(() => ({}))) as {
    transparentUrl?: string
    error?: string
  }
  if (!response.ok || !payload.transparentUrl) {
    throw new Error(payload.error ?? `Cutout failed (${response.status}).`)
  }
  return payload.transparentUrl
}

/** Cut out on this device with the in-browser model, then save the PNG. */
async function browserCutout(input: { imageUrl: string; entityId: string; itemId?: string | null }): Promise<string> {
  const source = await fetch(proxiedImageUrl(input.imageUrl.trim(), input.entityId), {
    credentials: "same-origin",
  })
  if (!source.ok) throw new Error(`Couldn't load the photo (${source.status}).`)
  const photo = await source.blob()

  const { removeBackground } = await import("@imgly/background-removal")
  const cutout = await removeBackground(photo, { output: { format: "image/png" } })

  const form = new FormData()
  form.append("file", cutout, "cutout.png")
  form.append("entityId", input.entityId)
  if (input.itemId) form.append("itemId", input.itemId)
  const upload = await fetch("/api/media/upload-cutout", { method: "POST", body: form })
  const payload = (await upload.json().catch(() => ({}))) as { transparentUrl?: string; error?: string }
  if (!upload.ok || !payload.transparentUrl) {
    throw new Error(payload.error ?? `Couldn't save the cutout (${upload.status}).`)
  }
  return payload.transparentUrl
}
