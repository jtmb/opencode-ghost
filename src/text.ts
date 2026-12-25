import type { LocationRef, ModelInfo, OpenCodeClient } from "@opencode/client"

export type SuggestionModel = { providerID: string; modelID: string; variant?: string }

export const NO_SMALL_MODEL = "No default small model available; set /suggest model provider/model"

export function isNoSmallModel(error: unknown): boolean {
  return error instanceof Error && error.message === NO_SMALL_MODEL
}

/** Prefix of the error for a chosen model the server no longer lists (for example a retired free model). */
export const MODEL_NOT_LISTED = "Suggestion model not available"

/** The chosen suggestion model is missing from the server's model list. Ghost never falls back, so it says so. */
export class ModelNotListedError extends Error {
  readonly model: string
  constructor(model: string) {
    super(`${MODEL_NOT_LISTED}: ${model} is not in this server's model list`)
    this.name = "ModelNotListedError"
    this.model = model
  }
}

export function isModelNotListed(error: unknown): error is ModelNotListedError {
  return error instanceof Error && error.message.startsWith(`${MODEL_NOT_LISTED}: `)
}

export type SmallModelClient = {
  agent: Pick<OpenCodeClient["agent"], "list">
  model: Pick<OpenCodeClient["model"], "default" | "list">
}

export function selectSmallModel(models: readonly ModelInfo[], providerID: string): SuggestionModel | undefined {
  const available = models.filter((model) => model.providerID === providerID && model.enabled &&
    model.status === "active" && isTextModel(model))
  for (const family of ["gpt-luna", "gemini-flash-lite", "gemini-flash", "claude-haiku"]) {
    const model = available.find((model) => model.family === family)
    if (model) return { providerID: model.providerID, modelID: model.id }
  }
  return undefined
}

export type Catalog = {
  list(location: LocationRef, signal: AbortSignal, fresh?: boolean): Promise<{ models: readonly ModelInfo[]; cached: boolean }>
  clear(): void
}

export const CATALOG_TTL_MS = 5 * 60_000

export function createCatalog(
  client: Pick<SmallModelClient, "model">,
  ttlMs: number = CATALOG_TTL_MS,
  now: () => number = Date.now,
): Catalog {
  const entries = new Map<string, { at: number; models: readonly ModelInfo[] }>()
  return {
    async list(location, signal, fresh = false) {
      const key = JSON.stringify(location)
      const hit = entries.get(key)
      if (hit && !fresh && now() - hit.at < ttlMs) return { models: hit.models, cached: true }
      const result = await client.model.list({ location }, { signal })
      entries.set(key, { at: now(), models: result.data })
      return { models: result.data, cached: false }
    },
    clear: () => entries.clear(),
  }
}

function directCatalog(client: Pick<SmallModelClient, "model">): Catalog {
  return {
    async list(location, signal) {
      return { models: (await client.model.list({ location }, { signal })).data, cached: false }
    },
    clear() {},
  }
}

export async function resolveSmallModel(
  client: SmallModelClient,
  location: LocationRef,
  signal: AbortSignal,
  session?: { model?: { providerID: string }; agent?: string },
  catalog: Catalog = directCatalog(client),
): Promise<SuggestionModel | undefined> {
  const attempt = async (fresh: boolean) => {
    let cached = false
    try {
      return { model: await resolveFromCatalog(client, location, signal, session, async (...args) => {
        const listed = await catalog.list(args[0], args[1], fresh)
        cached = listed.cached
        return listed.models
      }) }
    } catch (error) {
      if (cached && isNoSmallModel(error) && !signal.aborted) return undefined
      throw error
    }
  }
  const first = await attempt(false)
  return first ? first.model : (await attempt(true))?.model
}

async function resolveFromCatalog(
  client: SmallModelClient,
  location: LocationRef,
  signal: AbortSignal,
  session: { model?: { providerID: string }; agent?: string } | undefined,
  models: (location: LocationRef, signal: AbortSignal) => Promise<readonly ModelInfo[]>,
): Promise<SuggestionModel | undefined> {
  if (signal.aborted) return undefined
  const agents = await client.agent.list({ location }, { signal })
  if (signal.aborted) return undefined
  const configured = agents.data.find((agent) => agent.id === "title")?.model
  let providerID = session?.model?.providerID ?? (session?.agent ? agents.data.find((agent) => agent.id === session.agent)?.model?.providerID : undefined)
  if (configured?.variant) return { providerID: configured.providerID, modelID: configured.id, variant: configured.variant }
  if (!configured && !providerID) {
    const primary = await client.model.default({ location }, { signal })
    if (signal.aborted) return undefined
    providerID = primary.data?.providerID
  }
  const catalog = await models(location, signal)
  if (signal.aborted) return undefined
  if (configured) {
    const info = catalog.find((model) => model.providerID === configured.providerID && model.id === configured.id)
    return withLowEffortVariant({ providerID: configured.providerID, modelID: configured.id }, info)
  }
  providerID ??= catalog.find((model) => model.enabled && isTextModel(model))?.providerID
  if (!providerID) throw new Error(NO_SMALL_MODEL)
  const model = selectSmallModel(catalog, providerID)
  if (!model) throw new Error(NO_SMALL_MODEL)
  return withLowEffortVariant(model, catalog.find((info) => info.providerID === model.providerID && info.id === model.modelID))
}

