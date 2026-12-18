"use client"

import { useCallback, useEffect, useState } from "react"
import { Check, Copy, ExternalLink, Loader2, MessageSquare, RefreshCw, Trash2, UserPlus } from "lucide-react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { cn } from "@/lib/utils"

type Venue = {
  id: string
  instagram_handle: string
  venue_name: string | null
  collab_ok: boolean
  source: "manual" | "fudi"
  contact_phone: string | null
  contact_email: string | null
}

type Invite = {
  id: string
  media_id: string
  permalink: string | null
  instagram_handle: string
  status: "pending" | "accepted" | "declined" | "unknown"
  invited_at: string
  nudged_at: string | null
  nudge: string
}

const STATUS_LABEL: Record<Invite["status"], string> = {
  pending: "Waiting",
  accepted: "Accepted",
  declined: "Declined",
  unknown: "Not sure",
}

async function post(body: Record<string, unknown>) {
  const response = await fetch("/api/social/collabs", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  })
  const payload = (await response.json().catch(() => ({}))) as { error?: string; added?: number }
  if (!response.ok) throw new Error(payload.error || "That didn't work.")
  return payload
}

/**
 * Venues that said yes to collab invites, and how each invite is going.
 * A venue @-tagged in a feed post's caption gets invited automatically.
 */
