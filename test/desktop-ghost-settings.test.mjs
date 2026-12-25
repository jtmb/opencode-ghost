import assert from "node:assert/strict"
import test from "node:test"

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
} from "../src/desktop-settings.ts"

test("migrates first run from package options and documented defaults", () => {
  const settings = migrateSettings(undefined, { model: "openai/gpt-6-luna", maxChars: 160 })
  assert.equal(settings.version, 1)
  assert.equal(settings.enabled, true)
  assert.equal(settings.automatic, true)
  assert.equal(settings.modelMode, "inherit")
  assert.equal(settings.intervalSeconds, INTERVAL_SECONDS.default)
  assert.equal(settings.debounceMs, DEBOUNCE_MS.default)
  assert.equal(settings.maxChars, 160, "the package option seeds maxChars once")
  assert.equal(settings.diagnostics, false)
})

test("first run accepts only an explicit automatic:false option", () => {
  assert.equal(migrateSettings(undefined, { automatic: false }).automatic, false)
  assert.equal(migrateSettings(undefined, {}).automatic, true, "omission keeps the default")
  assert.equal(migrateSettings(undefined, { automatic: true }).automatic, true)
  assert.equal(migrateSettings(undefined, { automatic: "false" }).automatic, true, "only a boolean false applies")
  assert.equal(migrateSettings(undefined, { automatic: 0 }).automatic, true)
})

test("version 0 store defaults do not shadow the automatic option", () => {
  const seeded = { ...DESKTOP_SETTINGS_DEFAULTS, version: 0 }
  assert.equal(migrateSettings(seeded, { automatic: false }).automatic, false)
  assert.equal(migrateSettings(seeded, {}).automatic, true)
  assert.equal(
    migrateSettings({ ...seeded, automatic: false }, {}).automatic,
    false,
    "an already stored false is never re-enabled by omission",
  )
})

test("saved version 1 preferences win over the automatic option", () => {
  assert.equal(migrateSettings({ version: 1, automatic: true }, { automatic: false }).automatic, true)
  assert.equal(migrateSettings({ version: 1, automatic: false }, { automatic: true }).automatic, false)
})

test("migrates out-of-range stored values back to defaults instead of failing", () => {
  const settings = migrateSettings(
    { version: 1, intervalSeconds: 2, debounceMs: 99_999, maxChars: -1, modelMode: "nonsense", model: "not a model" },
    { maxChars: 160 },
  )
  assert.equal(settings.intervalSeconds, INTERVAL_SECONDS.default)
  assert.equal(settings.debounceMs, DEBOUNCE_MS.default)
  assert.equal(settings.maxChars, MAX_CHARS.default, "only first run takes the option value")
  assert.equal(settings.modelMode, "inherit")
  assert.equal(settings.model, "")
})

test("keeps later saved choices instead of re-seeding from options", () => {
  const settings = migrateSettings(
    { version: 1, intervalSeconds: 15, debounceMs: 0, maxChars: 80, automatic: false, enabled: false },
    { maxChars: 160, model: "opencode-go/hy4-flash-free" },
  )
  assert.equal(settings.intervalSeconds, 15)
  assert.equal(settings.debounceMs, 0)
  assert.equal(settings.maxChars, 80)
  assert.equal(settings.automatic, false)
  assert.equal(settings.enabled, false)
})

test("rejects invalid patches without changing the current value", () => {
  const current = { ...DESKTOP_SETTINGS_DEFAULTS }
  for (const patch of [
    { intervalSeconds: 9 },
    { intervalSeconds: 601 },
    { intervalSeconds: 60.5 },
    { debounceMs: -1 },
    { debounceMs: 5001 },
    { maxChars: 0 },
    { modelMode: "sometimes" },
    { enabled: "yes" },
  ]) {
    const result = applySettingsPatch(current, patch)
    assert.equal(result.ok, false, JSON.stringify(patch))
    if (!result.ok) assert.ok(Object.keys(result.errors).length > 0)
  }
  assert.deepEqual(current, DESKTOP_SETTINGS_DEFAULTS)
})

test("requires a provider/model for an explicit selection", () => {
  const current = { ...DESKTOP_SETTINGS_DEFAULTS }
  const missing = applySettingsPatch(current, { modelMode: "explicit" })
  assert.equal(missing.ok, false)
  const bad = applySettingsPatch(current, { modelMode: "explicit", model: "just-a-name" })
  assert.equal(bad.ok, false)
  const good = applySettingsPatch(current, { modelMode: "explicit", model: "openai/gpt-6-luna" })
  assert.equal(good.ok, true)
  if (good.ok) assert.equal(good.value.modelMode, "explicit")
})

test("resolves inherit, automatic and explicit model sources", () => {
  const options = { model: "deepseek/deepseek-flash", maxChars: 160 }

  const inherit = effectiveSettings(migrateSettings(undefined, options), options)
  assert.equal(inherit.modelMode, "inherit")
  assert.equal(inherit.modelSource, "option")
  assert.deepEqual(inherit.configuredModel, { providerID: "deepseek", modelID: "deepseek-flash" })
  assert.equal(inherit.maxChars, 160)
  assert.equal(inherit.intervalMs, 60_000)

  const auto = effectiveSettings(
    applyOk(DESKTOP_SETTINGS_DEFAULTS, { modelMode: "auto", intervalSeconds: 10, debounceMs: 0 }),
    options,
  )
  assert.equal(auto.modelSource, "auto")
  assert.equal(auto.configuredModel, undefined, "automatic bypasses the inherited explicit override")
  assert.equal(auto.intervalMs, 10_000)

  const explicit = effectiveSettings(
    applyOk(DESKTOP_SETTINGS_DEFAULTS, { modelMode: "explicit", model: "openai/gpt-6-luna#low" }),
    options,
  )
  assert.equal(explicit.modelSource, "settings")
  assert.deepEqual(explicit.configuredModel, { providerID: "openai", modelID: "gpt-6-luna", variant: "low" })
})

test("parses model specs with an optional variant", () => {
  assert.deepEqual(parseModelSpec("openai/gpt-6-luna"), { providerID: "openai", modelID: "gpt-6-luna" })
  assert.deepEqual(parseModelSpec(" openai/gpt-6-luna#low "), {
    providerID: "openai",
    modelID: "gpt-6-luna",
    variant: "low",
  })
  assert.equal(parseModelSpec("no-slash"), undefined)
  assert.equal(parseModelSpec("/leading"), undefined)
  assert.equal(parseModelSpec("trailing/"), undefined)
  assert.equal(parseModelSpec("space in/model"), undefined)
  assert.equal(parseModelSpec("openai/model#"), undefined)
  assert.equal(modelLabel({ providerID: "openai", modelID: "gpt-6-luna" }), "openai/gpt-6-luna")
  assert.equal(modelLabel(undefined), "Automatic free model")
})

function applyOk(current, patch) {
  const result = applySettingsPatch(current, patch)
  assert.equal(result.ok, true, JSON.stringify(result))
  return result.ok ? result.value : current
}
