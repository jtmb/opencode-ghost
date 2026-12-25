import assert from "node:assert/strict"
import test from "node:test"

import { createFreePicker, freeModels, isFree, isProviderLimit, SET_ASIDE_MS } from "../src/free-model.ts"

const model = (spec, cost, more = {}) => {
  const [providerID, id] = spec.split("/")
  return { id, providerID, enabled: true, status: "active", capabilities: { input: ["text"], output: ["text"] }, cost, variants: [], ...more }
}
const zero = [{ input: 0, output: 0 }]
const ids = (list) => list.map((m) => `${m.providerID}/${m.modelID ?? m.id}`)

test("free means every listed price is zero; no price listed is unknown, not free", () => {
  assert.equal(isFree(model("a/x", zero)), true)
  assert.equal(isFree(model("a/x", { input: 0, output: 0 })), true)
  assert.equal(isFree(model("a/x", [...zero, { input: 1, output: 2 }])), false, "a dearer tier for long prompts is not free")
  assert.equal(isFree(model("a/x", [{ input: 0, output: 0, cache: { read: 0, write: 0 } }])), true)
  assert.equal(isFree(model("a/x", [{ input: 0, output: 0, cache: { read: 1, write: 0 } }])), false, "paid cache reads are not free")
  assert.equal(isFree(model("a/x", [{ input: 0, output: 0, cache: { read: 0, write: 1 } }])), false, "paid cache writes are not free")
  assert.equal(isFree(model("a/x", [])), false)
  assert.equal(isFree(model("a/x", undefined)), false)
  assert.equal(isFree(model("a/x", [{}])), false)
})

test("only enabled, current text models count", () => {
  assert.deepEqual(ids(freeModels([
    model("a/ok", zero), model("a/off", zero, { enabled: false }), model("a/old", zero, { status: "deprecated" }),
    model("a/draw", zero, { capabilities: { input: ["text"], output: ["image"] } }), model("a/paid", [{ input: 1, output: 1 }]),
  ])), ["a/ok"])
})

test("the chat's provider comes first, then stable before beta and small before large, at the lowest thinking level", () => {
  const list = [model("b/big", zero), model("b/flash", zero), model("a/beta-mini", zero, { status: "beta" }),
    model("a/big", zero, { variants: [{ id: "high" }, { id: "low" }] })]
  const order = createFreePicker(() => 0).order(list, "a")
  assert.deepEqual(ids(order), ["a/big", "a/beta-mini", "b/flash", "b/big"])
  assert.equal(order[0].variant, "low")
})

test("a refusal moves that model, or its provider when the allowance is used up, to the back for a while", () => {
  let now = 1
  const picker = createFreePicker(() => now)
  const list = [model("a/one", zero), model("a/two", zero), model("b/three", zero)]
  picker.refused({ providerID: "a", modelID: "one" }, "boom")
  assert.deepEqual(ids(picker.order(list, "a")), ["a/two", "b/three", "a/one"])
  assert.equal(isProviderLimit("Free usage limit reached."), true)
  picker.refused({ providerID: "a", modelID: "two" }, "Free usage limit reached.")
  assert.deepEqual(ids(picker.order(list, "a")), ["b/three", "a/one", "a/two"])
  now += SET_ASIDE_MS
  assert.deepEqual(ids(picker.order(list, "a")), ["a/one", "a/two", "b/three"])
})