export async function resolveExplicitModel(
  client: Pick<SmallModelClient, "model">,
  location: LocationRef,
  signal: AbortSignal,
  model: SuggestionModel,
  catalog: Catalog = directCatalog(client),
): Promise<SuggestionModel | undefined> {
  if (signal.aborted) return undefined
  const find = (models: readonly ModelInfo[]) => models.find((info) => info.providerID === model.providerID && info.id === model.modelID)
  let listed: { models: readonly ModelInfo[]; cached: boolean }
  let info: ModelInfo | undefined
  try {
    listed = await catalog.list(location, signal)
    info = find(listed.models)
    // A cached list can predate a newly added model: check a fresh list before calling the model missing.
    if (!info && listed.cached && !signal.aborted) {
      listed = await catalog.list(location, signal, true)
      info = find(listed.models)
    }
  } catch {
    // The list itself failed: let generation answer for the model.
    return signal.aborted ? undefined : model
  }
  if (signal.aborted) return undefined
  // A non-empty list without the chosen model means the provider withdrew it (or it was mistyped). Generation would
  // fail after its retries with no reason shown, so stop here with an error that names the model.
  // Only a list that includes the model's own provider can say the model is gone: a provider that is missing from the
  // list (not loaded, failed, signed out) cannot judge, so generation answers for it (review 40-R1 finding 1).
  if (!info && listed.models.some((m) => m.providerID === model.providerID)) throw new ModelNotListedError(`${model.providerID}/${model.modelID}`)
  return model.variant ? model : withLowEffortVariant(model, info)
}

const LOW_EFFORT_VARIANTS = ["none", "minimal", "low"]

function withLowEffortVariant(model: SuggestionModel, info: ModelInfo | undefined): SuggestionModel {
  const variant = LOW_EFFORT_VARIANTS.find((id) => info?.variants.some((item) => item.id === id))
  return variant ? { ...model, variant } : model
}

function isTextModel(model: ModelInfo) {
  const text = (items: readonly string[]) => items.some((item) => item.startsWith("text"))
  return text(model.capabilities.input) && text(model.capabilities.output)
}

export function parseModel(spec: string | undefined): { providerID: string; modelID: string } | undefined {
  if (!spec || /\s/.test(spec)) return undefined
  const index = spec.indexOf("/")
  if (index <= 0 || index === spec.length - 1) return undefined
  return { providerID: spec.slice(0, index), modelID: spec.slice(index + 1) }
}

const segmenter = typeof Intl !== "undefined" && "Segmenter" in Intl ? new Intl.Segmenter(undefined, { granularity: "grapheme" }) : undefined

export function graphemeLength(text: string): number {
  return graphemes(text).length
}

function graphemes(text: string): string[] {
  return segmenter ? Array.from(segmenter.segment(text), (part) => part.segment) : [...text]
}

export function clipCodePointsTail(text: string, max: number): string {
  const points = [...text]
  return points.length <= max ? text : points.slice(points.length - max).join("")
}

export function collapse(text: string): string {
  return text.replace(/\s+/g, " ").trim()
}

export function clip(text: string, max: number): string {
  const value = collapse(text)
  const points = [...value]
  if (points.length <= max) return value
  return points.slice(0, max - 1).join("").trimEnd() + "…"
}

export function clipTail(text: string, max: number): string {
  const value = collapse(text)
  const points = [...value]
  if (points.length <= max) return value
  return "…" + points.slice(points.length - (max - 1)).join("").trimStart()
}

export function isNone(text: string): boolean {
  return /^none\.?$/i.test(text.trim()) || /^[*_`\s]*NONE(?:[\s.,;:!?\-–—*`]|$)/.test(text)
}

export function normalize(raw: string, maxChars: number): string | undefined {
  const first = raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .find((line) => line.length > 0)
  if (!first) return undefined
  const cleaned = first
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/^[`"'*\-_#\s]+/, "")
    .replace(/^next user message:\s*/i, "")
    .replace(/^[`"'*\-_#\s]+/, "")
    .replace(/[`"'*_#\s]+$/, "")
    .replace(/`+/g, "")
    .trim()
  if (!cleaned || isNone(cleaned)) return undefined
  const points = graphemes(cleaned)
  if (points.length <= maxChars) return cleaned
  return points.slice(0, maxChars - 1).join("").trimEnd() + "…"
}

export function isEcho(suggestion: string, previous: string): boolean {
  const strip = (value: string) =>
    value
      .replace(/\s+/g, " ")
      .trim()
      .toLowerCase()
      .replace(/[.!?,;:]+$/, "")
  const next = strip(suggestion)
  const last = strip(previous)
  if (!next || !last) return false
  if (next === last) return true
  if (next.length >= 12 && last.includes(next)) return true
  if (last.length >= 12 && next.includes(last)) return true
  return false
}
