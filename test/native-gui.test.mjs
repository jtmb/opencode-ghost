// Desktop 2.6 Ghost window (gui/init.js + gui/lib/core.js) in the vendored Psychoscript host stub, with a synthetic
// composer, sessions, server replies and model list. No Desktop, server, model or account is used.
// Card 12.5 (owner, 2026-12-21): the Settings page follows the Kanban visual standard
// (veyra-core docs/memory/plugin-visual-standard-kanban.md); the behaviour follows the 2.5 Desktop part.
// and AGENTS.md (stateless generation, a free or chosen model and never another, one retained suggestion, cancellable work).
// The automatic choice is a free model of the chat's server (owner, 2026-12-22).
import assert from "node:assert/strict"
import test from "node:test"
import { fileURLToPath } from "node:url"
import stub from "./psychoscript-host.cjs"

const root = fileURLToPath(new URL("../gui", import.meta.url))
const settle = async () => { for (let i = 0; i < 8; i++) await new Promise((resolve) => setTimeout(resolve, 4)) }

const FREE = [{ input: 0, output: 0, cache: { read: 0, write: 0 } }]
const PAID = [{ input: 3, output: 15 }]
const model = (id, name, cost, more = {}) => ({ id, providerID: "acme", name, enabled: true, status: "active", variants: [], cost,
  capabilities: { input: ["text"], output: ["text"] }, ...more })
const MODELS = [model("mini", "Acme Mini", FREE, { variants: [{ id: "low" }, { id: "high" }] }), model("large", "Acme Large", PAID)]
const MESSAGES = [
  { type: "assistant", content: [{ type: "text", text: "Tests pass. Shall I also update the changelog?" }] },
  { type: "user", text: "run the tests" },
]

async function fixture(t, options = {}) {
  const calls = []
  const composer = {
    text: options.draft ?? "", focused: options.focused ?? true, ghost: "", inserted: [],
    TextChanged: stub.createSignal(), FocusChanged: stub.createSignal(),
    Active: () => options.noChat ? false : true,
    Text: () => composer.text,
    Focused: () => composer.focused,
    Composing: () => false,
    SetGhostText(text) { composer.ghost = text },
    ClearGhostText() { composer.ghost = "" },
    InsertText(text) { composer.inserted.push(text); composer.text += text; composer.ghost = ""; composer.TextChanged.Fire(composer.text) },
  }
  const type = (text) => { composer.text = text; composer.ghost = ""; composer.TextChanged.Fire(text) }
  let session = options.noChat ? null : { id: "chat-1", serverId: "local", directory: "sample/acme-web", busy: false, status: "idle", providerId: "acme", agent: "build" }
  const events = stub.createSignal()
  const reply = (json, ok = true, status = 200) => ({ ok, status, json, text: "" })
  const Server = {
    OnEvent: (prefix, where) => { calls.push({ subscribe: prefix, where }); return events },
    async RequestAsync(method, path, body, where) {
      calls.push({ method, path, body, where })
      if (path.startsWith("/api/session/")) return reply({ data: options.messages ?? MESSAGES, cursor: {} })
      if (path === "/api/model" && options.modelsPending) return options.modelsPending
      if (path === "/api/model" && options.modelsHang) return new Promise(() => {})
      if (path === "/api/model") return options.modelsFail ? reply({ message: "made-up failure" }, false, 500) : reply({ data: options.models ?? MODELS })
      if (path === "/api/provider") return reply({ data: [{ id: "acme", name: "Acme" }] })
      if (path === "/api/experimental/generate/text") {
        const refusal = options.refuse && options.refuse(body.model)
        if (refusal) return reply({ message: refusal }, false, 429)
        if (options.generateFails) return reply({ message: options.generateFails }, false, 502)
        return reply({ text: options.suggestion ?? "also update the changelog" })
      }
      return reply({}, false, 404)
    },
  }
  const Sessions = { Routed: () => session, Changed: stub.createSignal(), RoutedChanged: stub.createSignal() }
  const selects = []
  const Dialog = { async SelectAsync(spec) { selects.push(spec); return typeof options.choose === "function" ? options.choose(spec) : options.choose ?? null } }
  const menus = []
  const Menu = { async OpenAsync(spec) { menus.push(spec); return options.menu ? options.menu(spec) : null } }
  const opened = []
  const Layout = { OpenSettings: (id) => { opened.push(id) } }
  const settings = { version: 1, enabled: true, automatic: true, modelMode: "inherit", model: "", intervalSeconds: 10, debounceMs: 0, maxChars: 120,
    diagnostics: false, ...(options.settings || {}) }
  const host = stub.createHost({ root, library: "es2019", store: { settings }, services: { Server, Sessions, Composer: composer, Dialog, Menu, Layout } })
  t.after(() => host.dispose())
  await host.startWindow()
  const page = host.find("AddSettingsPage", "ghost")
  const draw = () => host.render(page)
  const command = (id) => host.find("AddCommand", id)
  const enabled = (id) => { const spec = command(id).spec; return typeof spec.enabled === "function" ? spec.enabled() : spec.enabled !== false }
  const finish = (id = "chat-1", eventID = `evt-${Math.random()}`) =>
    events.Fire({ type: "session.execution.succeeded", serverId: "local", data: { id: eventID, type: "session.execution.succeeded", data: { sessionID: id } } })
  const route = (next) => { session = next; Sessions.RoutedChanged.Fire(next ?? undefined) }
  const store = () => host.services?.Store
  return {
    host, page, draw, calls, composer, type, finish, route, command, enabled, selects, menus, opened, events, Sessions,
    setSession: (next) => { session = next; Sessions.Changed.Fire(next) },
    find: (key) => stub.findByKey(draw(), key), store,
    generations: () => calls.filter((c) => c.path === "/api/experimental/generate/text"),
  }
}

