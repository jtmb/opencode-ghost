// Desktop 2.6 Ghost: the window-half logic of the former 2.5 Desktop part with the DOM and Solid removed.
// Built by scripts/build-native-gui.mjs into gui/lib/core.js (CommonJS, ES2019, no imports) and driven by gui/init.js,
// which only wires the host services and draws the Settings page.
//
// What changed from the former 2.5 Desktop part, and why:
// - The composer is the host's `Composer` service: `SetGhostText`/`ClearGhostText` replace painting the DOM
//   placeholder, and accept runs from two commands bound to Tab and Right Arrow whose `enabled` callback is `canAccept`
//   (the 2.5 keydown capture). Nothing is inserted unless the composer is focused, empty and not composing.
// - Server calls go through `Server.RequestAsync` with the session's folder as the location, to the same endpoints the
//   2.5 SDK client used: GET /api/model, /api/model/default, /api/agent, /api/provider,
//   /api/session/<id>/message and POST /api/experimental/generate/text (stateless: no session is created).
// - RequestAsync takes no abort signal, so a cancelled run is dropped by its cadence token, as 2.5 already did for a
//   reply that arrived after a newer request.
// - The completion trigger is the server's `session.execution.succeeded` event (2.5 read the same event from the
//   server data bus); duplicate deliveries are dropped by event id, as in 2.5.
// - The automatic choice is a free model of the chat's server (src/free-model.ts; owner, 2026-12-22), not the server's
//   small model, which can cost money. One that refuses is followed by the next free one, never by a paid one.
import { createCadence, type DispatchInput } from "./desktop-cadence"
import { modelOptions, modelOptionValue, modelWithVariant, specForPick, variantChoice, variantForChoice, variantOptions } from "./desktop-model-picker"
import {
  applySettingsPatch,
  DEBOUNCE_MS,
  DESKTOP_SETTINGS_DEFAULTS,
  effectiveSettings,
  INTERVAL_SECONDS,
  MAX_CHARS,
  migrateSettings,
  modelLabel,
  parseModelSpec,
  type DesktopSettings,
} from "./desktop-settings"
import { desktopErrorMessage, withColdStartRetry } from "./desktop-generate"
import { createFreePicker, type PricedModel } from "./free-model"
import { generateSuggestion } from "./stateless"
import { createCatalog, isEcho, isModelNotListed, isNoSmallModel, isNone, NO_SMALL_MODEL, normalize, resolveExplicitModel, type SuggestionModel } from "./text"
import { buildTranscript, lastUserText, suggestionPrompt } from "./transcript"

export {
  applySettingsPatch, DEBOUNCE_MS, DESKTOP_SETTINGS_DEFAULTS, effectiveSettings, INTERVAL_SECONDS, MAX_CHARS, migrateSettings,
  modelLabel, modelOptions, modelOptionValue, modelWithVariant, parseModelSpec, specForPick, variantChoice, variantForChoice,
  variantOptions,
}

export const SETTINGS_PAGE = "ghost"
export const RECENT_MESSAGES = 10
/** Free models asked for one suggestion before Ghost reports the refusal. */
export const FREE_ATTEMPTS = 3
export const SYSTEM = [
  "You ghost-write the next message the USER will type in this coding session.",
  "Write in the user's own voice: match the tone, brevity, bluntness and vocabulary of their recent messages.",
  "Prefer a terse direct instruction, correction, verdict or question. Never assistant-style prose.",
  "No offers to help, no summaries, no recap, no politeness, no quotes, no markdown, no explanation.",
  "One message, at most about 20 words. Read the last assistant message and write what this user most plausibly types next.",
  "Reply NONE only when nothing sensible follows.",
].join(" ")
export const STYLE = "The user's recent messages show their voice. Copy that voice, not the assistant's."

