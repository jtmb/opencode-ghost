export const GHOST_TEXT_ATTRIBUTE = "data-ghost-text"
export const GHOST_BASE_ATTRIBUTE = "data-ghost-base"
export const MUTED_COLOR = "var(--v2-text-text-muted, #8a8a8a)"

export type HolderLike = {
  textContent: string | null
  getAttribute(name: string): string | null
  setAttribute(name: string, value: string): void
  removeAttribute(name: string): void
  style: { color: string; removeProperty(name: string): void }
}

export type ComposerLike = {
  text(): string
  insert(text: string): void
}

/**
 * Owns the host placeholder element only while a suggestion is visible.
 * The original text is captured once and restored only when Ghost still owns
 * the element, so a host rewrite is never clobbered.
 */
export function paintSuggestion(holder: HolderLike, value: string, draft: string): "painted" | "cleared" | "unchanged" | "skipped" {
  const ownText = holder.getAttribute(GHOST_TEXT_ATTRIBUTE)
  const shouldShow = value.length > 0 && draft.trim() === ""
  if (shouldShow) {
    if (ownText === value) return "unchanged"
    if (ownText === null) holder.setAttribute(GHOST_BASE_ATTRIBUTE, holder.textContent ?? "")
    holder.setAttribute(GHOST_TEXT_ATTRIBUTE, value)
    holder.textContent = value
    holder.style.color = MUTED_COLOR
    return "painted"
  }
  if (ownText !== null) {
    restoreHolder(holder)
    return "cleared"
  }
  return "skipped"
}

/** Restores only what Ghost wrote. Safe to call repeatedly and on teardown. */
export function restoreHolder(holder: HolderLike): boolean {
  if (holder.getAttribute(GHOST_TEXT_ATTRIBUTE) === null) return false
  holder.textContent = holder.getAttribute(GHOST_BASE_ATTRIBUTE) ?? ""
  holder.removeAttribute(GHOST_TEXT_ATTRIBUTE)
  holder.removeAttribute(GHOST_BASE_ATTRIBUTE)
  holder.style.removeProperty("color")
  return true
}

export type AcceptInput = {
  key: string
  suggestion: string
  draft: string
  editable: boolean
  composing: boolean
}

/**
 * Tab and Right Arrow accept only a visible suggestion in the focused,
 * editable, empty composer. Anything else returns "ignore" so the host
 * keybinding runs unchanged.
 */
export function acceptAction(input: AcceptInput): "accept" | "ignore" {
  if (!input.suggestion) return "ignore"
  if (input.key !== "Tab" && input.key !== "ArrowRight") return "ignore"
  if (!input.editable) return "ignore"
  if (input.composing) return "ignore"
  if (input.draft.trim() !== "") return "ignore"
  return "accept"
}

/** Inserts editable text without submitting. */
export function insertSuggestion(composer: ComposerLike, value: string): boolean {
  if (!value) return false
  composer.insert(value)
  return true
}
