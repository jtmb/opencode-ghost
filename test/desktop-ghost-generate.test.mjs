import assert from "node:assert/strict"
import test from "node:test"

import { isColdModelNotFound, withColdStartRetry } from "../src/desktop-generate.ts"

const input = { prompt: "p", model: { id: "ok", providerID: "fixture" } }
const noWait = async () => {}

function client(outcomes) {
  const calls = []
  return {
    calls,
    generate: {
      async text(value) {
        calls.push(value)
        const next = outcomes.shift()
        if (next instanceof Error) throw next
        return { text: next }
      },
    },
  }
}

test("retries a cold-start model-not-found and then succeeds", async () => {
  const fake = client([new Error("Model not found: fixture/ok"), "suggestion"])
  const retries = []
  const wrapped = withColdStartRetry(fake, [1000, 2000], noWait, (n) => retries.push(n))
  assert.deepEqual(await wrapped.generate.text(input, {}), { text: "suggestion" })
  assert.equal(fake.calls.length, 2)
  assert.deepEqual(retries, [1])
})

test("a genuinely missing model still fails after the bounded retries", async () => {
  const fake = client([new Error("Model not found: x/y"), new Error("Model not found: x/y"), new Error("Model not found: x/y"), "never"])
  const wrapped = withColdStartRetry(fake, [1000, 2000], noWait)
  await assert.rejects(wrapped.generate.text(input, {}), /Model not found: x\/y/)
  assert.equal(fake.calls.length, 3, "one call plus two retries, no more")
})

test("provider rejections such as a balance error are never retried", async () => {
  const fake = client([new Error("Insufficient balance. Top up the fixture account to continue."), "never"])
  const wrapped = withColdStartRetry(fake, [1000, 2000], noWait)
  await assert.rejects(wrapped.generate.text(input, {}), /Insufficient balance/)
  assert.equal(fake.calls.length, 1, "zero retry or fallback calls")
})

test("an aborted request stops retrying", async () => {
  const controller = new AbortController()
  const fake = client([new Error("Model not found: fixture/ok"), "never"])
  const wrapped = withColdStartRetry(fake, [1000], async () => controller.abort())
  await assert.rejects(wrapped.generate.text(input, { signal: controller.signal }), /Model not found/)
  assert.equal(fake.calls.length, 1)
})

test("only the host's model-not-found message is treated as cold start", () => {
  assert.equal(isColdModelNotFound(new Error("Model not found: a/b")), true)
  assert.equal(isColdModelNotFound(new Error("Provider not found: a")), false)
  assert.equal(isColdModelNotFound("Model not found: a/b"), false)
})

test("a missing automatic model points to Desktop Settings, other errors keep their text", async () => {
  const { desktopErrorMessage, DESKTOP_NO_SMALL_MODEL } = await import("../src/desktop-generate.ts")
  const { NO_SMALL_MODEL, isNoSmallModel } = await import("../src/text.ts")
  assert.equal(desktopErrorMessage(new Error(NO_SMALL_MODEL), isNoSmallModel), DESKTOP_NO_SMALL_MODEL)
  assert.match(DESKTOP_NO_SMALL_MODEL, /Settings → Ghost/)
  assert.doesNotMatch(DESKTOP_NO_SMALL_MODEL, /\/suggest/)
  assert.equal(desktopErrorMessage(new Error("Insufficient balance."), isNoSmallModel), "Insufficient balance.")
  assert.equal(desktopErrorMessage("x".repeat(400), isNoSmallModel).length, 300)
})

test("card 40: a withdrawn explicit model gets Desktop wording that names it and says where to fix it", async () => {
  const { desktopErrorMessage, desktopModelNotListed } = await import("../src/desktop-generate.ts")
  const gone = Object.assign(new Error("Suggestion model not available: opencode-go/beam-free is not in this server's model list"), { model: "opencode-go/beam-free" })
  const notListed = (error) => error === gone
  assert.equal(desktopErrorMessage(gone, () => false, notListed), desktopModelNotListed("opencode-go/beam-free"))
  assert.match(desktopModelNotListed("opencode-go/beam-free"), /^opencode-go\/beam-free is no longer available, so Ghost cannot suggest\. Choose another model in Settings → Ghost\.$/)
  // Without the matcher (older callers) the provider's own message is kept.
  assert.match(desktopErrorMessage(gone, () => false), /^Suggestion model not available/)
})
