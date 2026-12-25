// Behaviour copied from plugins/kanban/src/ui/session-link.tsx (modelOptions, pickModel) at 842c5ce; plugins cannot import each other (docs/RULES.md#plugin-independence).
import { isModelVariant } from "./desktop-settings.ts"

type CatalogModel = {
  id?: string
  providerID?: string
  name?: string
  enabled?: boolean
  variants?: readonly { id: string }[]
}
type Provider = { id: string; name?: string }

const PROVIDER_ORDER = [
  "opencode-go", "opencode", "openai", "anthropic", "claude-agent", "github-copilot", "google", "openrouter", "vercel",
]

function rank(id: string) {
  const index = PROVIDER_ORDER.indexOf(id)
  return index < 0 ? PROVIDER_ORDER.length : index
}

export function modelOptionValue(spec: string): string {
  return encodeURIComponent(`model:${spec}`)
}

export function modelOptions(models: readonly CatalogModel[], providers: readonly Provider[]) {
  const names = new Map(providers.filter((provider) => provider.id).map(({ id, name }) => [id, name ?? id]))
  return models.flatMap(({ id, providerID, name, enabled, variants }) => {
    if (!id || !providerID || enabled === false) return []
    const spec = `${providerID}/${id}`
    const group = names.get(providerID) ?? providerID
    return [{
      spec,
      providerID,
      variants: (variants ?? []).filter(({ id }) => isModelVariant(id)),
      option: {
        title: (name ?? id).replace("(latest)", "").trim(),
        value: modelOptionValue(spec),
        group,
        description: `${group} · ${id}`,
      },
    }]
  }).sort((a, b) => rank(a.providerID) - rank(b.providerID) ||
    a.option.group.localeCompare(b.option.group) ||
    a.providerID.localeCompare(b.providerID) ||
    a.option.title.localeCompare(b.option.title))
}

export const variantChoice = (variant?: string) => variant ? encodeURIComponent(`variant:${variant}`) : "automatic"

export function variantOptions(variants: readonly { id: string }[], saved?: string) {
  const options = [
    { value: variantChoice(), label: "Automatic (low effort if offered)" },
    ...variants.map(({ id }) => ({ value: variantChoice(id), label: id })),
  ]
  // A variant can disappear from the catalog without invalidating the saved choice.
  if (saved && !variants.some(({ id }) => id === saved)) options.push({ value: variantChoice(saved), label: saved })
  return options
}

export function variantForChoice(variants: readonly { id: string }[], value: string) {
  return value === variantChoice() ? "" : variants.find(({ id }) => variantChoice(id) === value)?.id
}

export function modelWithVariant(spec: string, variant?: string): string {
  return variant ? `${spec}#${variant}` : spec
}

export function specForPick(model: { spec: string; variants: readonly { id: string }[] }, previousVariant?: string) {
  return modelWithVariant(model.spec, model.variants.some(({ id }) => id === previousVariant) ? previousVariant : undefined)
}
