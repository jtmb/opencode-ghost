export type ModelMode = "inherit" | "auto" | "explicit"

export type DesktopSettings = {
  version: 1
  enabled: boolean
  automatic: boolean
  modelMode: ModelMode
  model: string
  intervalSeconds: number
  debounceMs: number
  maxChars: number
  diagnostics: boolean
}

export type DesktopSettingsPatch = Partial<Omit<DesktopSettings, "version">>

export type PackageOptions = {
  model?: unknown
  maxChars?: unknown
  /** Desktop only: on first run, `false` starts with automatic suggestions off. */
  automatic?: unknown
}

export type SuggestionModelSpec = { providerID: string; modelID: string; variant?: string }

export type EffectiveDesktopSettings = {
  enabled: boolean
  automatic: boolean
  intervalMs: number
  debounceMs: number
  maxChars: number
  diagnostics: boolean
  modelMode: ModelMode
  /** Explicit model from settings, or the validated package `model` option when inheriting. */
  configuredModel: SuggestionModelSpec | undefined
  modelSource: "settings" | "option" | "auto"
}

export const INTERVAL_SECONDS = { min: 10, max: 600, default: 60 } as const
export const DEBOUNCE_MS = { min: 0, max: 5000, default: 500 } as const
export const MAX_CHARS = { min: 1, max: 500, default: 120 } as const

export const DESKTOP_SETTINGS_DEFAULTS: DesktopSettings = {
  version: 1,
  enabled: true,
  automatic: true,
  modelMode: "inherit",
  model: "",
  intervalSeconds: INTERVAL_SECONDS.default,
  debounceMs: DEBOUNCE_MS.default,
  maxChars: MAX_CHARS.default,
  diagnostics: false,
}

const MODEL_MODES: readonly ModelMode[] = ["inherit", "auto", "explicit"]

function isIntegerInRange(value: unknown, range: { min: number; max: number }): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= range.min && value <= range.max
}

export function isModelVariant(value: string): boolean {
  return /^[a-z0-9][a-z0-9._-]*$/i.test(value)
}

export function parseModelSpec(spec: unknown): SuggestionModelSpec | undefined {
  if (typeof spec !== "string") return undefined
  const trimmed = spec.trim()
  if (!trimmed) return undefined
  const hash = trimmed.indexOf("#")
  const base = hash >= 0 ? trimmed.slice(0, hash) : trimmed
  const variant = hash >= 0 ? trimmed.slice(hash + 1) : undefined
  if (variant !== undefined && !isModelVariant(variant)) return undefined
  if (/\s/.test(base)) return undefined
  const index = base.indexOf("/")
  if (index <= 0 || index === base.length - 1) return undefined
  return {
    providerID: base.slice(0, index),
    modelID: base.slice(index + 1),
    ...(variant ? { variant } : {}),
  }
}

export function modelLabel(model: SuggestionModelSpec | undefined): string {
  if (!model) return "Automatic free model"
  return `${model.providerID}/${model.modelID}${model.variant ? `#${model.variant}` : ""}`
}

/**
 * Normalizes a decoded store value. On the first run (any version other than 1)
 * package options seed the fields that the owner already configured globally.
 * A saved version 1 store always wins over package options.
 */
export function migrateSettings(stored: unknown, options: PackageOptions = {}): DesktopSettings {
  const input = (stored ?? {}) as Partial<Record<keyof DesktopSettings, unknown>>
  const firstRun = input.version !== 1
  const optionMaxChars = options.maxChars
  // The version 0 store starts from the defaults, so only an explicit `false`
  // option may override it; `true`, a non-boolean or omission keeps the store.
  const optionAutomaticOff = firstRun && options.automatic === false
  return {
    version: 1,
    enabled: typeof input.enabled === "boolean" ? input.enabled : DESKTOP_SETTINGS_DEFAULTS.enabled,
    automatic: optionAutomaticOff
      ? false
      : typeof input.automatic === "boolean"
        ? input.automatic
        : DESKTOP_SETTINGS_DEFAULTS.automatic,
    modelMode: MODEL_MODES.includes(input.modelMode as ModelMode)
      ? (input.modelMode as ModelMode)
      : DESKTOP_SETTINGS_DEFAULTS.modelMode,
    model: typeof input.model === "string" && parseModelSpec(input.model) ? input.model.trim() : "",
    intervalSeconds: isIntegerInRange(input.intervalSeconds, INTERVAL_SECONDS)
      ? input.intervalSeconds
      : DESKTOP_SETTINGS_DEFAULTS.intervalSeconds,
    debounceMs: isIntegerInRange(input.debounceMs, DEBOUNCE_MS) ? input.debounceMs : DEBOUNCE_MS.default,
    maxChars: isIntegerInRange(input.maxChars, MAX_CHARS)
      ? input.maxChars
      : firstRun && isIntegerInRange(optionMaxChars, MAX_CHARS)
        ? optionMaxChars
        : DESKTOP_SETTINGS_DEFAULTS.maxChars,
    diagnostics: typeof input.diagnostics === "boolean" ? input.diagnostics : DESKTOP_SETTINGS_DEFAULTS.diagnostics,
  }
}

