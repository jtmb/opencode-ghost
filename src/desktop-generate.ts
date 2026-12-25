import type { GenerateClient } from "./stateless"

/** Desktop wording for "no free model": the shared text names a terminal command. */
export const DESKTOP_NO_SMALL_MODEL =
  "This server lists no free model. Choose an explicit model in Settings → Ghost."

/**
 * Status text for a failed desktop request: the provider's own message, or a
 * desktop next step. `isNoAutomaticModel` is the shared matcher from `text.ts`,
 * passed in so this module stays loadable by the Node test runner.
 */
/** Desktop wording for a chosen model the server no longer lists. */
export const desktopModelNotListed = (model: string) =>
  `${model} is no longer available, so Ghost cannot suggest. Choose another model in Settings → Ghost.`

export function desktopErrorMessage(
  error: unknown,
  isNoAutomaticModel: (error: unknown) => boolean,
  isNotListed: (error: unknown) => boolean = () => false,
): string {
  if (isNoAutomaticModel(error)) return DESKTOP_NO_SMALL_MODEL
  if (isNotListed(error)) return desktopModelNotListed(String((error as { model?: unknown }).model ?? "The suggestion model"))
  const message = (error as { message?: unknown } | null)?.message
  if (typeof message === "string" && message.length > 0) return message.slice(0, 300)
  return String(error).slice(0, 300)
}

/**
 * Desktop-only wrapper around the stateless generate client.
 *
 * The host's `generate.text` takes no location: on the first call after a
 * server start it boots a default location on demand and can answer
 * `Model not found: <provider/model>` before that location's providers have
 * loaded, even though the location-scoped catalog lists the model. The server
 * answers that locally (no provider traffic), so a bounded retry is safe; a
 * genuinely missing model still surfaces its error once the retries run out.
 */
export const MODEL_NOT_FOUND_RETRY_MS: readonly number[] = [1000, 2000]

export function isColdModelNotFound(error: unknown): boolean {
  const message = (error as { message?: unknown } | null)?.message
  return typeof message === "string" && /^Model not found:/.test(message)
}

export function withColdStartRetry(
  client: GenerateClient,
  delays: readonly number[] = MODEL_NOT_FOUND_RETRY_MS,
  wait: (ms: number, signal?: AbortSignal) => Promise<void> = pause,
  onRetry?: (attempt: number) => void,
): GenerateClient {
  return {
    generate: {
      async text(input, requestOptions) {
        for (let attempt = 0; ; attempt++) {
          try {
            return await client.generate.text(input, requestOptions)
          } catch (error) {
            const signal = requestOptions?.signal
            if (!isColdModelNotFound(error) || attempt >= delays.length || signal?.aborted) throw error
            onRetry?.(attempt + 1)
            await wait(delays[attempt]!, signal)
            if (signal?.aborted) throw error
          }
        }
      },
    },
  }
}

function pause(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal?.aborted) return resolve()
    const done = () => {
      clearTimeout(timer)
      signal?.removeEventListener("abort", done)
      resolve()
    }
    const timer = setTimeout(done, ms)
    signal?.addEventListener("abort", done)
  })
}