export type Reply = { ok: boolean; status: number; json?: any; text?: string; error?: string }
export type RequestOptions = { server?: string; directory?: string; timeout?: number }
export type Request = (method: "GET" | "POST", path: string, body?: unknown, options?: RequestOptions) => Promise<Reply>
export type RoutedSession = {
  id: string
  serverId: string
  directory?: string
  busy?: boolean
  status?: string
  providerId?: string
  modelId?: string
  agent?: string
}
export type ComposerLike = {
  Active(): boolean
  Text(): string
  Focused(): boolean
  Composing?(): boolean
  SetGhostText(text?: string): void
  ClearGhostText(): void
  InsertText(text: string): void
}
export type Status = { kind: "idle" | "ok" | "empty" | "skipped" | "error"; message: string; at?: number }
export type GhostDeps = {
  request: Request
  routed(): RoutedSession | null | undefined
  composer: ComposerLike
  store: { Get(): unknown; Set(value: unknown): void }
  options?: Record<string, unknown>
  toast?(spec: { title: string; description?: string; variant?: "default" | "success" | "error"; duration?: number }): void
  log?(line: string): void
  now?(): number
  schedule?(run: () => void, ms: number): unknown
  cancelSchedule?(handle: unknown): void
  /** Called whenever something the Settings page shows changes. */
  changed?(): void
  /** Called with the text this plugin shows in the composer ("" when none), so host-tracked state can follow it. */
  painted?(text: string): void
}

/** The server's JSON for a list or object: `{ data }` envelopes are unwrapped. */
export function unwrap(json: any): any {
  return json && typeof json === "object" && !Array.isArray(json) && "data" in json ? json.data : json
}

/** The failure a reply names, shaped like the 2.5 SDK client's error (its `message` is what the helpers match). */
export function replyError(reply: Reply, what: string): Error {
  const body = reply.json
  const pick = (value: any) => (typeof value === "string" && value ? value : undefined)
  const message = pick(body?.message) ?? pick(body?.error?.message) ?? pick(body?.data?.message) ?? pick(body?.error) ??
    pick(reply.error) ?? `${what} failed (${reply.status || "no answer"})`
  return new Error(message.slice(0, 300))
}

/** A location that names its server: Settings hides the chat, so the routed session cannot say whose models to list. */
type ServerLocation = { directory?: string; server?: string }

/** The 2.5 SDK client calls Ghost's helpers make, answered with Server.RequestAsync on the location's server. */
export function serverClient(request: Request, server: () => string) {
  const get = async (path: string, location?: ServerLocation) => {
    const reply = await request("GET", path, undefined, { server: location?.server ?? server(), directory: location?.directory })
    if (!reply.ok) throw replyError(reply, path)
    return { data: unwrap(reply.json) }
  }
  return {
    model: {
      list: (input: { location?: ServerLocation }) => get("/api/model", input?.location),
    },
    provider: { list: (input: { location?: ServerLocation }) => get("/api/provider", input?.location) },
    generate: {
      async text(input: { prompt: string; model: unknown }) {
        const reply = await request("POST", "/api/experimental/generate/text", { prompt: input.prompt, model: input.model },
          { server: server(), timeout: 120 })
        if (!reply.ok) throw replyError(reply, "Suggestion request")
        return unwrap(reply.json) ?? {}
      },
    },
  }
}

let unnamed = 0
/**
 * The session id and an id for one `session.execution.succeeded` delivery, whatever envelope the host passes. The
 * event id (or durable sequence) lets a repeated delivery be dropped; without either, every delivery counts as new,
 * so a missing id can never suppress a later completion.
 */
export function completionOf(event: { data?: any; serverId?: string }): { sessionID: string; id: string } | undefined {
  const payload = event?.data
  const sessionID = payload?.data?.sessionID ?? payload?.sessionID
  if (typeof sessionID !== "string" || !sessionID) return undefined
  const durable = payload?.durable
  const id = typeof payload?.id === "string" && payload.id ? payload.id
    : durable && durable.aggregateID !== undefined && durable.seq !== undefined ? `${durable.aggregateID}:${durable.seq}`
    : `unnamed:${++unnamed}`
  return { sessionID, id }
}

export const sessionKey = (session: RoutedSession | null | undefined) => (session ? `${session.serverId}\n${session.id}` : "")