/** The Kanban visual standard, checked on the drawn tree. */
function look(tree) {
  const problems = []
  const buttons = stub.findAll(tree, (n) => n.type === "button")
  for (const b of buttons) {
    if (b.props.variant !== "neutral") problems.push(`button ${b.props.key} is ${b.props.variant}, not neutral`)
    if (!b.props.label) problems.push(`button ${b.props.key} has no label`)
    if (!b.props.text) problems.push(`button ${b.props.key} has no words`)
  }
  const stem = (word) => word.toLowerCase().replace(/-/g, "").replace(/(ions|ion|ing|s)$/, "")
  const words = (text) => String(text).split(/[^A-Za-z-]+/).filter((w) => w.length > 2).map(stem)
  for (const section of stub.findAll(tree, (n) => n.type === "settingsList")) {
    const name = String(section.props.title)
    if (words(name).includes("ghost")) problems.push(`section "${name}" repeats the page title`)
    for (const row of stub.findAll(section, (n) => n.type === "settingsRow")) {
      const title = String(row.props.title ?? "")
      if (!title) problems.push("untitled row in " + name)
      if (words(title).some((w) => words(name).includes(w) || w === "ghost")) problems.push(`row "${title}" repeats its section "${name}" or the page title`)
      if (/[.…]$/.test(title)) problems.push(`row "${title}" is a sentence`)
      const own = stub.findAll(row, (n) => n.type === "button").map((b) => String(b.props.text).toLowerCase())
      if (own.includes(title.toLowerCase())) problems.push(`row "${title}" only repeats its button`)
      const description = String(row.props.description ?? "")
      if (!description.trim() || /^[-—–]$/.test(description.trim())) problems.push(`row "${title}" has no description`)
      if (/\(s\)/.test(title + description)) problems.push(`row "${title}" uses (s)`)
    }
  }
  for (const node of stub.findAll(tree, (n) => n.type === "text")) {
    if (/^[-—–]?$/.test(String(node.props.content ?? node.children?.[0] ?? "").trim())) problems.push(`text ${node.props.key} is a placeholder`)
  }
  return problems
}

