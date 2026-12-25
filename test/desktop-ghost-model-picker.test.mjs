import assert from "node:assert/strict"
import test from "node:test"
import { modelOptions, modelOptionValue, modelWithVariant, specForPick, variantForChoice, variantOptions } from "../src/desktop-model-picker.ts"

const models = [
  { providerID: "zeta", id: "a", name: "A" },
  { providerID: "beta", id: "z", name: "Zulu" },
  { providerID: "alpha", id: "a", name: "A" },
  { providerID: "beta", id: "b", name: "Beta" },
  { providerID: "openrouter", id: "open/model" },
  { providerID: "google", id: "gemini" },
  { providerID: "openai", id: "gpt" },
  { providerID: "anthropic", id: "claude" },
  { providerID: "opencode", id: "example" },
  { providerID: "opencode-go", id: "a.b/free", name: "  A (latest) ", variants: [{ id: "high" }, { id: "low" }] },
  { providerID: "vercel", id: "test" },
  { providerID: "github-copilot", id: "test" },
  { providerID: "claude-agent", id: "test" },
  { providerID: "opencode-go", id: "disabled", enabled: false },
  { providerID: "opencode-go", id: "" },
  { providerID: "", id: "missing-provider" },
]
const providers = [
  { id: "opencode-go", name: "OpenCode Go" },
  { id: "zeta", name: "A first group" },
  { id: "alpha", name: "Same group" },
  { id: "beta", name: "Same group" },
]

test("filters invalid and disabled models, then orders by provider rank, display name, ID and model title", () => {
  assert.deepEqual(modelOptions(models, providers).map(({ spec }) => spec), [
    "opencode-go/a.b/free", "opencode/example", "openai/gpt", "anthropic/claude", "claude-agent/test",
    "github-copilot/test", "google/gemini", "openrouter/open/model", "vercel/test", "zeta/a", "alpha/a", "beta/b", "beta/z",
  ])
})

test("choice text searches by provider and ID, strips (latest) and round-trips safe values", () => {
  const [first, second] = modelOptions(models, providers)
  assert.deepEqual(first.option, {
    title: "A", value: "model%3Aopencode-go%2Fa.b%2Ffree", group: "OpenCode Go", description: "OpenCode Go · a.b/free",
  })
  assert.equal(second.option.group, "opencode")
  for (const { spec, option } of modelOptions(models, providers)) {
    assert.equal(decodeURIComponent(option.value), `model:${spec}`, "every entry is concrete; no default")
    assert.equal(option.value, modelOptionValue(spec))
  }
})

test("automatic variant saves no suffix; moving models retains only a supported variant", () => {
  const [first, second] = modelOptions(models, providers)
  const [automatic, high] = variantOptions(first.variants)
  assert.equal(automatic.label, "Automatic (low effort if offered)")
  assert.equal(modelWithVariant(first.spec, variantForChoice(first.variants, automatic.value)), first.spec)
  assert.equal(modelWithVariant(first.spec, variantForChoice(first.variants, high.value)), `${first.spec}#high`)
  assert.equal(specForPick(first, "high"), `${first.spec}#high`)
  assert.equal(specForPick(second, "high"), second.spec)
  assert.deepEqual(variantOptions(first.variants, "retired").at(-1), { value: "variant%3Aretired", label: "retired" })
})

test("only offers persistable variants and encodes their UI values", () => {
  const [model] = modelOptions([{ providerID: "vendor", id: "chat", variants: [
    { id: 'quoted"id' }, { id: "line\nbreak" }, { id: "tabs\t" }, { id: "#bad" }, { id: "high.v2" },
  ] }], [])
  assert.deepEqual(variantOptions(model.variants).map(({ value }) => value), ["automatic", "variant%3Ahigh.v2"])
  assert.equal(variantForChoice(model.variants, "variant%3Ahigh.v2"), "high.v2")
  assert.equal(variantForChoice(model.variants, "variant%3Aquoted%22id"), undefined)
})