export function createGhost(deps: GhostDeps) {
  const now = deps.now ?? (() => Date.now())
  const log = (line: string) => deps.log?.(`[ghost] ${line}`)
  const changed = () => deps.changed?.()
  const options = deps.options ?? {}
  const stored = (): DesktopSettings => migrateSettings(deps.store.Get(), options as never)
  const settings = () => effectiveSettings(stored(), options as never)
  if ((deps.store.Get() as { version?: number } | undefined)?.version !== 1) deps.store.Set(stored())

  const client = serverClient(deps.request, () => deps.routed()?.serverId ?? "local")
  const catalog = createCatalog(client as never, undefined, now)
  const free = createFreePicker(now)
  const generator = withColdStartRetry(client as never, undefined, undefined, (attempt) =>
    log(`request retry reason=cold-model-not-found attempt=${attempt}`))
  const errorMessage = (error: unknown) => desktopErrorMessage(error, isNoSmallModel, isModelNotListed)

  let status: Status = { kind: "idle", message: "No suggestion yet" }
  let modelProblem: string | undefined
  let suggestion: { key: string; text: string } | undefined
  let current = ""
  let lastKey = ""
  let busy = false
  let painted = ""
  let disposed = false

  // The first failure of each kind is always shown; repeats stay quiet unless "Event toasts" is on (as in 2.5).
  const warned = new Set<string>()
  const noteStatus = (next: Status, line?: string) => {
    status = { ...next, at: now() }
    if (line) log(line)
    if (next.kind === "ok") warned.clear()
    const runtime = settings()
    if (next.kind === "error" && !runtime.diagnostics && !warned.has(next.message)) {
      if (warned.size >= 20) warned.clear()
      warned.add(next.message)
      deps.toast?.({ title: "Ghost cannot suggest", description: next.message, variant: "error" })
    }
    if (runtime.diagnostics) {
      deps.toast?.({ title: "Ghost", description: next.message, duration: 4000,
        variant: next.kind === "error" ? "error" : next.kind === "ok" ? "success" : "default" })
    }
    changed()
  }

  const routedKey = () => sessionKey(deps.routed())
  const draft = () => { try { return deps.composer.Text() ?? "" } catch { return "" } }
  const composing = () => { try { return !!deps.composer.Composing?.() } catch { return false } }

  const eligible = () => {
    const session = deps.routed()
    if (!session || routedKey() !== current) return false
    try { if (!deps.composer.Active()) return false } catch { return false }
    if (session.busy || (session.status && session.status !== "idle")) return false
    return draft().trim() === ""
  }

  const visible = () => {
    if (!settings().enabled) return ""
    return suggestion && suggestion.key === routedKey() ? suggestion.text : ""
  }

  /** Shows the retained suggestion only in an empty composer; clears what this plugin showed otherwise. */
  const paint = () => {
    if (disposed) return
    const text = visible()
    const show = text && draft().trim() === "" ? text : ""
    if (show === painted) return
    painted = show
    deps.painted?.(show)
    try {
      if (show) deps.composer.SetGhostText(show)
      else deps.composer.ClearGhostText()
    } catch { /* no composer on this screen */ }
  }

  /** The models to ask, in order: the configured one alone, or the server's free ones. */
  const candidates = async (session: RoutedSession, signal: AbortSignal): Promise<SuggestionModel[]> => {
    const location = { directory: session.directory ?? "", server: session.serverId }
    const { configuredModel } = settings()
    if (configuredModel) {
      const model = await resolveExplicitModel(client as never, location as never, signal, configuredModel, catalog)
      return model ? [model] : []
    }
    let listed = await catalog.list(location as never, signal)
    let models = freeModelsFor(listed.models as never, session)
    // A cached list can predate a newly connected provider: check a fresh one before saying there is none.
    if (!models.length && listed.cached) {
      listed = await catalog.list(location as never, signal, true)
      models = freeModelsFor(listed.models as never, session)
    }
    return models.slice(0, FREE_ATTEMPTS)
  }
  const freeModelsFor = (models: readonly PricedModel[], session: RoutedSession) => free.order(models, session.providerId)

  const messages = async (session: RoutedSession) => {
    const reply = await deps.request("GET", `/api/session/${encodeURIComponent(session.id)}/message?limit=${RECENT_MESSAGES * 3}&order=desc`,
      undefined, { server: session.serverId, directory: session.directory })
    if (!reply.ok) throw replyError(reply, "Reading the conversation")
    const list = unwrap(reply.json)
    const items = Array.isArray(list) ? list : Array.isArray(list?.items) ? list.items : []
    return items.slice().reverse()
  }

  const runGeneration = async (input: DispatchInput) => {
    const session = deps.routed()
    if (!session || input.sessionKey !== current) return
    if (!eligible()) {
      noteStatus({ kind: "skipped", message: "Composer is not empty and idle" }, "skip reason=ineligible")
      return
    }
    const runtime = settings()
    const started = now()
    const tried: SuggestionModel[] = []
    busy = true
    changed()
    try {
      const list = await messages(session)
      if (input.signal.aborted || !cadence.isCurrent(input.token)) return
      const transcript = buildTranscript(list as never, RECENT_MESSAGES)
      if (!transcript) {
        noteStatus({ kind: "skipped", message: "No conversation to suggest from" }, `skip reason=empty-session session=${session.id}`)
        return
      }
      if (!session.directory) {
        noteStatus({ kind: "skipped", message: "Waiting for the session location" }, "skip reason=location")
        return
      }
      const automatic = !runtime.configuredModel
      const queue = await candidates(session, input.signal)
      if (input.signal.aborted || !cadence.isCurrent(input.token)) return
      if (!queue.length) throw new Error(NO_SMALL_MODEL)
      const example = lastUserText(list as never)
      const system = example ? `${SYSTEM}\n\n${STYLE}\n- ${example.slice(0, 300)}` : SYSTEM
      const prompt = suggestionPrompt(system, transcript, runtime.maxChars)
      let model = queue[0]!
      let failure: string | undefined
      let raw: string | undefined
      for (let next: SuggestionModel | undefined = model; next;) {
        model = next
        next = undefined
        failure = undefined
        log(`request start reason=${input.reason} model=${modelLabel(model)} token=${input.token}`)
        raw = await generateSuggestion(generator as never, prompt, model, input.signal,
          (error) => { failure = errorMessage(error) }, () => cadence.isCurrent(input.token))
        if (!cadence.isCurrent(input.token)) {
          log(`request dropped reason=stale token=${input.token}`)
          return
        }
        if (failure && automatic) {
          free.refused(model, failure)
          tried.push(model)
          log(`free model refused model=${modelLabel(model)} detail=${failure}`)
          if (tried.length < FREE_ATTEMPTS) next = (await candidates(session, input.signal)).find((item) => !free.isAside(item) && !tried.some((was) => modelLabel(was) === modelLabel(item)))
          if (input.signal.aborted || !cadence.isCurrent(input.token)) return
        }
      }
      if (failure && automatic) failure = tried.length > 1 ? `${tried.length} free models refused. The last one said: ${failure}` : `${modelLabel(model)} refused: ${failure}`
      if (failure) {
        noteStatus({ kind: "error", message: failure }, `request done outcome=error ms=${now() - started} detail=${failure}`)
        return
      }
      const text = raw ? normalize(raw, runtime.maxChars) : undefined
      if (!text) {
        noteStatus({ kind: "empty", message: raw && isNone(raw) ? "The model had no suggestion" : "The model returned nothing" },
          `request done outcome=empty ms=${now() - started}`)
        return
      }
      const previous = lastUserText(list as never)
      if (previous && isEcho(text, previous)) {
        noteStatus({ kind: "empty", message: "Suggestion repeated your last message" }, `request done outcome=echo ms=${now() - started}`)
        return
      }
      suggestion = { key: current, text }
      modelProblem = undefined
      noteStatus({ kind: "ok", message: `Suggested ${text.length} characters` },
        `request done outcome=ok chars=${text.length} ms=${now() - started} model=${modelLabel(model)}`)
      paint()
    } catch (error) {
      // A cancelled run can still fail on its way out; that is not a result.
      if (!cadence.isCurrent(input.token)) return
      const message = errorMessage(error)
      if (isModelNotListed(error)) modelProblem = (error as { model: string }).model
      noteStatus({ kind: "error", message }, `request failed ms=${now() - started} detail=${message}`)
    } finally {
      busy = false
      changed()
    }
  }

  const cadence = createCadence({
    now,
    schedule: (run, ms) => (deps.schedule ?? ((r: () => void, t: number) => setTimeout(r, t)))(run, ms) as number,
    cancelSchedule: (handle) => (deps.cancelSchedule ?? ((h: unknown) => clearTimeout(h as never)))(handle),
    settings: () => {
      const runtime = settings()
      return { enabled: runtime.enabled, automatic: runtime.automatic, intervalMs: runtime.intervalMs, debounceMs: runtime.debounceMs }
    },
    eligible,
    dispatch: runGeneration,
    onDecision: (decision) => log(`skip reason=${decision.reason}`),
  })

  /** Tab or Right Arrow may accept: a visible suggestion, a focused empty composer, no IME composition. */
  const canAccept = () => {
    if (disposed || !visible()) return false
    try { if (!deps.composer.Active() || !deps.composer.Focused()) return false } catch { return false }
    return !composing() && draft().trim() === ""
  }

  /** Inserts the suggestion as editable text (never submits). Returns false so the key reaches the host otherwise. */
  const accept = () => {
    if (!canAccept()) return false
    const value = visible()
    try { deps.composer.InsertText(value) } catch { return false }
    suggestion = undefined
    painted = ""
    deps.painted?.("")
    try { deps.composer.ClearGhostText() } catch { /* already cleared by the edit */ }
    noteStatus({ kind: "ok", message: "Inserted the suggestion" }, `accept chars=${value.length}`)
    return true
  }

  /** The routed session changed: cancel work; another session drops the retained suggestion and status (2.5). */
  const routeChanged = () => {
    const key = routedKey()
    if (key === current) return
    cadence.cancel()
    current = key
    if (key && key !== lastKey) {
      suggestion = undefined
      status = { kind: "idle", message: "Waiting for a finished reply" }
    }
    if (key) lastKey = key
    painted = "\u0000" // force a repaint for the new screen
    paint()
    changed()
  }

  /** Typing or pasting cancels pending work and hides the preview; an empty draft shows the retained one again. */
  const textChanged = (text?: string) => {
    if ((text ?? draft()).trim()) cadence.cancel()
    painted = "\u0000"
    paint()
  }

  let lastRoute = `${stored().enabled}|${stored().modelMode}|${stored().model}`
  /** Settings changed (here or in another window): a different route drops the retained suggestion. */
  const settingsChanged = () => {
    cadence.settingsChanged()
    const value = stored()
    const route = `${value.enabled}|${value.modelMode}|${value.model}`
    if (route !== lastRoute) {
      cadence.cancel()
      suggestion = undefined
      painted = "\u0000"
      paint()
    }
    lastRoute = route
    changed()
  }

  /** A session changed: when the visible one starts a turn, pending work stops and the old suggestion is dropped. */
  const sessionChanged = (session: RoutedSession | null | undefined) => {
    const routed = deps.routed()
    if (!session || !routed || session.id !== routed.id || session.serverId !== routed.serverId) return
    if (!session.busy && (!session.status || session.status === "idle")) return
    cadence.cancel()
    if (suggestion) {
      suggestion = undefined
      painted = "\u0000"
      paint()
    }
  }

  /** One `session.execution.succeeded` event: schedule an automatic suggestion when it is the visible session's. */
  const succeeded = (event: { data?: any; serverId?: string }) => {
    const done = completionOf(event)
    const session = deps.routed()
    if (!done || !session || session.id !== done.sessionID) return
    if (event.serverId && event.serverId !== session.serverId) return
    cadence.succeeded(done.id, sessionKey(session))
  }

  /** The Ghost command: insert the visible suggestion, or ask for one now. */
  const suggestNow = () => {
    if (!settings().enabled) {
      noteStatus({ kind: "skipped", message: "Ghost is turned off in Settings" }, "skip reason=disabled source=command")
      return
    }
    // 2.5 parity: a showing suggestion is inserted when it can be, and is never replaced by a new request.
    if (visible()) {
      accept()
      return
    }
    const key = routedKey()
    if (key) cadence.manual(key)
  }

  const apply = (patch: Record<string, unknown>) => {
    const result = applySettingsPatch(stored(), patch as never)
    if (!result.ok) return result
    deps.store.Set(result.value)
    settingsChanged()
    return result
  }

  /** The plugin's own `model` option, when it names one. */
  const pluginModel = () => effectiveSettings({ ...stored(), modelMode: "inherit" }, options as never).configuredModel

  /** The configured model when the last attempt found the server no longer lists it (2.5 missingModel). */
  const missingModel = () => {
    const configured = settings().configuredModel
    const label = configured ? `${configured.providerID}/${configured.modelID}` : ""
    return label && modelProblem === label ? label : undefined
  }

  const models = async (session: RoutedSession, fresh: boolean) => {
    const location = { directory: session.directory ?? "", server: session.serverId }
    const signal = new AbortController().signal
    const providers = client.provider.list({ location }).then((r) => (Array.isArray(r.data) ? r.data : r.data?.all ?? []), () => [])
    const [{ models: list }, names] = await Promise.all([catalog.list(location as never, signal, fresh), providers])
    return { models: modelOptions(list as never, names as never), listed: list as unknown as readonly PricedModel[] }
  }

  routeChanged()
  log(`desktop ready mode=${settings().modelSource ?? ""} automatic=${settings().automatic}`)

  return {
    stored, settings, apply, status: () => status, busy: () => busy, missingModel, pluginModel, visible, canAccept, accept, suggestNow,
    routeChanged, textChanged, settingsChanged, sessionChanged, succeeded, models, paint, now,
    /** The free model the next automatic suggestion asks first, or undefined when the list has none. */
    freeModel: (models: readonly PricedModel[], session: RoutedSession): SuggestionModel | undefined => freeModelsFor(models, session)[0],
    state: () => cadence.state(),
    dispose() {
      disposed = true
      cadence.dispose()
      deps.painted?.("")
      try { deps.composer.ClearGhostText() } catch { /* window closing */ }
      log("desktop stopped")
    },
  }
}