export function CollabVenuesPanel({ entityId, brandName, isFudi }: { entityId: string; brandName: string; isFudi: boolean }) {
  const [ready, setReady] = useState<boolean | null>(null)
  const [venues, setVenues] = useState<Venue[]>([])
  const [invites, setInvites] = useState<Invite[]>([])
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState<string | null>(null)
  const [handle, setHandle] = useState("")
  const [name, setName] = useState("")
  const [phone, setPhone] = useState("")

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const response = await fetch(`/api/social/collabs?entityId=${encodeURIComponent(entityId)}`)
      const body = (await response.json().catch(() => ({}))) as { ready?: boolean; venues?: Venue[]; invites?: Invite[]; error?: string }
      if (!response.ok) throw new Error(body.error || "Couldn't load collabs.")
      setReady(body.ready !== false)
      setVenues(body.venues ?? [])
      setInvites(body.invites ?? [])
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Couldn't load collabs.")
    } finally {
      setLoading(false)
    }
  }, [entityId])

  useEffect(() => {
    void load()
  }, [load])

  async function add(event: React.FormEvent) {
    event.preventDefault()
    setBusy("add")
    try {
      await post({ action: "save", entityId, instagramHandle: handle, venueName: name || null, contactPhone: phone || null, collabOk: true })
      setHandle("")
      setName("")
      setPhone("")
      toast.success("Added. Tag them in a post and they'll get a collab invite.")
      await load()
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Couldn't add that venue.")
    } finally {
      setBusy(null)
    }
  }

  async function toggle(venue: Venue) {
    setBusy(venue.id)
    try {
      await post({
        action: "save",
        entityId,
        instagramHandle: venue.instagram_handle,
        venueName: venue.venue_name,
        contactPhone: venue.contact_phone,
        contactEmail: venue.contact_email,
        collabOk: !venue.collab_ok,
      })
      await load()
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Couldn't change that.")
    } finally {
      setBusy(null)
    }
  }

  async function remove(venue: Venue) {
    setBusy(venue.id)
    try {
      await post({ action: "remove", entityId, id: venue.id })
      await load()
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Couldn't remove that venue.")
    } finally {
      setBusy(null)
    }
  }

  async function syncFudi() {
    setBusy("sync")
    try {
      const result = await post({ action: "sync_fudi", entityId })
      toast.success(result.added ? `${result.added} new from FÜDI` : "Up to date with FÜDI")
      await load()
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Couldn't reach FÜDI.")
    } finally {
      setBusy(null)
    }
  }

  async function nudge(invite: Invite, how: "text" | "copy") {
    const venue = venues.find((v) => v.instagram_handle === invite.instagram_handle)
    if (how === "text" && venue?.contact_phone) {
      window.location.href = `sms:${venue.contact_phone.replace(/[^\d+]/g, "")}?&body=${encodeURIComponent(invite.nudge)}`
    } else {
      await navigator.clipboard.writeText(invite.nudge).catch(() => {})
      toast.success("Copied. Paste it into a text or DM.")
    }
    post({ action: "nudged", entityId, inviteId: invite.id }).then(load).catch(() => {})
  }

  const venueName = (h: string) => venues.find((v) => v.instagram_handle === h)?.venue_name || `@${h}`

  return (
    <section className="border-2 border-mad-black bg-mad-white p-4 shadow-keycap">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="font-typewriter text-[0.75rem] font-bold tracking-widest text-mad-vermillion uppercase">Instagram collabs</p>
          <h2 className="mt-1 font-typewriter text-lg font-bold tracking-typewriter-tight text-mad-black uppercase">Collab venues</h2>
          <p className="mt-1 max-w-2xl text-sm text-neutral-600">
            When a feed post tags one of these venues in its caption, {brandName} invites them to collab as it goes out. Once they accept,
            the post shows on their grid too. Nothing is posted from their account.
          </p>
        </div>
        <div className="flex gap-2">
          {isFudi ? (
            <Button type="button" variant="outline" onClick={syncFudi} disabled={busy !== null || ready === false}>
              {busy === "sync" ? <Loader2 className="size-4 animate-spin" /> : <RefreshCw className="size-4" />}
              Get yeses from FÜDI
            </Button>
          ) : null}
        </div>
      </div>

      {loading && ready === null ? (
        <p className="mt-4 flex items-center gap-2 text-sm text-neutral-600">
          <Loader2 className="size-4 animate-spin" /> Loading…
        </p>
      ) : ready === false ? (
        <p className="mt-4 border-2 border-mad-black bg-mad-lime/40 px-3 py-2 text-sm">
          Collabs need a quick database update before they can switch on. Once it's applied, venues and invites show here.
        </p>
      ) : (
        <>
          <form onSubmit={add} className="mt-4 grid gap-2 sm:grid-cols-[1fr_1fr_1fr_auto]">
            <Input value={handle} onChange={(e) => setHandle(e.target.value)} placeholder="Their Instagram, e.g. @roost.bank" aria-label="Venue's Instagram handle" autoCapitalize="none" />
            <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Venue name" aria-label="Venue name" />
            <Input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="Mobile, for the tap-accept text" aria-label="Venue mobile" inputMode="tel" />
            <Button type="submit" disabled={!handle.trim() || busy !== null}>
              {busy === "add" ? <Loader2 className="size-4 animate-spin" /> : <UserPlus className="size-4" />}
              Add
            </Button>
          </form>
          <p className="mt-1 text-xs text-neutral-500">Only add a venue once they've said yes to collab invites.</p>

          <ul className="mt-4 grid gap-2">
            {venues.length === 0 ? <li className="text-sm text-neutral-600">No collab venues yet.</li> : null}
            {venues.map((venue) => (
              <li key={venue.id} className={cn("flex flex-wrap items-center justify-between gap-2 border-2 border-mad-black px-3 py-2", !venue.collab_ok && "opacity-60")}>
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold">{venue.venue_name || `@${venue.instagram_handle}`}</p>
                  <p className="truncate text-xs text-neutral-600">
                    @{venue.instagram_handle} · {venue.source === "fudi" ? "said yes in FÜDI" : "added here"}
                    {venue.contact_phone ? ` · ${venue.contact_phone}` : ""}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => toggle(venue)}
                    disabled={busy !== null}
                    className={cn(
                      "border-2 border-mad-black px-2 py-1 font-typewriter text-[0.7rem] font-bold tracking-widest uppercase",
                      venue.collab_ok ? "bg-mad-lime" : "bg-mad-white"
                    )}
                  >
                    {venue.collab_ok ? "Inviting" : "Off"}
                  </button>
                  {venue.source === "manual" ? (
                    <button type="button" onClick={() => remove(venue)} disabled={busy !== null} aria-label={`Remove ${venue.instagram_handle}`} className="p-1 text-neutral-600 hover:text-mad-black">
                      <Trash2 className="size-4" />
                    </button>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>

          <h3 className="mt-6 font-typewriter text-sm font-bold tracking-tight uppercase">Invites sent</h3>
          <ul className="mt-2 grid gap-2">
            {invites.length === 0 ? <li className="text-sm text-neutral-600">No invites yet. They appear here once a tagged post goes out.</li> : null}
            {invites.map((invite) => (
              <li key={invite.id} className="flex flex-wrap items-center justify-between gap-2 border border-mad-black/40 px-3 py-2">
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold">{venueName(invite.instagram_handle)}</p>
                  <p className="text-xs text-neutral-600">
                    {new Date(invite.invited_at).toLocaleDateString("en-NZ", { day: "numeric", month: "short" })}
                    {invite.nudged_at ? " · reminded" : ""}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <span
                    className={cn(
                      "inline-flex items-center gap-1 border-2 border-mad-black px-2 py-0.5 font-typewriter text-[0.7rem] font-bold tracking-widest uppercase",
                      invite.status === "accepted" ? "bg-mad-lime" : invite.status === "declined" ? "bg-mad-vermillion text-mad-white" : "bg-mad-white"
                    )}
                  >
                    {invite.status === "accepted" ? <Check className="size-3" /> : null}
                    {STATUS_LABEL[invite.status]}
                  </span>
                  {invite.permalink ? (
                    <a href={invite.permalink} target="_blank" rel="noreferrer" aria-label="Open the post" className="p-1 text-neutral-600 hover:text-mad-black">
                      <ExternalLink className="size-4" />
                    </a>
                  ) : null}
                  {invite.status === "pending" ? (
                    venues.find((v) => v.instagram_handle === invite.instagram_handle)?.contact_phone ? (
                      <Button type="button" size="sm" variant="outline" onClick={() => nudge(invite, "text")}>
                        <MessageSquare className="size-4" /> Text them
                      </Button>
                    ) : (
                      <Button type="button" size="sm" variant="outline" onClick={() => nudge(invite, "copy")}>
                        <Copy className="size-4" /> Copy reminder
                      </Button>
                    )
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  )
}