test("registers the Ghost page, its search entries and four commands; the manifest is valid", async (t) => {
  const f = await fixture(t)
  assert.deepEqual(f.host.manifest.id, "opencode-ghost")
  assert.equal(f.page.spec.title, "Ghost")
  assert.deepEqual(f.page.spec.entries.map((e) => e.id), ["ghost-suggestions", "ghost-automatic", "ghost-model", "ghost-status"])
  for (const id of ["accept", "accept-right", "suggest", "settings"]) assert.ok(f.command(id), `command ${id}`)
  assert.equal(f.command("accept").spec.bind, "tab")
  assert.equal(f.command("accept-right").spec.bind, "right")
  assert.equal(f.command("suggest").spec.bind, "mod+shift+g")
  assert.equal(f.command("accept").spec.hidden, true)
  await f.command("settings").spec.run()
  assert.deepEqual(f.opened, ["ghost"])
  assert.deepEqual(f.calls.find((c) => c.subscribe), { subscribe: "session.execution.succeeded", where: { server: "*" } })
})

test("the page meets the visual standard: three sections, neutral labelled buttons, guidance instead of dashes", async (t) => {
  const f = await fixture(t)
  f.draw()
  await settle()
  const tree = f.draw()
  assert.deepEqual(look(tree), [])
  assert.deepEqual(stub.findAll(tree, (n) => n.type === "settingsList").map((n) => n.props.title), ["Composer", "Model", "Diagnostics"])
  assert.match(f.find("ghost-last").props.description, /^None yet\. One appears after the next finished reply/)
  assert.equal(f.find("pick").props.text, "Choose a model")
  assert.equal(f.find("pick").props.disabled, false)
  assert.equal(f.find("effective").props.color, "text-muted")
})

test("off and manual-only states explain themselves and disable what no longer applies", async (t) => {
  const f = await fixture(t, { settings: { automatic: false } })
  let tree = f.draw()
  assert.deepEqual(look(tree), [])
  assert.equal(f.find("interval").props.disabled, true)
  assert.match(f.find("ghost-interval").props.description, /Applies when After each reply is on\./)
  assert.match(f.find("ghost-last").props.description, /Press Ctrl\+Shift\+G/)
  stub.fire(f.find("enabled"), "onChange", { checked: false })
  tree = f.draw()
  assert.deepEqual(look(tree), [])
  assert.equal(f.find("automatic").props.disabled, true)
  assert.match(f.find("ghost-last").props.description, /^Off\. Turn on Show suggestions/)
  assert.equal(f.enabled("suggest"), false, "the Ghost command is off with Ghost")
})

test("a finished reply suggests statelessly with a free model and shows it as composer ghost text", async (t) => {
  const f = await fixture(t)
  f.finish()
  await settle()
  const [generation] = f.generations()
  assert.ok(generation, "generate/text was called")
  assert.equal(generation.method, "POST")
  assert.deepEqual(generation.body.model, { id: "mini", providerID: "acme", variant: "low" }, "the free model, low effort")
  assert.match(generation.body.prompt, /run the tests/)
  assert.equal(f.calls.filter((c) => c.method === "POST" && c.path !== "/api/experimental/generate/text").length, 0, "no session is created")
  const read = f.calls.find((c) => c.path && c.path.startsWith("/api/session/chat-1/message"))
  assert.deepEqual(read.where, { server: "local", directory: "sample/acme-web" })
  assert.equal(f.composer.ghost, "also update the changelog")
  assert.match(f.find("ghost-last").props.description, /^Suggested 25 characters/)
})

test("Tab inserts the suggestion only in a focused empty composer, never sends it, and declines otherwise", async (t) => {
  const f = await fixture(t)
  f.finish()
  await settle()
  f.composer.focused = false
  assert.equal(f.enabled("accept"), false, "unfocused: Tab reaches the composer")
  f.composer.focused = true
  assert.equal(f.enabled("accept"), true)
  assert.equal(f.enabled("accept-right"), true)
  assert.equal(f.command("accept").spec.run(), undefined, "handled")
  assert.deepEqual(f.composer.inserted, ["also update the changelog"])
  assert.equal(f.composer.ghost, "")
  assert.equal(f.enabled("accept"), false, "nothing retained after acceptance")
  assert.equal(f.command("accept").spec.run(), false, "declined: the key goes on to the host")
  assert.equal(f.generations().length, 1)
})

