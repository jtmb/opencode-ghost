// Off-screen Desktop 2.6 snapshots of the native Ghost window (Windows only), for the visual review against the
// Kanban visual standard (card 12.5) and the README. A private copy of gui/ gets a synthetic session, server replies
// and model list; no window is shown, and no model, account or real setting is used.
// Pattern: plugins/gpt-image-codex/test/native-appearance.mjs. Not a *.test.mjs file, so no test runner picks it up.
// Usage: GHOST_OFFSCREEN_EXE=<opencode-desktop.exe> node test/native-appearance.mjs <out-dir> default-dark off-light ...
// States (Settings page unless noted): default (automatic, a free model), suggested (after a suggestion),
// explicit (an explicit model with variants), manual (After each reply off), off (Show suggestions off), nochat (no
// chat to load models from), failed (the model list fails), loading (nothing answered yet), withdrawn (the explicit
// model is no longer listed, after a suggestion attempt), narrow (default at 760 wide), nofree (no free model on the server), menu and nofreemenu
// (the Source menu open, with and without a free model), picker (the model picker, opened by pressing Choose a model),
// picked (Acme Large then clicked in it), composer (the chat screen with
// the real composer, after a finished reply), slash (the chat screen with /ghost typed in the composer); suffix -dark or -light, then an optional @WIDTHxHEIGHT window size.
import { spawnSync } from "node:child_process"
import { createHash } from "node:crypto"
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { fileURLToPath } from "node:url"

const exe = process.env.GHOST_OFFSCREEN_EXE
const hash = (path) => createHash("sha256").update(readFileSync(path)).digest("hex")
// [exe, dll] of the Desktop builds this fixture was checked against: 2.6.7, 2.6.6.
const RENDERERS = [
  ["8a25c284c6afd9b80e91431f09e40ad6d798a314d30d32b640884476385de61e", "239194c79771b78632092d711a85d1be479f5562d0b9e0ad41a7de4186103176"],
  ["03133456be9031ada603d87f7870cfbf937683bb932ed18cd2a9184672f1469c", "f03a099f7c0edc8242440ab5b764c938c85ce4c3fea2c651c099d6eb81fd13d9"],
]
if (process.platform !== "win32" || !exe || !RENDERERS.some(([program, library]) => hash(exe) === program && hash(exe.replace(/\.exe$/i, ".dll")) === library)) {
  throw Error("Requires a verified Desktop 2.6.6 or 2.6.7 snapshot renderer in GHOST_OFFSCREEN_EXE")
}
const EXPECTED = {
  default: "None yet. One appears after the next finished reply",
  suggested: "Suggested 25 characters",
  explicit: "Your explicit choice.",
  manual: "Applies when After each reply is on.",
  off: "Off. Turn on Show suggestions to get one.",
  nochat: "Open a chat to load its server's models.",
  failed: "Models could not be loaded. Press Retry.",
  loading: "Loading models",
  withdrawn: "acme/retired is no longer available, so Ghost cannot suggest.",
  narrow: "None yet. One appears after the next finished reply",
  composer: "also update the changelog",
  slash: "Insert the suggestion, or ask for one now",
  nofree: "Automatic free model is greyed out",
  menu: "Automatic free model",
  nofreemenu: "Automatic free model is greyed out",
  picker: "Suggestion model",
  picked: "Your explicit choice.",
}
const SETTINGS = {
  explicit: { modelMode: "explicit", model: "acme/mini#low" },
  manual: { automatic: false },
  off: { enabled: false },
  withdrawn: { modelMode: "explicit", model: "acme/retired" },
}
const MODELS = [
  { id: "mini", providerID: "acme", name: "Acme Mini", enabled: true, status: "active", cost: [{ input: 0, output: 0 }], variants: [{ id: "low" }, { id: "high" }], capabilities: { input: ["text"], output: ["text"] } },
  { id: "large", providerID: "acme", name: "Acme Large", enabled: true, status: "active", cost: [{ input: 3, output: 15 }], variants: [], capabilities: { input: ["text"], output: ["text"] } },
]
const MESSAGES = [
  { type: "assistant", content: [{ type: "text", text: "Tests pass. Shall I also update the changelog?" }] },
  { type: "user", text: "run the tests" },
]

