// Desktop 2.6 window half of Ghost: next-prompt ghost text in the empty composer, its commands, and the Settings page.
// The logic lives in gui/lib/core.js (built from src/native-ghost.ts, which reuses the tested 2.5 helpers); this file
// wires the host services and draws the page to the Kanban visual standard (veyra-core
// docs/memory/plugin-visual-standard-kanban.md): neutral labelled buttons, no row repeating its section or the page
// title, words instead of placeholder dashes, and guidance in every empty or failed state.
const plugin = require("@opencode/plugin")
const ui = require("@opencode/ui")
const core = require("./lib/core")

const row = (id, title, description, control) => ui.settingsRow({ key: id, id, title, description }, control)
const toggle = (key, label, checked, onChange, disabled) =>
  ui.switch({ key, label, checked, disabled, onChange: (event) => onChange(!!(event && event.checked)) })
const choose = (key, label, value, options, onChange, disabled) =>
  ui.select({ key, label, value, options, disabled, onChange: (event) => event && event.value !== undefined && onChange(event.value) })
/** A menu that looks like the dropdowns beside it: the value, then a small arrow. */
const menuButton = (key, label, value, open) => ui.frame({ key, direction: "row", gap: 6, align: "center", h: 28, px: 8, radius: 6,
  hover: "surface-hover", focusable: true, role: "button", label: label + ": " + value, keys: ["Enter", "ArrowDown"], onKey: open, onPress: open },
[ui.text(value, { key: "value", size: 13, weight: 530, color: "text-strong", noWrap: true }), ui.icon("chevron-down", { key: "chevron", size: 16, color: "icon-weak" })])

function composerList(ghost) {
  const s = ghost.stored()
  const timed = s.enabled && s.automatic
  const why = !s.enabled ? " Turn on Show suggestions first." : !s.automatic ? " Applies when After each reply is on." : ""
  return ui.settingsList({ key: "composer", title: "Composer" }, [
    row("ghost-suggestions", "Show suggestions",
      "Your likely next message appears as dimmed text in an empty composer. Tab or Right Arrow inserts it; it is never sent for you.",
      toggle("enabled", "Show next-prompt suggestions", s.enabled, (on) => ghost.apply({ enabled: on }))),
    row("ghost-automatic", "After each reply",
      "Suggest when a reply finishes, at most once per interval. When off, the Ghost command (Ctrl+Shift+G) still asks for one.",
      toggle("automatic", "Suggest after each reply", s.automatic, (on) => ghost.apply({ automatic: on }), !s.enabled)),
    row("ghost-interval", "Minimum interval", "Shortest time between automatic suggestions." + why,
      choose("interval", "Minimum interval", String(s.intervalSeconds), core.intervalOptions(s.intervalSeconds),
        (value) => ghost.apply({ intervalSeconds: Number(value) }), !timed)),
    row("ghost-debounce", "Wait after a reply", "Pause after a reply finishes before asking the model." + why,
      choose("debounce", "Wait after a reply", String(s.debounceMs), core.debounceOptions(s.debounceMs),
        (value) => ghost.apply({ debounceMs: Number(value) }), !timed)),
    row("ghost-length", "Maximum length", "Longer suggestions are shortened to fit and end in an ellipsis.",
      choose("length", "Maximum length", String(s.maxChars), core.lengthOptions(s.maxChars),
        (value) => ghost.apply({ maxChars: Number(value) }), !s.enabled)),
  ])
}

function modelList(ghost, picker) {
  picker.ensure()
  const s = ghost.stored()
  const explicit = s.modelMode === "explicit"
  const controls = []
  if (picker.loading()) controls.push(ui.loader({ key: "models-loader", label: "Loading models" }))
  else controls.push(ui.button({ key: "pick", text: picker.picking() ? "Choosing…" : picker.buttonText(), label: "Choose the suggestion model",
    variant: "neutral", disabled: !picker.available() || picker.picking(), onPress: () => void picker.pick() }))
  if (picker.failed()) controls.push(ui.button({ key: "retry", text: "Retry", label: "Load the model list again", variant: "neutral", onPress: picker.retry }))
  const variants = picker.variants()
  if (variants) controls.push(choose("variant", "Variant", picker.variant(), variants, picker.setVariant, picker.picking()))
  const effective = core.effectiveText(ghost, picker.nameOf, picker.free())
  return ui.settingsList({ key: "model", title: "Model" }, [
    // A menu, not a dropdown: only a menu entry can be greyed out (no free model on the chat's server).
    row("ghost-model", "Source", picker.describeMode(),
      menuButton("mode", "Model source", picker.modeText(), () => void picker.openModes("mode"))),
    row("ghost-model-explicit", "Explicit choice", picker.describe(),
      ui.row({ key: "explicit-controls", gap: 8, align: "center", opacity: explicit ? 1 : 0.7 }, controls)),
    row("ghost-effective", "In use", effective.description,
      ui.text(effective.value, { key: "effective", color: effective.danger ? "status-danger" : "text-muted", wrap: true, selectable: true })),
  ])
}

