"use client"

import { useEffect, useMemo, useRef, useState, useTransition } from "react"
import { ChevronDown, FileUp, Loader2, Trash2 } from "lucide-react"
import { useRouter } from "@/lib/next-compat"
import { toast } from "sonner"

import {
  addCustomerQuote,
  clearCampaignTakeaway,
  deleteCustomerQuote,
  deleteEntityDocument,
  updateCampaignTakeaway,
  uploadEntityDocument,
} from "@/lib/actions"
import { BrainChat } from "@/app/brain/components/brain-chat"
import { AudienceSegmentsEditor } from "@/components/brain/audience-segments-editor"
import { ForbiddenWordsEditor } from "@/components/brain/forbidden-words-editor"
import { BrainSuggestionBar } from "@/components/brain/brain-suggestion-bar"
import { DnaIntakeWizard } from "@/components/brain/dna-intake-wizard"
import { BrainWorkspaceBack } from "@/components/brain/brain-workspace-back"
import { StreetEar, type StreetEarSeed } from "@/components/brain/street-ear"
import { BrainEmblem } from "@/components/brand/brain-emblem"
import { VisualPresetCard } from "@/components/brain/visual-preset-card"
import { Button } from "@/components/ui/button"
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { DirectorOverview } from "@/components/brain/director-overview"
import { cn } from "@/lib/utils"
import { Textarea } from "@/components/ui/textarea"
import {
  QUOTE_SOURCES,
  type BrainDocument,
  type BrainQuote,
  type BrainTakeaway,
  type QuoteSource,
} from "@/lib/brain/types"
import type { StudioEntityDna } from "@/lib/campaigns/entity-dna"

type BrainLabProps = {
  entity: StudioEntityDna
  documents: BrainDocument[]
  quotes: BrainQuote[]
  takeaways: BrainTakeaway[]
}

function FieldLabel({
  plain,
  marketing,
  htmlFor,
}: {
  plain: string
  marketing: string
  htmlFor?: string
}) {
  return (
    <div className="space-y-0.5">
      <Label
        htmlFor={htmlFor}
        className="font-typewriter text-[0.75rem] font-bold tracking-widest text-mad-black uppercase"
      >
        {plain}
      </Label>
      <p className="text-xs text-neutral-500">{marketing}</p>
    </div>
  )
}

