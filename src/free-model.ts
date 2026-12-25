// Desktop's "Automatic free model" (owner, 2026-12-22: "it will pick from a free model"): which of a server's models
// cost nothing, and in what order Ghost tries them. A paid model is never a candidate, whatever fails.
import type { SuggestionModel } from "./text"

export type PricedModel = {
  id: string
  providerID: string
  enabled?: boolean
  status?: string
  capabilities?: { input?: readonly string[]; output?: readonly string[] }
  cost?: unknown
  variants?: readonly { id: string }[]
}

const isText = (items?: readonly string[]) => (items ?? []).some((item) => String(item).startsWith("text"))

/** Every listed price is zero, cached tokens included. A model with no price listed (a subscription, for example) is unknown, so not free. */
export function isFree(model: PricedModel): boolean {
  const prices = (Array.isArray(model.cost) ? model.cost : model.cost ? [model.cost] : []) as { input?: unknown; output?: unknown; cache?: Record<string, unknown> }[]
  return prices.length > 0 && prices.every((price) => price && price.input === 0 && price.output === 0 &&
    Object.values(price.cache ?? {}).every((cached) => cached === 0))
}

export function freeModels(models: readonly PricedModel[]): PricedModel[] {
  return models.filter((model) => model.enabled !== false && model.status !== "deprecated" && model.status !== "alpha" &&
    isText(model.capabilities?.input) && isText(model.capabilities?.output) && isFree(model))
}

const LOW_EFFORT = ["none", "minimal", "low"]
const SMALL = /flash|mini|nano|lite|small|lightning|haiku/i

/** The model's cheapest thinking level, when it has one: a suggestion is one short line. */
const quick = (model: PricedModel): SuggestionModel => {
  const variant = LOW_EFFORT.find((id) => (model.variants ?? []).some((item) => item.id === id))
  return { providerID: model.providerID, modelID: model.id, ...(variant ? { variant } : {}) }
}

/** How long a free model, or a provider whose free allowance is used up, goes to the back of the line. */
export const SET_ASIDE_MS = 15 * 60_000

/** A refusal that covers every free model of the provider, not only the one asked. */
export const isProviderLimit = (message: string) => /rate.?limit|usage limit|too many requests|quota|allowance/i.test(message)

/** Remembers refusals, so the next suggestion starts with a free model that can answer. */
export function createFreePicker(now: () => number = Date.now) {
  const aside = new Map<string, number>()
  const isAside = (model: { providerID: string; modelID: string }) =>
    [model.providerID, `${model.providerID}/${model.modelID}`].some((key) => (aside.get(key) ?? 0) > now())
  return {
    isAside,
    /** Free models in the order to try: those not set aside, the chat's own provider, stable, then small ones. */
    order(models: readonly PricedModel[], providerID?: string): SuggestionModel[] {
      const score = (model: PricedModel) => (isAside(quick(model)) ? 8 : 0) + (model.providerID === providerID ? 0 : 4) +
        (model.status === "beta" ? 2 : 0) + (SMALL.test(model.id) ? 0 : 1)
      return freeModels(models).map((model, index) => ({ model, index, score: score(model) }))
        .sort((a, b) => a.score - b.score || a.index - b.index).map(({ model }) => quick(model))
    },
    refused(model: SuggestionModel, message: string) {
      aside.set(isProviderLimit(message) ? model.providerID : `${model.providerID}/${model.modelID}`, now() + SET_ASIDE_MS)
    },
  }
}