export type Ghost = ReturnType<typeof createGhost>

// ---- Settings page logic (drawn by gui/init.js) ----

export const MODEL_MODES = [
  { value: "inherit", label: "Plugin setting, else automatic" },
  { value: "auto", label: "Automatic free model" },
  { value: "explicit", label: "Explicit model" },
]
export const INTERVAL_CHOICES = [10, 30, 60, 120, 300, 600]
export const DEBOUNCE_CHOICES = [0, 250, 500, 1000, 2000]
export const MAX_CHARS_CHOICES = [80, 120, 160, 240]

const withSaved = (choices: number[], saved: number) => (choices.includes(saved) ? choices : [...choices, saved].sort((a, b) => a - b))
export const intervalOptions = (saved: number) =>
  withSaved(INTERVAL_CHOICES, saved).map((seconds) => ({ value: String(seconds), label: seconds < 60 || seconds % 60 ? `${seconds} seconds` : seconds === 60 ? "1 minute" : `${seconds / 60} minutes` }))
export const debounceOptions = (saved: number) =>
  withSaved(DEBOUNCE_CHOICES, saved).map((ms) => ({ value: String(ms), label: ms === 0 ? "No wait" : ms < 1000 ? `${ms} ms` : ms === 1000 ? "1 second" : `${ms / 1000} seconds` }))