export function BrainLab({
  entity,
  documents: initialDocuments,
  quotes: initialQuotes,
  takeaways: initialTakeaways,
}: BrainLabProps) {
  const router = useRouter()
  const fileInputRef = useRef<HTMLInputElement>(null)
  const [pending, startTransition] = useTransition()
  const [tab, setTab] = useState<string>("overview")
  const [uploading, setUploading] = useState(false)
  const [documents, setDocuments] = useState(initialDocuments)
  const [quotes, setQuotes] = useState(initialQuotes)
  const [takeaways, setTakeaways] = useState(initialTakeaways)
  const [quoteText, setQuoteText] = useState("")
  const [quoteSource, setQuoteSource] = useState<QuoteSource>("in_store")
  const [dragActive, setDragActive] = useState(false)
  const [manualDirective, setManualDirective] = useState("")
  const [addingDirective, setAddingDirective] = useState(false)

  useEffect(() => {
    setTakeaways(initialTakeaways)
  }, [initialTakeaways])

  const sourceLabel = useMemo(() => {
    return Object.fromEntries(
      QUOTE_SOURCES.map((source) => [source.value, source.label])
    ) as Record<string, string>
  }, [])

  function applyStreetEarSeed(seed: StreetEarSeed) {
    setQuoteText(seed.text)
    setQuoteSource(seed.source)
  }

  async function handleFile(file: File) {
    setUploading(true)
    try {
      const formData = new FormData()
      formData.set("entityId", entity.id)
      formData.set("file", file)
      const result = await uploadEntityDocument(formData)
      if (!result.ok) {
        toast.error(result.error)
        return
      }
      setDocuments((prev) => [
        {
          id: result.data.id,
          title: result.data.title,
          file_url: "",
          extracted_knowledge: result.data.extracted_knowledge,
          doc_type: "guideline",
          created_at: new Date().toISOString(),
        },
        ...prev,
      ])
      toast.success("Document uploaded and knowledge extracted.")
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "Document upload failed. Check API logs and try a text-based PDF."
      )
    } finally {
      setUploading(false)
    }
  }

  async function onAddManualDirective() {
    const text = manualDirective.trim()
    if (text.length < 3) {
      toast.error("Directive must be at least 3 characters.")
      return
    }
    setAddingDirective(true)
    const optimisticId = `optimistic-${Date.now()}`
    const now = new Date().toISOString()
    const optimistic: BrainTakeaway = {
      id: optimisticId,
      title: "Manual Directive",
      outcome_rating: "winner",
      ai_takeaway: text,
      updated_at: now,
    }
    setTakeaways((prev) => [optimistic, ...prev])
    setManualDirective("")

    try {
      const res = await fetch("/api/brain/memory", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          entityId: entity.id,
          text,
          title: "Manual Directive",
        }),
      })
      const payload = (await res.json()) as {
        ok?: boolean
        id?: string
        error?: string
      }
      if (!res.ok || !payload.ok) {
        setTakeaways((prev) => prev.filter((row) => row.id !== optimisticId))
        toast.error(payload.error ?? "Could not save directive.")
        return
      }
      if (payload.id) {
        setTakeaways((prev) =>
          prev.map((row) =>
            row.id === optimisticId ? { ...row, id: payload.id! } : row
          )
        )
      }
      toast.success("Directive saved to Memory Vault.")
      router.refresh()
    } catch {
      setTakeaways((prev) => prev.filter((row) => row.id !== optimisticId))
      toast.error("Could not reach Memory Vault.")
    } finally {
      setAddingDirective(false)
    }
  }

  function onAddQuote() {
    startTransition(async () => {
      const result = await addCustomerQuote({
        entityId: entity.id,
        quoteText,
        source: quoteSource,
      })
      if (!result.ok) {
        toast.error(result.error)
        return
      }
      setQuotes((prev) => [
        {
          id: result.data.id,
          quote_text: quoteText.trim(),
          source: quoteSource,
          customer_emotion: null,
          created_at: new Date().toISOString(),
        },
        ...prev,
      ])
      setQuoteText("")
      toast.success("Customer quote saved to the Street Ear.")
    })
  }

  // One screen: a compact header, the sections as a menu on the left, and
  // the open section scrolling inside its own panel.
  const tabClass =
    "w-full justify-start rounded-none border-2 border-mad-black bg-mad-white px-3 py-2 text-left font-typewriter text-[0.72rem] font-bold tracking-widest text-mad-black uppercase data-[state=active]:bg-mad-black data-[state=active]:text-mad-white"
  const panelClass = "mt-0 min-h-0 flex-1 space-y-4 overflow-y-auto pr-1"

  return (
    <div className="flex h-full min-h-0 flex-col gap-3">
      <div className="flex shrink-0 items-center justify-between gap-4 border-b-2 border-mad-black pb-3">
        <div className="flex min-w-0 items-center gap-3">
          <BrainEmblem size={44} />
          <div className="min-w-0">
            <p className="font-typewriter text-[0.72rem] font-bold tracking-widest text-mad-vermillion uppercase">
              {entity.name} // Brand Intelligence
            </p>
            <h1 className="brand-typewriter text-xl text-mad-black">Brand Brain</h1>
          </div>
        </div>
        <BrainWorkspaceBack entityId={entity.id} />
      </div>

      <BrainSuggestionBar entityId={entity.id} />

      <Tabs
        value={tab}
        onValueChange={setTab}
        orientation="vertical"
        className="flex min-h-0 flex-1 flex-col gap-3 md:flex-row"
      >
        <TabsList className="flex h-auto w-full shrink-0 flex-row flex-wrap gap-1.5 rounded-none border-0 bg-transparent p-0 shadow-none md:w-48 md:flex-col md:flex-nowrap">
          <TabsTrigger value="overview" className={tabClass}>
            Overview
          </TabsTrigger>
          <TabsTrigger value="dna" className={tabClass}>
            Voice
          </TabsTrigger>
          <TabsTrigger value="look" className={tabClass}>
            Look &amp; logo
          </TabsTrigger>
          <TabsTrigger value="words" className={tabClass}>
            Words to avoid
          </TabsTrigger>
          <TabsTrigger value="audiences" className={tabClass}>
            Audiences
          </TabsTrigger>
                    <TabsTrigger value="docs" className={tabClass}>
            Documents
          </TabsTrigger>
          <TabsTrigger value="quotes" className={tabClass}>
            Street Ear
          </TabsTrigger>
          <TabsTrigger value="memory" className={tabClass}>
            Memory
          </TabsTrigger>
          <TabsTrigger value="chat" className={tabClass}>
            Ask the brain
          </TabsTrigger>
          <TabsTrigger value="diagnostics" className={cn(tabClass, "text-neutral-500")}>
            Diagnostics
          </TabsTrigger>
        </TabsList>

        <TabsContent value="overview" className={panelClass}>
          <DirectorOverview entityId={entity.id} onOpen={(next) => setTab(next)} />
        </TabsContent>
        <TabsContent value="look" className={panelClass}>
          <VisualPresetCard entity={entity} />
        </TabsContent>
        <TabsContent value="dna" className={panelClass}>
          <DnaIntakeWizard entity={entity} />
        </TabsContent>
        <TabsContent value="words" className={panelClass}>
          <ForbiddenWordsEditor entity={entity} />
        </TabsContent>
        <TabsContent value="audiences" className={panelClass}>
          <AudienceSegmentsEditor entity={entity} />
        </TabsContent>

        <TabsContent value="docs" className={panelClass}>
          <div>
            <p className="font-typewriter text-[0.72rem] font-bold tracking-widest text-mad-vermillion uppercase">
              Documents
            </p>
            <h2 className="mt-1 font-typewriter text-sm font-bold tracking-typewriter-tight text-mad-black uppercase">
              Internal Documents & Guidelines
            </h2>
            <p className="mt-1 text-xs text-neutral-600">
              Upload PDFs, DOCX, or text files — we extract marketing-director rules
            </p>
          </div>

          <div
            className={`border-2 border-dashed border-mad-black p-8 text-center transition-colors ${
              dragActive ? "bg-mad-lime/40" : "bg-mad-white"
            }`}
            onDragEnter={(event) => {
              event.preventDefault()
              setDragActive(true)
            }}
            onDragOver={(event) => event.preventDefault()}
            onDragLeave={() => setDragActive(false)}
            onDrop={(event) => {
              event.preventDefault()
              setDragActive(false)
              const file = event.dataTransfer.files?.[0]
              if (file) void handleFile(file)
            }}
          >
            <FileUp className="mx-auto size-6 text-mad-black" />
            <p className="mt-3 font-typewriter text-sm font-bold tracking-wide text-mad-black uppercase">
              Drag & drop a document here
            </p>
            <p className="mt-1 font-typewriter text-[0.75rem] tracking-wider text-neutral-500 uppercase">
              PDF, DOCX, TXT, MD, CSV
            </p>
            <input
              ref={fileInputRef}
              type="file"
              className="hidden"
              accept=".pdf,.docx,.txt,.md,.csv,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain,text/markdown,text/csv"
              onChange={(event) => {
                const file = event.target.files?.[0]
                if (file) void handleFile(file)
                event.target.value = ""
              }}
            />
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="mt-4 rounded-none border-2 border-mad-black font-typewriter text-[0.75rem] uppercase shadow-keycap-sm"
              disabled={uploading}
              onClick={() => fileInputRef.current?.click()}
            >
              {uploading ? (
                <>
                  <Loader2 className="animate-spin" data-icon="inline-start" />
                  Extracting…
                </>
              ) : (
                "Choose file"
              )}
            </Button>
          </div>

          <div className="space-y-3">
            {documents.length === 0 ? (
              <p className="font-typewriter text-xs tracking-wider text-neutral-500 uppercase">
                No documents uploaded yet.
              </p>
            ) : (
              documents.map((doc) => (
                <article
                  key={doc.id}
                  className="space-y-3 border-2 border-mad-black bg-mad-white p-4 shadow-keycap-sm"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="font-typewriter text-sm font-bold text-mad-black uppercase">
                        {doc.title}
                      </p>
                      <p
                        className="font-typewriter text-[0.75rem] tracking-wider text-neutral-500 uppercase"
                        suppressHydrationWarning
                      >
                        {doc.doc_type ?? "guideline"} ·{" "}
                        {new Date(doc.created_at).toLocaleDateString()}
                      </p>
                    </div>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      className="rounded-none border-2 border-mad-black hover:bg-mad-vermillion hover:text-mad-white"
                      onClick={() => {
                        startTransition(async () => {
                          const result = await deleteEntityDocument({
                            entityId: entity.id,
                            documentId: doc.id,
                          })
                          if (!result.ok) {
                            toast.error(result.error)
                            return
                          }
                          setDocuments((prev) =>
                            prev.filter((item) => item.id !== doc.id)
                          )
                          toast.success("Document removed.")
                        })
                      }}
                    >
                      <Trash2 className="size-4" />
                    </Button>
                  </div>
                  <pre className="max-h-56 overflow-auto border-2 border-mad-black bg-neutral-50 p-3 text-xs leading-relaxed whitespace-pre-wrap">
                    {doc.extracted_knowledge}
                  </pre>
                </article>
              ))
            )}
          </div>
        </TabsContent>

        <TabsContent value="quotes" className={panelClass}>
          <StreetEar
            entityId={entity.id}
            entityName={entity.name}
            industry={entity.industry}
            quotes={quotes}
            quoteText={quoteText}
            quoteSource={quoteSource}
            pending={pending}
            sourceLabel={sourceLabel}
            onQuoteTextChange={setQuoteText}
            onQuoteSourceChange={setQuoteSource}
            onAddQuote={onAddQuote}
            onApplySeed={applyStreetEarSeed}
            onDeleteQuote={(quoteId) => {
              startTransition(async () => {
                const result = await deleteCustomerQuote({
                  entityId: entity.id,
                  quoteId,
                })
                if (!result.ok) {
                  toast.error(result.error)
                  return
                }
                setQuotes((prev) => prev.filter((item) => item.id !== quoteId))
              })
            }}
          />
        </TabsContent>

        <TabsContent value="memory" className={panelClass}>
          <div>
            <p className="font-typewriter text-[0.72rem] font-bold tracking-widest text-mad-vermillion uppercase">
              Memory
            </p>
            <h2 className="mt-1 font-typewriter text-sm font-bold tracking-typewriter-tight text-mad-black uppercase">
              Winning Rules & Audit Log
            </h2>
            <p className="mt-1 text-xs text-neutral-600">
              Learned directives from winner and loss campaigns, post-mortems, and
              manual rules
            </p>
          </div>

          <div className="flex flex-col gap-2 border-2 border-mad-black bg-mad-white p-3 shadow-keycap-sm sm:flex-row sm:items-center">
            <Input
              value={manualDirective}
              onChange={(event) => setManualDirective(event.target.value)}
              placeholder='e.g. "Always lead with sizzling pass audio in first 2s; never start with app features"'
              className="min-w-0 flex-1 rounded-none border-2 border-mad-black font-mono text-sm"
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault()
                  void onAddManualDirective()
                }
              }}
            />
            <Button
              type="button"
              disabled={addingDirective || manualDirective.trim().length < 3}
              onClick={() => void onAddManualDirective()}
              className="shrink-0 rounded-none border-2 border-mad-black bg-[#CCFF00] font-typewriter text-[0.72rem] font-bold tracking-wider text-mad-black uppercase shadow-keycap-sm hover:bg-mad-black hover:text-mad-white"
            >
              {addingDirective ? (
                <Loader2 className="animate-spin" data-icon="inline-start" />
              ) : null}
              [ + Add Directive ]
            </Button>
          </div>

          {takeaways.length === 0 ? (
            <p className="font-typewriter text-xs tracking-wider text-neutral-500 uppercase">
              No learned rules yet. Add a directive above or complete a campaign
              post-mortem.
            </p>
          ) : (
            <div className="space-y-3">
              {takeaways.map((item) => (
                <TakeawayEditor
                  key={item.id}
                  item={item}
                  entityId={entity.id}
                  pending={pending}
                  onChange={(next) =>
                    setTakeaways((prev) =>
                      prev.map((row) => (row.id === next.id ? next : row))
                    )
                  }
                  onDelete={(id) =>
                    setTakeaways((prev) => prev.filter((row) => row.id !== id))
                  }
                  startTransition={startTransition}
                />
              ))}
            </div>
          )}
        </TabsContent>

        <TabsContent value="chat" className="mt-0 flex min-h-0 flex-1 flex-col border-2 border-mad-black">
          <BrainChat
            entityId={entity.id}
            entityName={entity.name}
            industry={entity.industry}
            embedded
          />
        </TabsContent>
        <TabsContent value="diagnostics" className={panelClass}>
      <Collapsible defaultOpen className="border-2 border-mad-black bg-mad-white shadow-keycap-sm">
        <CollapsibleTrigger className="group flex w-full items-center justify-between gap-3 px-4 py-3 text-left font-typewriter text-[0.75rem] font-bold tracking-widest text-neutral-500 uppercase hover:bg-mad-lime/30 hover:text-mad-black">
          <span>▾ Advanced Diagnostics</span>
          <ChevronDown className="size-4 shrink-0 transition-transform group-data-[state=open]:rotate-180" />
        </CollapsibleTrigger>
        <CollapsibleContent className="border-t-2 border-mad-black px-4 py-3">
          <dl className="grid gap-2 font-mono text-[0.75rem] text-neutral-500 sm:grid-cols-2">
            <div>
              <dt className="text-neutral-400">Entity ID</dt>
              <dd className="break-all text-mad-black">{entity.id}</dd>
            </div>
            <div>
              <dt className="text-neutral-400">Organization</dt>
              <dd className="break-all text-mad-black">
                {entity.organization_id}
              </dd>
            </div>
            <div>
              <dt className="text-neutral-400">Industry</dt>
              <dd className="text-mad-black">{entity.industry || "—"}</dd>
            </div>
            <div>
              <dt className="text-neutral-400">Website</dt>
              <dd className="truncate text-mad-black">
                {entity.website_url || "—"}
              </dd>
            </div>
            <div>
              <dt className="text-neutral-400">Documents / Quotes / Memory</dt>
              <dd className="text-mad-black">
                {documents.length} / {quotes.length} / {takeaways.length}
              </dd>
            </div>
          </dl>
        </CollapsibleContent>
      </Collapsible>
        </TabsContent>
      </Tabs>
    </div>
  )
}