export type PatchResult =
  | { ok: true; value: DesktopSettings }
  | { ok: false; errors: Partial<Record<keyof DesktopSettings, string>> }

/** Validates a settings change. Invalid fields are reported and never applied. */
export function applySettingsPatch(current: DesktopSettings, patch: DesktopSettingsPatch): PatchResult {
  const errors: Partial<Record<keyof DesktopSettings, string>> = {}
  const next: DesktopSettings = { ...current, version: 1 }

  if (patch.enabled !== undefined) {
    if (typeof patch.enabled === "boolean") next.enabled = patch.enabled
    else errors.enabled = "Must be on or off"
  }
  if (patch.automatic !== undefined) {
    if (typeof patch.automatic === "boolean") next.automatic = patch.automatic
    else errors.automatic = "Must be on or off"
  }
  if (patch.diagnostics !== undefined) {
    if (typeof patch.diagnostics === "boolean") next.diagnostics = patch.diagnostics
    else errors.diagnostics = "Must be on or off"
  }
  if (patch.modelMode !== undefined) {
    if (MODEL_MODES.includes(patch.modelMode)) next.modelMode = patch.modelMode
    else errors.modelMode = "Choose configured default, automatic, or an explicit model"
  }
  if (patch.model !== undefined) {
    if (typeof patch.model !== "string") errors.model = "Use provider/model"
    else next.model = patch.model.trim()
  }
  if (patch.intervalSeconds !== undefined) {
    if (isIntegerInRange(patch.intervalSeconds, INTERVAL_SECONDS)) next.intervalSeconds = patch.intervalSeconds
    else errors.intervalSeconds = `Use a whole number from ${INTERVAL_SECONDS.min} to ${INTERVAL_SECONDS.max} seconds`
  }
  if (patch.debounceMs !== undefined) {
    if (isIntegerInRange(patch.debounceMs, DEBOUNCE_MS)) next.debounceMs = patch.debounceMs
    else errors.debounceMs = `Use a whole number from ${DEBOUNCE_MS.min} to ${DEBOUNCE_MS.max} milliseconds`
  }
  if (patch.maxChars !== undefined) {
    if (isIntegerInRange(patch.maxChars, MAX_CHARS)) next.maxChars = patch.maxChars
    else errors.maxChars = `Use a whole number from ${MAX_CHARS.min} to ${MAX_CHARS.max}`
  }

  // A model is required for an explicit selection; clearing it prevents saving.
  if (next.modelMode === "explicit") {
    if (!next.model) errors.model = "Enter a provider/model for an explicit suggestion model"
    else if (!parseModelSpec(next.model)) errors.model = "Use the provider/model form, for example openai/gpt-6-luna"
  }

  if (Object.keys(errors).length > 0) return { ok: false, errors }
  return { ok: true, value: next }
}

export function effectiveSettings(settings: DesktopSettings, options: PackageOptions = {}): EffectiveDesktopSettings {
  const optionModel = parseModelSpec(options.model)
  if (settings.modelMode === "explicit") {
    const model = parseModelSpec(settings.model)
    return {
      enabled: settings.enabled,
      automatic: settings.automatic,
      intervalMs: settings.intervalSeconds * 1000,
      debounceMs: settings.debounceMs,
      maxChars: settings.maxChars,
      diagnostics: settings.diagnostics,
      modelMode: "explicit",
      configuredModel: model,
      modelSource: model ? "settings" : "auto",
    }
  }
  if (settings.modelMode === "auto") {
    return {
      enabled: settings.enabled,
      automatic: settings.automatic,
      intervalMs: settings.intervalSeconds * 1000,
      debounceMs: settings.debounceMs,
      maxChars: settings.maxChars,
      diagnostics: settings.diagnostics,
      modelMode: "auto",
      configuredModel: undefined,
      modelSource: "auto",
    }
  }
  return {
    enabled: settings.enabled,
    automatic: settings.automatic,
    intervalMs: settings.intervalSeconds * 1000,
    debounceMs: settings.debounceMs,
    maxChars: settings.maxChars,
    diagnostics: settings.diagnostics,
    modelMode: "inherit",
    configuredModel: optionModel,
    modelSource: optionModel ? "option" : "auto",
  }
}