function diagnosticsList(ghost) {
  const s = ghost.stored()
  return ui.settingsList({ key: "diagnostics", title: "Diagnostics" }, [
    row("ghost-status", "Event toasts", "Show a toast for every suggestion outcome, not only the first failure of each kind.",
      toggle("diagnostics", "Toast every suggestion outcome", s.diagnostics, (on) => ghost.apply({ diagnostics: on }))),
    row("ghost-last", "Last result", core.statusText(ghost)),
  ])
}

module.exports = plugin.defineWindow((ctx) => {
  const sessions = ctx.GetService("Sessions")
  const server = ctx.GetService("Server")
  const composer = ctx.GetService("Composer")
  const store = ctx.GetService("Store")
  const dialog = ctx.GetService("Dialog")
  const menu = ctx.GetService("Menu")
  const toast = ctx.GetService("Toast")
  const layout = ctx.GetService("Layout")
  const redraw = ctx.CreateSignal()
  const settings = store.Value("settings", {})
  // What is showing in the composer, kept in a host store so the accept commands' `enabled` re-reads it.
  const shown = store.Memory("shown", "")
  let disposed = false
  let lastRouted
  const routed = () => {
    const session = sessions.Routed()
    if (session) lastRouted = session
    return session
  }

  const ghost = core.createGhost({
    request: (method, path, body, options) => server.RequestAsync(method, path, body, options),
    routed,
    composer,
    store: settings,
    options: ctx.options || {},
    toast: (spec) => { try { toast.Show(spec) } catch (_) { /* no toast surface yet */ } },
    log: (line) => console.log(line),
    painted: (text) => shown.Set(text),
    changed: () => { if (!disposed) redraw.Fire() },
  })
  // Settings can hide the chat; the model list keeps using the last routed chat, as 2.5 did.
  const picker = core.createModelPicker(ghost, {
    target: () => routed() || lastRouted,
    select: (spec) => dialog.SelectAsync(spec),
    menu: (spec) => menu.OpenAsync(spec),
    changed: () => { if (!disposed) redraw.Fire() },
  })

  const connections = [
    sessions.RoutedChanged.Connect(() => ghost.routeChanged()),
    sessions.Changed.Connect((session) => ghost.sessionChanged(session)),
    composer.TextChanged.Connect((text) => ghost.textChanged(text)),
    composer.FocusChanged.Connect(() => ghost.paint()),
    settings.Changed.Connect(() => ghost.settingsChanged()),
    server.OnEvent("session.execution.succeeded", { server: "*" }).Connect((event) => ghost.succeeded(event)),
  ]
  ctx.Disposing.Connect(() => {
    disposed = true
    for (const connection of connections) { try { connection.Disconnect() } catch (_) { /* already gone */ } }
    ghost.dispose()
  })

  // Tab and Right Arrow accept only while a suggestion shows in a focused, empty composer; otherwise the key is off
  // and reaches the composer as usual (2.5: the keydown capture with acceptAction).
  const canAccept = () => shown.Get() !== "" && ghost.canAccept()
  const accept = () => (ghost.accept() ? undefined : false)
  ctx.AddCommand({ id: "accept", title: "Ghost: insert suggestion", group: "Ghost", section: "prompt", bind: "tab",
    editable: true, hidden: true, enabled: canAccept, run: accept })
  ctx.AddCommand({ id: "accept-right", title: "Ghost: insert suggestion (Right Arrow)", group: "Ghost", section: "prompt",
    bind: "right", editable: true, hidden: true, enabled: canAccept, run: accept })
  ctx.AddCommand({ id: "suggest", title: "Ghost: suggest next prompt", description: "Insert the suggestion, or ask for one now",
    keywords: "ghost suggestion autocomplete next prompt", group: "Ghost", section: "prompt", bind: "mod+shift+g",
    editable: true, requiresSession: true, slash: { name: "ghost" }, enabled: () => ghost.stored().enabled,
    run: () => { ghost.suggestNow() } })
  ctx.AddCommand({ id: "settings", title: "Ghost settings", description: "Configure next-prompt suggestions",
    keywords: "ghost suggestions model interval", group: "Ghost", section: "session", slash: { name: "ghost-settings" },
    run: () => layout.OpenSettings(core.SETTINGS_PAGE) })

  ctx.AddSettingsPage({
    id: core.SETTINGS_PAGE, title: "Ghost", icon: "prompt", description: "Next-prompt suggestions in the empty composer.",
    entries: [
      { id: "ghost-suggestions", title: "Show suggestions", keywords: "ghost autosuggest next prompt composer" },
      { id: "ghost-automatic", title: "After each reply", keywords: "ghost automatic interval debounce" },
      { id: "ghost-model", title: "Suggestion model", keywords: "ghost model provider model picker search" },
      { id: "ghost-status", title: "Event toasts", keywords: "ghost diagnostics toast last result" },
    ],
    render: () => ui.col({ key: "ghost", gap: 16 }, [composerList(ghost), modelList(ghost, picker), diagnosticsList(ghost)]),
  })
})
