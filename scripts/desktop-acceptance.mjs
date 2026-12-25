#!/usr/bin/env node
/**
 * Detached Desktop acceptance run for Ghost.
 *
 *   node scripts/desktop-acceptance.mjs run <scratch-dir> <report-dir> [delaySeconds]
 *   node scripts/desktop-acceptance.mjs plan <scratch-dir>
 *
 * It waits `delaySeconds`, closes the running OpenCode Desktop, starts an
 * isolated instance from this checkout with scratch env + private CDP port,
 * captures a cold-start snapshot, opens Settings → Ghost and screenshots it,
 * then stops the isolated instance and relaunches the normal Desktop.
 *
 * Everything is written under <report-dir> so the run can be inspected even if
 * the calling turn was interrupted by the restart.
 */
import { spawn, spawnSync } from "node:child_process"
import { mkdirSync, appendFileSync, writeFileSync, readFileSync } from "node:fs"
import { join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { dirname } from "node:path"

const HERE = dirname(fileURLToPath(import.meta.url))
const PLUGIN = resolve(HERE, "..")
const EXE = process.env.OPENCODE_EXE ?? join(process.env.LOCALAPPDATA ?? "", "Programs", "ai.opencode.desktop", "OpenCode.exe")
const [, , action = "run", scratchArg, reportArg, delayArg] = process.argv
const ORIGINAL_ENV = { ...process.env }

function resolveDir(value, name) {
  if (!value) throw new Error(`${name} is required`)
  return resolve(value)
}

function log(reportDir, event, detail = {}) {
  const line = JSON.stringify({ at: new Date().toISOString(), event, ...detail })
  appendFileSync(join(reportDir, "run.log"), `${line}\n`, "utf8")
  console.log(line)
}

const sleep = (ms) => new Promise((done) => setTimeout(done, ms))

function scratchEnv(root, port) {
  const dirs = {
    home: join(root, "home"),
    appdata: join(root, "appdata"),
    localappdata: join(root, "localappdata"),
    temp: join(root, "temp"),
    config: join(root, "config"),
    data: join(root, "data"),
    state: join(root, "state"),
    cache: join(root, "cache"),
    work: join(root, "work"),
  }
  for (const dir of Object.values(dirs)) mkdirSync(dir, { recursive: true })
  const env = {
    ...ORIGINAL_ENV,
    HOME: dirs.home,
    USERPROFILE: dirs.home,
    APPDATA: dirs.appdata,
    LOCALAPPDATA: dirs.localappdata,
    TEMP: dirs.temp,
    TMP: dirs.temp,
    XDG_CONFIG_HOME: dirs.config,
    XDG_DATA_HOME: dirs.data,
    XDG_STATE_HOME: dirs.state,
    XDG_CACHE_HOME: dirs.cache,
    OPENCODE_CONFIG_DIR: join(dirs.config, "opencode"),
    OPENCODE_DB: join(dirs.data, "opencode", "opencode.db"),
    OPENCODE_DISABLE_AUTOUPDATE: "1",
    OPENCODE_DISABLE_CLAUDE_CODE: "1",
  }
  delete env.OPENCODE_DESKTOP_SERVER_CHANNEL
  delete env.OPENCODE_CONFIG_CONTENT
  return { env, dirs }
}

function writeIsolatedConfig(dirs) {
  const configDir = join(dirs.config, "opencode")
  mkdirSync(configDir, { recursive: true })
  const path = join(configDir, "opencode.jsonc")
  writeFileSync(path, `${JSON.stringify({ $schema: "https://opencode.ai/config.json", plugins: [{ package: PLUGIN }] }, null, 2)}\n`, "utf8")
  return path
}

function pidList() {
  const out = spawnSync("tasklist", ["/FI", "IMAGENAME eq OpenCode.exe", "/FO", "CSV", "/NH"], { encoding: "utf8" })
  return (out.stdout ?? "")
    .split(/\r?\n/)
    .map((line) => line.split('","')[1])
    .filter((value) => /^\d+$/.test(value ?? ""))
    .map(Number)
}

async function closeDesktop(reportDir) {
  const pids = pidList()
  log(reportDir, "desktop.close.start", { pids })
  for (const pid of pids) spawnSync("taskkill", ["/PID", String(pid), "/T", "/F"], { encoding: "utf8" })
  for (let i = 0; i < 30; i++) {
    if (pidList().length === 0) break
    await sleep(500)
  }
  log(reportDir, "desktop.close.done", { remaining: pidList() })
}

async function cdpTarget(port) {
  for (let i = 0; i < 90; i++) {
    try {
      const response = await fetch(`http://127.0.0.1:${port}/json/list`)
      if (response.ok) {
        const list = await response.json()
        const page = list.find((item) => item.type === "page")
        if (page?.webSocketDebuggerUrl) return page
      }
    } catch {
      // not up yet
    }
    await sleep(1000)
  }
  throw new Error(`CDP did not come up on ${port}`)
}

function connect(url) {
  return new Promise((resolveSocket, reject) => {
    const socket = new WebSocket(url)
    socket.addEventListener("open", () => resolveSocket(socket))
    socket.addEventListener("error", () => reject(new Error("CDP socket error")))
  })
}

let nextID = 1
function send(socket, method, params = {}) {
  const id = nextID++
  return new Promise((resolveResult, reject) => {
    const onMessage = (event) => {
      const message = JSON.parse(event.data)
      if (message.id !== id) return
      socket.removeEventListener("message", onMessage)
      if (message.error) reject(new Error(`${method}: ${message.error.message}`))
      else resolveResult(message.result)
    }
    socket.addEventListener("message", onMessage)
    socket.send(JSON.stringify({ id, method, params }))
  })
}

async function evaluate(socket, expression) {
  const result = await send(socket, "Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true })
  return result.result?.value
}

async function screenshot(socket, reportDir, name) {
  const result = await send(socket, "Page.captureScreenshot", { format: "png" })
  const path = join(reportDir, name)
  writeFileSync(path, Buffer.from(result.data, "base64"))
  return path
}

async function waitFor(socket, predicate, timeoutMs = 20_000) {
  const started = Date.now()
  while (Date.now() - started < timeoutMs) {
    const text = await evaluate(socket, "document.body.innerText")
    if (typeof text === "string" && predicate(text)) return text
    await sleep(500)
  }
  return undefined
}

async function clickByLabel(socket, pattern) {
  return evaluate(
    socket,
    `(() => {
      const nodes = [...document.querySelectorAll('[aria-label],[title]')]
      const node = nodes.find((item) => ${pattern}.test(item.getAttribute('aria-label') || item.getAttribute('title') || ''))
      if (!node) return false
      node.click()
      return true
    })()`,
  )
}

async function clickByText(socket, text) {
  return evaluate(
    socket,
    `(() => {
      const nodes = [...document.querySelectorAll('button,a,[role="button"],[role="tab"],[role="menuitem"]')]
      const node = nodes.find((item) => (item.textContent || '').trim() === ${JSON.stringify(text)})
      if (!node) return false
      node.click()
      return true
    })()`,
  )
}

if (action === "run") {
  const root = resolveDir(scratchArg, "scratch")
  const reportDir = resolveDir(reportArg, "report")
  const delay = Number(delayArg ?? 20)
  mkdirSync(root, { recursive: true })
  mkdirSync(reportDir, { recursive: true })
  writeFileSync(join(reportDir, "run.log"), "")
  const port = 9333
  const report = { startedAt: new Date().toISOString(), port, scratch: root, steps: [] }
  const step = (name, value) => {
    report.steps.push({ at: new Date().toISOString(), name, value })
    log(reportDir, name, { value })
  }

  try {
    log(reportDir, "run.scheduled", { delaySeconds: delay })
    await sleep(delay * 1000)

    await closeDesktop(reportDir)
    step("desktop.closed", { remaining: pidList() })

    const { env, dirs } = scratchEnv(root, port)
    const config = writeIsolatedConfig(dirs)
    const isolated = spawn(EXE, [`--remote-debugging-port=${port}`, `--user-data-dir=${join(root, "chromium")}`], {
      env,
      cwd: dirs.work,
      detached: true,
      stdio: "ignore",
    })
    isolated.unref()
    step("isolated.launch", { pid: isolated.pid, config, configDir: env.OPENCODE_CONFIG_DIR, db: env.OPENCODE_DB })

    const page = await cdpTarget(port)
    const socket = await connect(page.webSocketDebuggerUrl)
    step("cdp.connected", { url: page.url, title: page.title })

    await sleep(4000)
    const cold = await evaluate(
      socket,
      `JSON.stringify({ title: document.title, url: location.href, text: document.body.innerText.slice(0, 2000), aria: [...document.querySelectorAll('[aria-label]')].map((n) => n.getAttribute('aria-label')).filter(Boolean).slice(0, 150) })`,
    )
    step("cold.start", cold)
    report.coldScreenshot = await screenshot(socket, reportDir, "cold-start.png")

    let opened = await clickByLabel(socket, "/settings|preferences/i")
    step("settings.open.label", opened)
    if (!opened) {
      await send(socket, "Input.dispatchKeyEvent", { type: "keyDown", modifiers: 2, key: "k", code: "KeyK", windowsVirtualKeyCode: 75 })
      await send(socket, "Input.dispatchKeyEvent", { type: "keyUp", modifiers: 2, key: "k", code: "KeyK", windowsVirtualKeyCode: 75 })
      await sleep(600)
      await send(socket, "Input.insertText", { text: "settings" })
      await sleep(400)
      await send(socket, "Input.dispatchKeyEvent", { type: "keyDown", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13 })
      await send(socket, "Input.dispatchKeyEvent", { type: "keyUp", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13 })
      step("settings.open.palette", true)
    }

    const settingsText = await waitFor(socket, (text) => /settings/i.test(text))
    step("settings.visible", settingsText ? settingsText.slice(0, 1500) : null)
    report.settingsScreenshot = await screenshot(socket, reportDir, "settings.png")

    const ghostClicked = await clickByText(socket, "Ghost")
    step("ghost.page.click", ghostClicked)
    const ghostText = await waitFor(socket, (text) => /Minimum interval|Suggestion model/i.test(text), 15_000)
    step("ghost.page.visible", ghostText ? ghostText.slice(0, 2500) : null)
    report.ghostScreenshot = await screenshot(socket, reportDir, "ghost-settings.png")

    const closing = await evaluate(socket, "document.body.innerText")
    step("ghost.page.found", Boolean(closing && /Minimum interval/.test(closing)))

    socket.close()
    spawnSync("taskkill", ["/PID", String(isolated.pid), "/T", "/F"], { encoding: "utf8" })
    step("isolated.stopped", { pid: isolated.pid })
  } catch (error) {
    step("error", { message: String(error?.stack ?? error) })
  } finally {
    // Relaunch the owner's normal Desktop from its original environment.
    const relaunch = spawn(EXE, [], { env: ORIGINAL_ENV, detached: true, stdio: "ignore" })
    relaunch.unref()
    report.relaunched = { pid: relaunch.pid }
    report.finishedAt = new Date().toISOString()
    writeFileSync(join(reportDir, "report.json"), `${JSON.stringify(report, null, 2)}\n`, "utf8")
    log(reportDir, "done", { relaunched: relaunch.pid })
  }
} else if (action === "plan") {
  const root = resolveDir(scratchArg, "scratch")
  const { env, dirs } = scratchEnv(root, 9333)
  console.log(JSON.stringify({ root, exe: EXE, plugin: PLUGIN, env: { OPENCODE_CONFIG_DIR: env.OPENCODE_CONFIG_DIR, OPENCODE_DB: env.OPENCODE_DB }, dirs }, null, 2))
} else {
  throw new Error(`Unknown action: ${action}`)
}
