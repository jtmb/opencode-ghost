import assert from "node:assert/strict"
import test from "node:test"

import { completionTarget, createCadence } from "../src/desktop-cadence.ts"

test("completions route to the session visible when they finish, not when Ghost subscribed", () => {
  const server = { id: "srv" }
  const first = { id: "ses_a", key: "srv:a", server }
  const second = { id: "ses_b", key: "srv:b", server }
  // Subscribed while `first` was visible; the user then switched to `second`.
  assert.equal(completionTarget({ data: { sessionID: "ses_b" } }, "srv", second), "srv:b")
  assert.equal(completionTarget({ data: { sessionID: "ses_a" } }, "srv", second), undefined, "a background session never triggers")
  assert.equal(completionTarget({ data: { sessionID: "ses_a" } }, "srv", first), "srv:a")
  assert.equal(completionTarget({ data: { sessionID: "ses_b" } }, "other", second), undefined, "another server's subscription ignores it")
  assert.equal(completionTarget({ data: { sessionID: "ses_b" } }, "srv", undefined), undefined, "nothing visible")
})

const flush = () => new Promise((resolve) => setImmediate(resolve))

function harness(overrides = {}) {
  let now = 0
  let seq = 0
  const timers = new Map()
  const dispatches = []
  let settings = { enabled: true, automatic: true, intervalMs: 60_000, debounceMs: 500, ...overrides.settings }
  let eligible = overrides.eligible ?? true
  let settle = overrides.settle ?? (() => Promise.resolve())
  const decisions = []
  const cadence = createCadence({
    now: () => now,
    schedule(run, ms) {
      const id = ++seq
      timers.set(id, { at: now + ms, run })
      return id
    },
    cancelSchedule(id) {
      timers.delete(id)
    },
    settings: () => settings,
    eligible: () => eligible,
    onDecision(decision) {
      decisions.push(decision)
    },
    async dispatch(input) {
      dispatches.push({ at: now, reason: input.reason, sessionKey: input.sessionKey, token: input.token })
      await settle(input)
    },
  })
  const advance = (ms) => {
    now += ms
    for (;;) {
      const due = [...timers.entries()].find(([, timer]) => timer.at <= now)
      if (!due) return
      timers.delete(due[0])
      due[1].run()
    }
  }
  return {
    cadence,
    dispatches,
    decisions,
    advance,
    get now() {
      return now
    },
    setSettings(next) {
      settings = { ...settings, ...next }
    },
    setEligible(value) {
      eligible = value
    },
    setSettle(fn) {
      settle = fn
    },
  }
}

test("waits for the debounce and dispatches once per eligible completion", async () => {
  const h = harness()
  h.cadence.succeeded("evt-1", "serverA\nses_1")
  h.advance(499)
  await flush()
  assert.equal(h.dispatches.length, 0, "no request before the debounce elapses")
  h.advance(1)
  await flush()
  assert.equal(h.dispatches.length, 1)
  assert.deepEqual(h.dispatches[0], { at: 500, reason: "automatic", sessionKey: "serverA\nses_1", token: 1 })
})

test("ignores duplicate completion ids", async () => {
  const h = harness()
  h.cadence.succeeded("evt-1", "s")
  h.advance(600)
  await flush()
  h.cadence.succeeded("evt-1", "s")
  h.advance(120_000)
  await flush()
  assert.equal(h.dispatches.length, 1)
})

test("records why a completion did not dispatch", async () => {
  const h = harness()
  h.cadence.succeeded("evt-1", "a")
  h.advance(500)
  await flush()
  assert.equal(h.dispatches.length, 1)

  h.cadence.succeeded("evt-1", "a")
  h.cadence.succeeded("evt-2", "a")
  assert.deepEqual(h.decisions.map((entry) => entry.reason), ["duplicate", "interval"])
})

test("does not run on idle, open or elapsed time alone", async () => {
  const h = harness()
  h.advance(600_000)
  await flush()
  assert.equal(h.dispatches.length, 0)
})