function TakeawayEditor({
  item,
  entityId,
  pending,
  onChange,
  onDelete,
  startTransition,
}: {
  item: BrainTakeaway
  entityId: string
  pending: boolean
  onChange: (item: BrainTakeaway) => void
  onDelete: (id: string) => void
  startTransition: (cb: () => void) => void
}) {
  const [value, setValue] = useState(item.ai_takeaway)

  return (
    <article className="space-y-3 border-2 border-mad-black bg-mad-white p-4 shadow-keycap-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="font-typewriter text-sm font-bold text-mad-black uppercase">
            {item.title}
          </p>
          <p
            className="font-typewriter text-[0.75rem] tracking-wider text-neutral-500 uppercase"
            suppressHydrationWarning
          >
            {item.outcome_rating} ·{" "}
            {new Date(item.updated_at).toLocaleDateString()}
          </p>
        </div>
        <div className="flex gap-2">
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={pending}
            className="rounded-none border-2 border-mad-black font-typewriter text-[0.72rem] uppercase shadow-keycap-sm"
            onClick={() => {
              startTransition(async () => {
                const result = await updateCampaignTakeaway({
                  entityId,
                  campaignId: item.id,
                  aiTakeaway: value,
                })
                if (!result.ok) {
                  toast.error(result.error)
                  return
                }
                onChange({ ...item, ai_takeaway: value })
                toast.success("Learned rule updated.")
              })
            }}
          >
            Save
          </Button>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            disabled={pending}
            className="rounded-none border-2 border-mad-black font-typewriter text-[0.72rem] uppercase hover:bg-mad-vermillion hover:text-mad-white"
            onClick={() => {
              startTransition(async () => {
                const result = await clearCampaignTakeaway({
                  entityId,
                  campaignId: item.id,
                })
                if (!result.ok) {
                  toast.error(result.error)
                  return
                }
                onDelete(item.id)
                toast.success("Learned rule removed.")
              })
            }}
          >
            <Trash2 data-icon="inline-start" />
            Delete
          </Button>
        </div>
      </div>
      <Textarea
        rows={3}
        value={value}
        onChange={(event) => setValue(event.target.value)}
        className="rounded-none border-2 border-mad-black"
      />
    </article>
  )
}