test("the Ghost command never replaces a showing suggestion, even when it cannot insert it (2.5 parity)", async (t) => {
  const f = await fixture(t)
  f.finish()
  await settle()
  f.composer.focused = false
  f.command("suggest").spec.run()
  await settle()
  assert.equal(f.generations().length, 1, "no new request while the suggestion shows")
  assert.deepEqual(f.composer.inserted, [], "unfocused: nothing inserted")
  assert.equal(f.composer.ghost, "also update the changelog", "the suggestion still shows")
  f.composer.focused = true
  f.command("suggest").spec.run()
  assert.deepEqual(f.composer.inserted, ["also update the changelog"])
})

test("typing hides the suggestion, emptying the draft brings it back without a new request", async (t) => {
  const f = await fixture(t)
  f.finish()
  await settle()
  f.type("no")
  assert.equal(f.composer.ghost, "")
  assert.equal(f.enabled("accept"), false)
  f.type("")
  assert.equal(f.composer.ghost, "also update the changelog")
  assert.equal(f.generations().length, 1, "no generation on emptying")
})

test("typing while a reply is being suggested cancels it; a new turn or another chat drops the retained suggestion", async (t) => {
  const f = await fixture(t)
  f.finish()
  f.type("my own words")
  await settle()
  assert.equal(f.generations().length, 0, "the pending run was cancelled")
  f.type("")
  f.finish()
  await settle()
  assert.equal(f.composer.ghost, "also update the changelog")
  f.setSession({ id: "chat-1", serverId: "local", directory: "sample/acme-web", busy: true, status: "busy" })
  assert.equal(f.composer.ghost, "", "a new turn drops the old suggestion")
  f.setSession({ id: "chat-1", serverId: "local", directory: "sample/acme-web", busy: false, status: "idle", providerId: "acme" })
  f.finish()
  await settle()
  assert.equal(f.composer.ghost, "", "at most one automatic suggestion per minimum interval (10 s here)")
  f.command("suggest").spec.run()
  await settle()
  assert.equal(f.composer.ghost, "also update the changelog", "the Ghost command asks at once, skipping the interval")
  f.route({ id: "chat-2", serverId: "local", directory: "sample/acme-api", busy: false, status: "idle" })
  assert.equal(f.composer.ghost, "", "another chat never shows this chat's suggestion")
  assert.match(f.find("ghost-last").props.description, /^Waiting for a finished reply|^None yet/)
})

test("the same completion delivered twice suggests once; another chat's completion is ignored", async (t) => {
  const f = await fixture(t)
  f.finish("chat-1", "evt-a")
  f.finish("chat-1", "evt-a")
  f.finish("chat-other", "evt-b")
  await settle()
  assert.equal(f.generations().length, 1)
})

test("with no free model Ghost never generates, says why and toasts the first failure only", async (t) => {
  const f = await fixture(t, { models: [model("large", "Acme Large", PAID), model("plan", "Acme Plan", undefined)] })
  f.finish()
  await settle()
  assert.equal(f.generations().length, 0, "a paid model, or one with no price listed, is never used instead")
  assert.match(f.find("ghost-last").props.description, /lists no free model\. Choose an explicit model/)
  f.finish()
  await settle()
  const toasts = f.host.toasts.filter((x) => x.title === "Ghost cannot suggest")
  assert.equal(toasts.length, 1)
})

test("the model picker lists the chat's models, saves an explicit choice and offers its variants", async (t) => {
  const f = await fixture(t, { choose: (spec) => spec.options.find((o) => o.label === "Acme Large").value })
  f.draw()
  await settle()
  stub.fire(f.find("pick"), "onPress")
  await settle()
  assert.equal(f.selects[0].title, "Suggestion model")
  assert.deepEqual(f.selects[0].options.map((o) => o.label), ["Acme Large", "Acme Mini"])
  assert.equal(f.find("mode").props.label, "Model source: Explicit model")
  assert.equal(f.find("pick").props.text, "Acme Large")
  assert.match(JSON.stringify(f.find("effective")), /"Acme Large"/, "In use names the explicit model as the picker does")
  assert.match(f.find("ghost-effective").props.description, /^Your explicit choice\./)
  assert.equal(f.find("variant"), undefined, "Acme Large has no variants")
  f.finish()
  await settle()
  assert.deepEqual(f.generations().map((c) => c.body.model), [{ id: "large", providerID: "acme" }], "the next suggestion uses the chosen model")
  assert.deepEqual(look(f.draw()), [])
})