test("skips completions inside the interval, including after navigation", async () => {
  const h = harness()
  h.cadence.succeeded("evt-1", "a")
  h.advance(500)
  await flush()
  assert.equal(h.dispatches.length, 1, "first completion dispatches")

  h.cadence.succeeded("evt-2", "a")
  h.advance(30_000)
  await flush()
  assert.equal(h.dispatches.length, 1, "inside the 60s interval nothing dispatches")

  h.cadence.cancel()
  h.cadence.succeeded("evt-3", "b")
  h.advance(20_000)
  await flush()
  assert.equal(h.dispatches.length, 1, "navigating to another session inside the interval does not dispatch")

  h.advance(10_500)
  h.cadence.succeeded("evt-4", "b")
  h.advance(500)
  await flush()
  assert.equal(h.dispatches.length, 2, "a new completion after the interval dispatches")
  assert.equal(h.dispatches[1].sessionKey, "b")
})

test("manual requests bypass the interval but not single flight", async () => {
  let release
  const gate = new Promise((resolve) => (release = resolve))
  const h = harness({ settings: { automatic: false } })
  h.cadence.succeeded("evt-1", "a")
  h.advance(2_000)
  await flush()
  assert.equal(h.dispatches.length, 0, "automatic is off")

  h.cadence.manual("a")
  assert.equal(h.dispatches.length, 1)
  assert.equal(h.dispatches[0].reason, "manual")
  await flush()

  h.setSettle(() => gate)
  h.cadence.manual("a")
  h.cadence.manual("a")
  assert.equal(h.dispatches.length, 2, "one in-flight manual request at a time")
  release()
  await flush()
  h.cadence.manual("a")
  assert.equal(h.dispatches.length, 3, "after the in-flight request settles, manual works again")
})

test("a rejected request still consumes the automatic interval", async () => {
  const h = harness({ settle: () => Promise.reject(new Error("provider rejected")) })
  h.cadence.succeeded("evt-1", "a")
  h.advance(500)
  await flush()
  assert.equal(h.dispatches.length, 1)

  h.cadence.succeeded("evt-2", "a")
  h.advance(10_000)
  await flush()
  assert.equal(h.dispatches.length, 1, "failure still holds the interval closed")

  h.cadence.succeeded("evt-3", "a")
  h.advance(60_000)
  h.cadence.succeeded("evt-4", "a")
  h.advance(500)
  await flush()
  assert.equal(h.dispatches.length, 2, "a completion after the interval may try again")
})

test("reads interval and debounce from current settings", async () => {
  const h = harness()
  h.cadence.succeeded("evt-1", "a")
  h.advance(500)
  await flush()
  assert.equal(h.dispatches.length, 1)

  h.setSettings({ intervalMs: 10_000, debounceMs: 100 })
  h.advance(10_000)
  h.cadence.succeeded("evt-2", "a")
  h.advance(99)
  await flush()
  assert.equal(h.dispatches.length, 1)
  h.advance(1)
  await flush()
  assert.equal(h.dispatches.length, 2, "uses the new debounce")

  h.cadence.succeeded("evt-3", "a")
  h.advance(10_000)
  h.cadence.succeeded("evt-4", "a")
  h.advance(100)
  await flush()
  assert.equal(h.dispatches.length, 3, "uses the new interval")
})

test("an ineligible session never dispatches and does not consume the interval", async () => {
  const h = harness({ eligible: false })
  h.cadence.succeeded("evt-1", "a")
  h.advance(500)
  await flush()
  assert.equal(h.dispatches.length, 0)

  h.setEligible(true)
  h.cadence.succeeded("evt-2", "a")
  h.advance(500)
  await flush()
  assert.equal(h.dispatches.length, 1, "the empty slot was not consumed")
})

test("cancelling invalidates the in-flight token so stale results cannot paint", async () => {
  let release
  const h = harness({ settle: () => new Promise((resolve) => (release = resolve)) })
  h.cadence.succeeded("evt-1", "a")
  h.advance(500)
  await flush()
  const { token } = h.dispatches[0]
  assert.equal(h.cadence.isCurrent(token), true)
  h.cadence.cancel()
  assert.equal(h.cadence.isCurrent(token), false, "the old dispatch may no longer paint")
  release()
  await flush()
  assert.equal(h.cadence.isCurrent(token), false)
})

test("disabling or switching to manual-only cancels pending work", async () => {
  const h = harness()
  h.cadence.succeeded("evt-1", "a")
  h.setSettings({ enabled: false })
  h.cadence.settingsChanged()
  h.advance(1_000)
  await flush()
  assert.equal(h.dispatches.length, 0)

  h.setSettings({ enabled: true, automatic: false })
  h.cadence.succeeded("evt-2", "a")
  h.advance(1_000)
  await flush()
  assert.equal(h.dispatches.length, 0)
})