export const lengthOptions = (saved: number) =>
  withSaved(MAX_CHARS_CHOICES, saved).map((chars) => ({ value: String(chars), label: `${chars} characters` }))

export type SelectSpec = { title: string; placeholder?: string; value?: string; options: { value: string; label: string; description?: string; group?: string }[] }
export type MenuSpec = { anchorKey: string; label: string; align?: "start" | "end"; items: { id: string; title: string; detail?: string; enabled?: boolean; checked?: boolean }[] }
type PickerModels = ReturnType<typeof modelOptions>
type Catalog = { key: string; attempt: number; status: "loading" | "error" } |
  { key: string; attempt: number; status: "ready"; models: PickerModels; listed: readonly PricedModel[]; at: number }
/** The open page reads the list again when it is older than this, so a newly connected provider shows up. */
export const LIST_FRESH_MS = 30_000
export const NO_FREE_MODEL = "This chat's server lists no free model."

/**
 * The Model section's state: the catalog for the last routed chat (Settings can hide the chat), the chosen model, the
 * picker dialog and the variant. Mirrors the 2.5 GhostSettingsPage, with stale replies dropped by target and attempt.
 */
export function createModelPicker(ghost: Ghost, deps: {
  target(): RoutedSession | null | undefined
  select(spec: SelectSpec): Promise<string | null>
  menu(spec: MenuSpec): Promise<string | null | undefined>
  changed(): void
}) {
  let attempt = 0
  let catalog: Catalog | undefined
  let picking = false
  let refreshing = false
  let dialogError = false
  let error = ""
  let revision = 0

  const targetKey = () => {
    const session = deps.target()
    return session && session.directory ? JSON.stringify([sessionKey(session), session.directory]) : ""
  }
  const current = () => (catalog && catalog.key === targetKey() && catalog.attempt === attempt ? catalog : undefined)

  /** Starts loading the catalog when the target or attempt changed. Safe to call from every draw. */
  const ensure = () => {
    const key = targetKey()
    if (!key) return
    const session = deps.target()!
    const shown = current()
    if (shown) {
      if (shown.status !== "ready" || picking || refreshing || ghost.now() - shown.at < LIST_FRESH_MS) return
      refreshing = true
      const later = (next: Catalog) => { refreshing = false; if (catalog === shown) { if (!picking) catalog = next; deps.changed() } }
      // A failed refresh keeps the list that is showing.
      ghost.models(session, true).then((loaded) => later({ ...shown, ...loaded, at: ghost.now() }), () => later({ ...shown, at: ghost.now() }))
      return
    }
    const mine: Catalog = { key, attempt, status: "loading" }
    catalog = mine
    dialogError = false
    error = ""
    ghost.models(session, attempt > 0).then(
      (loaded) => { if (catalog === mine) { catalog = { key, attempt: mine.attempt, status: "ready", ...loaded, at: ghost.now() }; deps.changed() } },
      () => { if (catalog === mine) { catalog = { key, attempt: mine.attempt, status: "error" }; deps.changed() } },
    )
  }

  const saved = () => parseModelSpec(ghost.stored().model)
  const baseSpec = () => { const model = saved(); return model ? `${model.providerID}/${model.modelID}` : "" }
  const chosen = () => { const state = current(); return state?.status === "ready" ? state.models.find(({ spec }) => spec === baseSpec()) : undefined }
  const unknown = () => current()?.status === "ready" && !!saved() && !chosen()
  const available = () => { const state = current(); return state?.status === "ready" && (state.models.length > 0 || unknown()) ? state : undefined }

  const apply = (patch: Record<string, unknown>) => {
    const result = ghost.apply(patch) as { ok: boolean; errors?: Record<string, string> }
    if (!result.ok) error = result.errors?.model ?? result.errors?.modelMode ?? "The model could not be saved."
    deps.changed()
    return result.ok
  }

  const pick = async () => {
    if (picking) return
    error = ""
    const list = available()
    if (!list) { error = "Open a chat to load models."; deps.changed(); return }
    const previous = ghost.stored()
    const mine = ++revision
    const savedOption = unknown() ? { label: previous.model, value: modelOptionValue(previous.model), group: saved()!.providerID, description: "Not in the current model list" } : undefined
    const options = [...(savedOption ? [savedOption] : []), ...list.models.map(({ option }) => ({ label: option.title, value: option.value, group: option.group, description: option.description }))]
    const still = () => available() === list && mine === revision && ghost.stored().model === previous.model && ghost.stored().modelMode === previous.modelMode
    dialogError = false
    picking = true
    deps.changed()
    let value: string | null = null
    try {
      value = await deps.select({ title: "Suggestion model", placeholder: "Search models", value: savedOption?.value ?? chosen()?.option.value, options })
    } catch {
      if (still()) dialogError = true
    } finally {
      picking = false
      deps.changed()
    }
    if (!still() || !value || !options.some((option) => option.value === value)) return
    const picked = list.models.find(({ option }) => option.value === value)
    const model = picked && picked !== chosen() ? specForPick(picked, saved()?.variant) : previous.model
    apply({ modelMode: "explicit", model })
  }

  const setMode = (mode: string) => {
    error = ""
    if (mode === "explicit" && !ghost.stored().model) return void pick()
    revision++
    apply({ modelMode: mode })
  }

  /** The free model the automatic choice asks first; null when the server lists none; undefined while unknown. */
  const free = () => {
    const state = current()
    return state?.status === "ready" ? ghost.freeModel(state.listed, deps.target()!) ?? null : undefined
  }

  /** The Source menu. A choice that would use a free model is greyed out, with the reason, when there is none. */
  const modes = () => {
    const none = free() === null
    const mode = ghost.stored().modelMode
    return MODEL_MODES.map(({ value, label }) => {
      const off = none && (value === "auto" || (value === "inherit" && !ghost.pluginModel()))
      return { id: value, title: label, checked: value === mode, ...(off ? { enabled: false, detail: "No free model" } : {}) }
    })
  }

  const openModes = async (anchorKey: string) => {
    const picked = await deps.menu({ anchorKey, label: "Model source", align: "end", items: modes() })
    if (picked && modes().some((item) => item.id === picked && item.enabled !== false)) setMode(picked)
  }

  const describeMode = () => free() === null
    ? `Which model writes suggestions. Automatic free model is greyed out: this chat's server lists no free model.`
    : "Which model writes suggestions."

  const setVariant = (value: string) => {
    const model = chosen()
    if (!model) return
    const variant = variantForChoice(model.variants, value)
    if (variant === undefined) return
    revision++
    error = ""
    apply({ model: modelWithVariant(model.spec, variant) })
  }

  /** The picker button's words: the chosen model's name, or what to do next. Never a placeholder dash. */
  const buttonText = () => chosen()?.option.title || ghost.stored().model || "Choose a model"

  /** The Explicit model row's description: what it is for, then the one problem that applies. */
  const describe = () => {
    const lines = ["Used when Source is Explicit model."]
    const state = current()
    if (!targetKey()) lines.push("Open a chat to load its server's models.")
    else if (state?.status === "error") lines.push("Models could not be loaded. Press Retry.")
    else if (state?.status === "ready" && !available()) lines.push("This server lists no chat models. Connect a provider under Settings, Providers.")
    // A withdrawn model is already named in red under In use; say it once.
    else if (unknown() && !ghost.missingModel()) lines.push(`${ghost.stored().model} is not in the current model list.`)
    if (dialogError) lines.push("The model list could not be opened.")
    if (error) lines.push(error)
    return lines.join(" ")
  }

  /** The catalog's name for a model, with its variant ("Acme Mini, low"), when the loaded list has it. */
  const nameOf = (model: { providerID: string; modelID: string; variant?: string } | undefined) => {
    const state = current()
    if (!model || state?.status !== "ready") return undefined
    const found = state.models.find(({ spec }) => spec === `${model.providerID}/${model.modelID}`)
    return found ? (model.variant ? `${found.option.title}, ${model.variant}` : found.option.title) : undefined
  }

  return {
    ensure, pick, setMode, setVariant, buttonText, describe, chosen, unknown, nameOf, free, modes, openModes, describeMode,
    modeText: () => MODEL_MODES.find(({ value }) => value === ghost.stored().modelMode)!.label,
    loading: () => !!targetKey() && (!current() || current()!.status === "loading"),
    failed: () => current()?.status === "error",
    available: () => !!available(),
    picking: () => picking,
    retry: () => { attempt++; deps.changed() },
    variants: () => { const model = chosen(); return model && model.variants.length ? variantOptions(model.variants, saved()?.variant) : undefined },
    variant: () => variantChoice(saved()?.variant),
  }
}