test("picker states: no chat names the step, a failed list offers Retry, a withdrawn model turns In use red", async (t) => {
  const none = await fixture(t, { noChat: true })
  none.draw()
  await settle()
  assert.equal(none.find("pick").props.disabled, true)
  assert.match(none.find("ghost-model-explicit").props.description, /Open a chat to load its server's models\./)
  assert.deepEqual(look(none.draw()), [])

  const failed = await fixture(t, { modelsFail: true })
  failed.draw()
  await settle()
  assert.equal(failed.find("retry").props.variant, "neutral")
  assert.match(failed.find("ghost-model-explicit").props.description, /could not be loaded\. Press Retry\./)
  assert.deepEqual(look(failed.draw()), [])

  const gone = await fixture(t, { settings: { modelMode: "explicit", model: "acme/retired" } })
  gone.draw() // the open Settings page loads the chat's model list
  await settle()
  gone.finish()
  await settle()
  assert.equal(gone.generations().length, 0, "a withdrawn model is never swapped for another")
  assert.equal(gone.find("effective").props.color, "status-danger")
  assert.match(gone.find("ghost-effective").props.description, /acme\/retired is no longer available/)
  assert.doesNotMatch(gone.find("ghost-model-explicit").props.description, /acme\/retired/, "said once, under In use")
  assert.deepEqual(look(gone.draw()), [])
})

test("closing the window clears the ghost text it showed", async (t) => {
  const f = await fixture(t)
  f.finish()
  await settle()
  assert.equal(f.composer.ghost, "also update the changelog")
  f.host.dispose()
  assert.equal(f.composer.ghost, "")
})

test("the package loads the 2.6 window and every search entry names a row, never a section", async () => {
  const { readFileSync } = await import("node:fs")
  const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"))
  assert.equal(pkg.exports["./gui-experimental"], "./gui/plugin.toml")
  assert.ok(pkg.files.includes("gui") && pkg.files.includes("dist"), "ships the 2.6 window and keeps dist")
  const toml = readFileSync(new URL("../gui/plugin.toml", import.meta.url), "utf8")
  const fromToml = [...toml.matchAll(/id = "(ghost-[a-z-]+)"\ntitle = "([^"]+)"/g)].map(([, id, title]) => id + "=" + title)
  const init = readFileSync(new URL("../gui/init.js", import.meta.url), "utf8")
  const fromPage = [...init.matchAll(/\{ id: "(ghost-[a-z-]+)", title: "([^"]+)"/g)].map(([, id, title]) => id + "=" + title)
  assert.deepEqual(fromToml, fromPage, "plugin.toml search entries match the page's entries")
  const sections = [...init.matchAll(/settingsList\(\{ key: "[a-z]+", title: "([^"]+)"/g)].map(([, title]) => title)
  assert.deepEqual(sections, ["Composer", "Model", "Diagnostics"])
  for (const entry of fromPage) assert.ok(!sections.includes(entry.split("=")[1]), entry + " repeats a section title")
})

test("Right Arrow accepts too; turning Ghost off or changing the model drops the suggestion; Event toasts reports every outcome", async (t) => {
  const f = await fixture(t, { settings: { diagnostics: true }, menu: () => "auto" })
  f.finish()
  await settle()
  assert.ok(f.host.toasts.some((x) => x.title === "Ghost" && /Suggested 25 characters/.test(x.description)), "Event toasts: the success is toasted")
  assert.equal(f.command("accept-right").spec.run(), undefined, "Right Arrow is handled")
  assert.deepEqual(f.composer.inserted, ["also update the changelog"])
  f.type("")
  f.command("suggest").spec.run()
  await settle()
  assert.equal(f.composer.ghost, "also update the changelog")
  stub.fire(f.find("mode"), "onPress")
  await settle()
  assert.equal(f.composer.ghost, "", "a model change drops the suggestion")
  f.command("suggest").spec.run()
  await settle()
  assert.equal(f.composer.ghost, "also update the changelog")
  stub.fire(f.find("enabled"), "onChange", { checked: false })
  assert.equal(f.composer.ghost, "", "turning Ghost off drops the suggestion")
  assert.equal(f.enabled("accept"), false)
})

test("while the model list loads the picker shows a loader, never a placeholder value", async (t) => {
  const f = await fixture(t, { modelsHang: true })
  f.draw()
  await settle()
  assert.ok(f.find("models-loader"), "loader shown")
  assert.equal(f.find("pick"), undefined)
  assert.deepEqual(look(f.draw()), [])
})

test("Source is a menu; Automatic free model names the free model it will ask", async (t) => {
  const f = await fixture(t, { menu: () => "auto" })
  f.draw()
  await settle()
  stub.fire(f.find("mode"), "onPress")
  await settle()
  assert.deepEqual(f.menus[0].items, [
    { id: "inherit", title: "Plugin setting, else automatic", checked: true },
    { id: "auto", title: "Automatic free model", checked: false },
    { id: "explicit", title: "Explicit model", checked: false },
  ])
  assert.equal(f.menus[0].anchorKey, "mode")
  assert.equal(f.find("mode").props.label, "Model source: Automatic free model")
  assert.match(JSON.stringify(f.find("effective")), /"Acme Mini, low"/)
  assert.match(stub.textOf(f.find("mode")), /Automatic free model/)
  stub.fire(f.find("mode"), "onKey", "Enter")
  await settle()
  assert.equal(f.menus.length, 2, "the keyboard opens it too")
  assert.doesNotMatch(JSON.stringify(f.draw()), /small model/i)
  assert.deepEqual(look(f.draw()), [])
})

test("with no free model the automatic choices are greyed out and the page says why", async (t) => {
  const f = await fixture(t, { models: [model("large", "Acme Large", PAID)], menu: () => "auto", settings: { modelMode: "explicit", model: "acme/large" } })
  f.draw()
  await settle()
  stub.fire(f.find("mode"), "onPress")
  await settle()
  assert.deepEqual(f.menus[0].items.map((i) => [i.id, i.enabled, i.detail]),
    [["inherit", false, "No free model"], ["auto", false, "No free model"], ["explicit", undefined, undefined]])
  assert.equal(f.find("mode").props.label, "Model source: Explicit model", "a greyed-out choice is never saved")
  assert.match(f.find("ghost-model").props.description, /Automatic free model is greyed out: this chat's server lists no free model\./)

  const saved = await fixture(t, { models: [model("large", "Acme Large", PAID)], settings: { modelMode: "auto" } })
  saved.draw()
  await settle()
  assert.match(JSON.stringify(saved.find("effective")), /"No free model"/)
  assert.equal(saved.find("effective").props.color, "status-danger")
  assert.match(saved.find("ghost-effective").props.description, /lists no free model\. Ghost cannot suggest until you choose an Explicit model/)
  assert.deepEqual(look(saved.draw()), [])
})

test("Source, Explicit model opens the picker when nothing is chosen yet; closing it keeps the old choice", async (t) => {
  let answer = null
  const f = await fixture(t, { menu: () => "explicit", choose: () => answer })
  f.draw()
  await settle()
  stub.fire(f.find("mode"), "onPress")
  await settle()
  assert.equal(f.selects.length, 1)
  assert.equal(f.find("mode").props.label, "Model source: Plugin setting, else automatic")
  answer = f.selects[0].options.find((o) => o.label === "Acme Large").value
  stub.fire(f.find("mode"), "onPress")
  await settle()
  assert.equal(f.find("mode").props.label, "Model source: Explicit model")
  assert.equal(f.find("pick").props.text, "Acme Large")
})

test("a free model that refuses is followed by the next free one, and the next suggestion starts there", async (t) => {
  const f = await fixture(t, {
    models: [model("mini", "Acme Mini", FREE), model("nano", "Acme Nano", FREE), model("large", "Acme Large", PAID), model("flash", "Other Flash", FREE, { providerID: "other" })],
    refuse: (m) => (m.providerID === "acme" ? "Free usage limit reached." : ""),
  })
  f.finish()
  await settle()
  assert.deepEqual(f.generations().map((c) => c.body.model.id), ["mini", "flash"], "a used-up allowance covers the provider's other free models")
  assert.equal(f.composer.ghost, "also update the changelog")
  f.setSession({ id: "chat-1", serverId: "local", directory: "sample/acme-web", busy: true, status: "busy" })
  f.setSession({ id: "chat-1", serverId: "local", directory: "sample/acme-web", busy: false, status: "idle", providerId: "acme" })
  f.command("suggest").spec.run()
  await settle()
  assert.deepEqual(f.generations().map((c) => c.body.model.id), ["mini", "flash", "flash"])
})

test("when every free model refuses Ghost stops at three, says what the last one said and never asks a paid one", async (t) => {
  const f = await fixture(t, {
    models: [model("large", "Acme Large", PAID), ...["a", "b", "c", "d"].map((id) => model(id, id, FREE))],
    refuse: () => "made-up refusal",
  })
  f.finish()
  await settle()
  assert.deepEqual(f.generations().map((c) => c.body.model.id), ["a", "b", "c"])
  assert.equal(f.find("ghost-last").props.description, "3 free models refused. The last one said: made-up refusal")
})

test("a cancelled run whose model list then fails leaves no error behind", async (t) => {
  let fail
  const f = await fixture(t, { modelsPending: new Promise((_, reject) => { fail = reject }) })
  f.finish()
  await settle()
  assert.equal(f.calls.filter((c) => c.path === "/api/model").length, 1, "the run waits for the model list")
  f.type("my own words")
  fail(new Error("made-up abort"))
  await settle()
  assert.doesNotMatch(JSON.stringify(f.find("ghost-last")), /made-up abort/)
  assert.equal(f.host.toasts.length, 0)
})

test("the open page reads an old model list again once, never while the picker is open, and keeps the choice made meanwhile", async (t) => {
  const options = { models: MODELS }
  let answer
  options.choose = () => new Promise((resolve) => { answer = resolve })
  const f = await fixture(t, options)
  // The window runs in its own context, with its own clock.
  const clock = f.command("suggest").spec.run.constructor("return Date")()
  const real = clock.now
  let skew = 0
  clock.now = () => real() + skew
  const reads = () => f.calls.filter((c) => c.path === "/api/model").length
  f.draw()
  await settle()
  assert.equal(reads(), 1)
  stub.fire(f.find("pick"), "onPress")
  await settle()
  options.models = [...MODELS, model("nano", "Acme Nano", FREE)]
  skew = 31_000
  f.draw()
  await settle()
  assert.equal(reads(), 1, "no new read under an open picker")
  answer(f.selects[0].options.find((o) => o.label === "Acme Large").value)
  await settle()
  for (let i = 0; i < 5; i++) { f.draw(); await settle() }
  assert.equal(reads(), 2, "one read, however often the page is drawn")
  assert.equal(f.find("pick").props.text, "Acme Large", "the choice survives the new list")
  stub.fire(f.find("pick"), "onPress")
  await settle()
  assert.deepEqual(f.selects[1].options.map((o) => o.label), ["Acme Large", "Acme Mini", "Acme Nano"])
  answer(null)
})

test("Settings lists the models of the chat's own server, even while no chat is routed", async (t) => {
  const f = await fixture(t)
  f.route({ id: "far", serverId: "pi", directory: "sample/acme-web", busy: false, status: "idle", providerId: "acme" })
  f.draw()
  f.route(null)
  f.draw()
  await settle()
  const reads = f.calls.filter((c) => c.path === "/api/model" || c.path === "/api/provider")
  assert.ok(reads.length >= 2)
  assert.deepEqual([...new Set(reads.map((c) => c.where.server))], ["pi"])
})