const out = resolve(process.argv[2] || "")
const names = process.argv.slice(3)
const parse = (name) => { const [shot, size] = name.split("@"); const [state, theme] = shot.split("-"); return { state, theme, size } }
if (!process.argv[2] || !names.length || names.some((n) => { const p = parse(n); return !EXPECTED[p.state] || !["dark", "light"].includes(p.theme) })) {
  throw Error(`Usage: <out dir> <state>-<dark|light>[@WxH] ...; states ${Object.keys(EXPECTED).join(", ")}`)
}
mkdirSync(out, { recursive: true })
const root = mkdtempSync(join(tmpdir(), "ghost-snap-"))
try {
  const dir = join(root, "plugins", "opencode-ghost")
  cpSync(fileURLToPath(new URL("../gui", import.meta.url)), dir, { recursive: true })
  const file = join(dir, "init.js")
  const original = readFileSync(file, "utf8").replace(/\r\n/g, "\n")
  for (const name of names) {
    const { state, theme, size: sized } = parse(name)
    const profile = join(root, name.replace("@", "-"))
    mkdirSync(profile)
    const settings = { version: 1, enabled: true, automatic: true, modelMode: "inherit", model: "", intervalSeconds: 60, debounceMs: 0,
      maxChars: 120, diagnostics: false, ...(SETTINGS[state] || {}) }
    const fire = ["suggested", "withdrawn", "composer"].includes(state)
    const server = `{
      OnEvent: () => __events,
      RequestAsync: async (method, path) => {
        const reply = (json, ok = true) => ({ ok, status: ok ? 200 : 500, json, text: "" })
        if (${state === "loading"}) return new Promise(() => {})
        if (path.indexOf("/api/session/") === 0) return reply({ data: ${JSON.stringify(MESSAGES)}, cursor: {} })
        if (path === "/api/model") return ${state === "failed"} ? reply({ message: "made-up failure" }, false) : reply({ data: ${JSON.stringify(state.startsWith("nofree") ? MODELS.slice(1) : MODELS)} })
        if (path === "/api/provider") return reply({ data: [{ id: "acme", name: "Acme" }] })
        if (path === "/api/experimental/generate/text") return reply({ text: "also update the changelog" })
        return reply({}, false)
      },
    }`
    const routed = state === "nochat" ? "null" : '({ serverId: "local", id: "sample", directory: "sample/acme-web", busy: false, status: "idle", providerId: "acme" })'
    const composer = `{ Active: () => true, Text: () => "", Focused: () => false, Composing: () => false, SetGhostText() {}, ClearGhostText() {},
      InsertText() {}, TextChanged: ctx.CreateSignal(), FocusChanged: ctx.CreateSignal() }`
    let source = original
      .replace('const sessions = ctx.GetService("Sessions")',
        `const sessions = { Routed: () => ${routed}, Changed: ctx.CreateSignal(), RoutedChanged: ctx.CreateSignal() }`)
      .replace('const server = ctx.GetService("Server")', `const __events = ctx.CreateSignal()\n  const server = ${server}`)
      .replace('store.Value("settings", {})', `store.Value("settings-snapshot", ${JSON.stringify(settings)})`)
    const chat = state === "composer" || state === "slash"
    if (!chat) source = source.replace('const composer = ctx.GetService("Composer")', `const composer = ${composer}`)
    const after = [
      chat ? "" : '  setTimeout(() => ctx.GetService("Layout").OpenSettings("ghost"), 150)',
      state === "slash" ? '  setTimeout(() => { composer.Focus && composer.Focus(); composer.InsertText("/ghost") }, 300)' : "",
      state === "menu" || state === "nofreemenu" ? '  setTimeout(() => void picker.openModes("mode"), 900)' : "",
      fire ? '  setTimeout(() => __events.Fire({ type: "session.execution.succeeded", serverId: "local", data: { id: "evt-1", data: { sessionID: "sample" } } }), 300)' : "",
    ].filter(Boolean).join("\n")
    source = source.replace(/\}\)\s*$/, `${after}\n})\n`)
    if (source.includes('ctx.GetService("Server")') || source.includes('ctx.GetService("Sessions")') || !source.includes("settings-snapshot") ||
        (!chat && !source.includes('OpenSettings("ghost")'))) {
      throw Error("Fixture injection failed")
    }
    writeFileSync(file, source)
    const env = { OPENCODE_NO_LOCAL_SERVER: "1", OPENCODE_DISABLE_AUTOUPDATE: "1", RUNE_DIRS_ROOT: profile }
    for (const k of ["SystemRoot", "WINDIR", "PATH", "COMSPEC"]) env[k] = process.env[k]
    for (const k of ["HOME", "USERPROFILE", "TEMP", "TMP", "APPDATA", "LOCALAPPDATA", "OPENCODE_CONFIG_DIR", "XDG_DATA_HOME", "XDG_STATE_HOME", "XDG_CACHE_HOME"]) env[k] = profile
    const tree = join(profile, "tree.json")
    const size = sized || (state === "narrow" ? "760x1500" : "1160x1500")
    const shot = join(out, name + ".png")
    const script = join(profile, "actions.json"), actions = []
    const snap = () => spawnSync(exe, ["--snap", shot, "--theme", theme, "--size", size,
      "--plugin-dir", join(root, "plugins"), "--scene", "streaming", "--at", chat ? "60" : actions.length ? "4" : "2", "--tree", tree,
      ...(actions.length ? ["--script", script] : [])], { env, cwd: profile, windowsHide: true, timeout: 30000, encoding: "utf8" })
    let result = snap()
    // Real clicks at the places the page drew: the picker button, then a model in the dialog.
    for (const [i, label] of (state === "picker" ? ["Choose the suggestion model"] : state === "picked" ? ["Choose the suggestion model", "Acme Large"] : []).entries()) {
      let rect
      JSON.parse(readFileSync(tree, "utf8"), (_, n) => { if (!rect && typeof n?.label === "string" && n.label.startsWith(label) && Array.isArray(n.rect)) rect = n.rect; return n })
      if (!rect) throw Error(`${name}: "${label}" was not drawn: ${JSON.parse(readFileSync(tree, "utf8")).elements.map((e) => e.label).filter(Boolean).slice(-15).join("; ")}`)
      const x = Math.round(rect[0] + rect[2] / 2), y = Math.round(rect[1] + rect[3] / 2), t = 1 + i * 1.2
      actions.push({ t, type: "move", x, y }, { t: t + 0.2, type: "click", x, y })
      writeFileSync(script, JSON.stringify(actions))
      result = snap()
    }
    if (result.status !== 0) throw result.error || Error(`${name}: exit ${result.status} ${result.signal} ${String(result.stderr).slice(-500)}`)
    const drawn = readFileSync(tree, "utf8")
    const expected = EXPECTED[state]
    if (!drawn.includes(expected) || (state === "picked" && !drawn.includes("Acme Large")) || drawn.includes("Stopped drawing")) {
      const labels = JSON.parse(drawn).elements.map((e) => e.label).filter(Boolean).slice(-25)
      throw Error(`${name}: expected ${expected}; ${labels.join("; ")}; ${String(result.stderr).slice(-600)}`)
    }
    console.log(name, expected, hash(shot))
  }
} finally {
  rmSync(root, { recursive: true, force: true })
}