/** The Effective model row: what the next suggestion will use, and the withdrawn-model alert (2.5 card 40). */
export function effectiveText(ghost: Ghost, nameOf: (model: { providerID: string; modelID: string; variant?: string } | undefined) => string | undefined = () => undefined,
  free?: SuggestionModel | null) {
  const missing = ghost.missingModel()
  if (missing) return { value: missing, description: `${missing} is no longer available, so Ghost cannot suggest. Choose another model.`, danger: true }
  const runtime = ghost.settings()
  if (runtime.modelSource === "auto") {
    if (free === null) return { value: "No free model", description: `${NO_FREE_MODEL} Ghost cannot suggest until you choose an Explicit model or connect a provider that has one.`, danger: true }
    return { value: free ? nameOf(free) ?? modelLabel(free) : modelLabel(undefined), danger: false,
      description: "A free model from the chat's server. If it refuses, Ghost tries another free one, never a paid one." }
  }
  const source = runtime.modelSource === "settings" ? "Your explicit choice." : "From the plugin's model setting in opencode.json."
  const value = nameOf(runtime.configuredModel) ?? modelLabel(runtime.configuredModel)
  return { value, description: `${source} Ghost never falls back to another model.`, danger: false }
}

/** The Last result row: the status in words, with guidance before anything has happened. */
export function statusText(ghost: Ghost) {
  const status = ghost.status()
  if (ghost.busy()) return "Writing a suggestion…"
  if (!ghost.settings().enabled) return "Off. Turn on Show suggestions to get one."
  if (status.kind === "idle") return ghost.settings().automatic
    ? "None yet. One appears after the next finished reply, or press Ctrl+Shift+G."
    : "None yet. Press Ctrl+Shift+G in a chat to ask for one."
  return status.message
}
