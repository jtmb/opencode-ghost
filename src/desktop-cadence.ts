export type CadenceSettings = {
  enabled: boolean
  automatic: boolean
  intervalMs: number
  debounceMs: number
}

export type DispatchInput = {
  sessionKey: string
  reason: "automatic" | "manual"
  token: number
  signal: AbortSignal
}

export type VisibleSession = { id: string; key: string; server: { id: string } }

/**
 * Which visible session a finished execution belongs to, read at event time.
 * One subscription serves every session on a server, so the session that was
 * visible when it subscribed must never be used to filter later events.
 */
export function completionTarget(
  event: { data: { sessionID: string } },
  serverID: string,
  visible: VisibleSession | undefined,
): string | undefined {
  if (!visible || visible.server.id !== serverID || visible.id !== event.data.sessionID) return undefined
  return visible.key
}

export type CadenceDeps = {
  now(): number
  schedule(run: () => void, ms: number): number
  cancelSchedule(handle: number): void
  settings(): CadenceSettings
  eligible(sessionKey: string): boolean
  dispatch(input: DispatchInput): Promise<void>
  /** Optional decision trace for diagnostics; never includes prompt or suggestion text. */
  onDecision?(decision: { kind: "skip"; reason: string; sessionKey?: string }): void
}

export type CadenceState = {
  pending: boolean
  inFlight: boolean
  lastAutomaticAt: number | undefined
  token: number
  seen: number
}

export const SEEN_COMPLETIONS_LIMIT = 1024

/**
 * Desktop suggestion cadence: one cancellable debounce after an eligible
 * successful execution, and at most one automatic dispatch per interval.
 * No timer dispatches on its own â€” an eligible completion must arrive after
 * the interval has elapsed. Manual requests skip the interval, never the
 * single-flight or eligibility gates.
 */
export function createCadence(deps: CadenceDeps) {
  const seen = new Set<string>()
  const order: string[] = []
  let pendingHandle: number | undefined
  let pendingSession: string | undefined
  let inFlight = false
  let controller: AbortController | undefined
  let currentToken = 0
  let tokenSeq = 0
  let lastAutomaticAt: number | undefined
  let disposed = false

  const settings = () => deps.settings()
  const skip = (reason: string, sessionKey?: string) => deps.onDecision?.({ kind: "skip", reason, sessionKey })

  const clearPending = () => {
    if (pendingHandle !== undefined) deps.cancelSchedule(pendingHandle)
    pendingHandle = undefined
    pendingSession = undefined
  }

  const invalidate = () => {
    currentToken = 0
    controller?.abort()
    controller = undefined
    inFlight = false
  }

  const remember = (id: string) => {
    seen.add(id)
    order.push(id)
    if (order.length > SEEN_COMPLETIONS_LIMIT) {
      const oldest = order.shift()
      if (oldest !== undefined) seen.delete(oldest)
    }
  }

  const intervalOpen = () => {
    const { intervalMs } = settings()
    if (lastAutomaticAt === undefined) return true
    return deps.now() - lastAutomaticAt >= intervalMs
  }

  const run = (sessionKey: string, reason: "automatic" | "manual") => {
    const token = ++tokenSeq
    currentToken = token
    inFlight = true
    controller = new AbortController()
    const signal = controller.signal
    void deps
      .dispatch({ sessionKey, reason, token, signal })
      .catch(() => undefined)
      .finally(() => {
        if (currentToken === token) {
          inFlight = false
          controller = undefined
        }
      })
  }

  const fire = () => {
    const sessionKey = pendingSession
    pendingHandle = undefined
    pendingSession = undefined
    if (disposed || sessionKey === undefined) return
    const { enabled, automatic } = settings()
    if (!enabled || !automatic) { skip(enabled ? "manual-only" : "disabled", sessionKey); return }
    if (inFlight) { skip("busy", sessionKey); return }
    if (!intervalOpen()) { skip("interval", sessionKey); return }
    if (!deps.eligible(sessionKey)) { skip("ineligible", sessionKey); return }
    lastAutomaticAt = deps.now()
    run(sessionKey, "automatic")
  }

  return {
    /** Call for every successful execution; duplicate ids never schedule twice. */
    succeeded(eventID: string, sessionKey: string) {
      if (disposed || !eventID || !sessionKey) return
      if (seen.has(eventID)) { skip("duplicate", sessionKey); return }
      remember(eventID)
      const { enabled, automatic, debounceMs } = settings()
      if (!enabled || !automatic) { skip(enabled ? "manual-only" : "disabled", sessionKey); return }
      if (inFlight) { skip("busy", sessionKey); return }
      if (!intervalOpen()) { skip("interval", sessionKey); return }
      clearPending()
      pendingSession = sessionKey
      pendingHandle = deps.schedule(fire, debounceMs)
    },

    /** Explicit request: bypasses the interval and the debounce, not eligibility. */
    manual(sessionKey: string) {
      if (disposed) return
      const { enabled } = settings()
      if (!enabled) { skip("disabled", sessionKey); return }
      clearPending()
      if (inFlight) { skip("busy", sessionKey); return }
      if (!deps.eligible(sessionKey)) { skip("ineligible", sessionKey); return }
      run(sessionKey, "manual")
    },

    /** Cancel scheduled and in-flight work, e.g. typing, paste, session change or unload. */
    cancel() {
      clearPending()
      invalidate()
    },

    /** Re-read settings after a change; a closed gate cancels pending work. */
    settingsChanged() {
      const { enabled, automatic } = settings()
      if (!enabled || !automatic) clearPending()
    },

    isCurrent(token: number) {
      return token === currentToken && inFlight
    },

    state(): CadenceState {
      return {
        pending: pendingHandle !== undefined,
        inFlight,
        lastAutomaticAt,
        token: currentToken,
        seen: seen.size,
      }
    },

    dispose() {
      disposed = true
      this.cancel()
    },
  }
}

export type Cadence = ReturnType<typeof createCadence>
