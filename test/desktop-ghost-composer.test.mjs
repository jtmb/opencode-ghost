import assert from "node:assert/strict"
import test from "node:test"

import { acceptAction, insertSuggestion, paintSuggestion, restoreHolder } from "../src/desktop-composer.ts"

function holder(text = "Send a message") {
  const attributes = new Map()
  return {
    textContent: text,
    getAttribute: (name) => (attributes.has(name) ? attributes.get(name) : null),
    setAttribute: (name, value) => attributes.set(name, value),
    removeAttribute: (name) => attributes.delete(name),
    style: {
      color: "",
      removeProperty(name) {
        if (name === "color") this.color = ""
      },
    },
    attributes,
  }
}

test("paints only into an empty composer and restores the host text exactly", () => {
  const element = holder("Host hint")
  assert.equal(paintSuggestion(element, "run the tests", ""), "painted")
  assert.equal(element.textContent, "run the tests")
  assert.equal(element.getAttribute("data-ghost-base"), "Host hint")
  assert.equal(element.style.color, "var(--v2-text-text-muted, #8a8a8a)")

  assert.equal(paintSuggestion(element, "run the tests", ""), "unchanged")

  assert.equal(paintSuggestion(element, "other", "draft"), "cleared")
  assert.equal(element.textContent, "Host hint")
  assert.equal(element.getAttribute("data-ghost-text"), null)
  assert.equal(element.getAttribute("data-ghost-base"), null)
  assert.equal(element.style.color, "", "the owned colour is removed")

  assert.equal(restoreHolder(element), false, "nothing left to restore")
})

test("never clobbers a host rewrite it does not own", () => {
  const element = holder("Host hint")
  paintSuggestion(element, "suggestion", "")
  element.textContent = "Host updated its hint"
  assert.equal(restoreHolder(element), true)
  assert.equal(element.textContent, "Host hint", "restores the captured base, not the rewrite")
})

test("restores on teardown when a suggestion is still visible", () => {
  const element = holder("")
  paintSuggestion(element, "next step", "")
  assert.equal(element.textContent, "next step")
  assert.equal(restoreHolder(element), true)
  assert.equal(element.textContent, "")
  assert.equal(paintSuggestion(element, "next step", ""), "painted", "a fresh paint works after restore")
})

test("accepts Tab and Right only in a focused empty editable composer", () => {
  const base = { suggestion: "go ahead", draft: "", editable: true, composing: false }
  assert.equal(acceptAction({ ...base, key: "Tab" }), "accept")
  assert.equal(acceptAction({ ...base, key: "ArrowRight" }), "accept")

  assert.equal(acceptAction({ ...base, key: "Tab", draft: "typed" }), "ignore", "host keeps Tab in a nonempty composer")
  assert.equal(acceptAction({ ...base, key: "Tab", editable: false }), "ignore", "host keeps Tab outside the composer")
  assert.equal(acceptAction({ ...base, key: "Tab", composing: true }), "ignore", "IME composition is never interrupted")
  assert.equal(acceptAction({ ...base, key: "Enter" }), "ignore")
  assert.equal(acceptAction({ ...base, suggestion: "", key: "Tab" }), "ignore")
  assert.equal(acceptAction({ ...base, key: "ArrowRight", draft: "  " }), "accept", "whitespace-only drafts count as empty")
})

test("inserts editable text without submitting", () => {
  const calls = []
  const composer = {
    text: () => "",
    insert: (value) => calls.push(value),
    submit: () => calls.push("SUBMIT"),
  }
  assert.equal(insertSuggestion(composer, "next prompt"), true)
  assert.deepEqual(calls, ["next prompt"], "one insert and no submit")
  assert.equal(insertSuggestion(composer, ""), false)
  assert.deepEqual(calls, ["next prompt"])
})
