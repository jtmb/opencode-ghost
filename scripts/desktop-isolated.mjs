#!/usr/bin/env node
/**
 * Launch an isolated OpenCode Desktop for Ghost acceptance checks.
 *
 *   node scripts/desktop-isolated.mjs start <scratch-dir> [port]
 *   node scripts/desktop-isolated.mjs stop  <scratch-dir>
 *   node scripts/desktop-isolated.mjs status <scratch-dir>
 *
 * The instance gets its own HOME/USERPROFILE, APPDATA, LOCALAPPDATA, TEMP,
 * XDG dirs, OPENCODE_CONFIG_DIR, OPENCODE_DB and a private DevTools port. It
 * loads this checkout's Ghost plugin only, through a scratch opencode.jsonc,
 * and never touches the shared Desktop service or the user's config.
 * The shared OPENCODE_DESKTOP_SERVER_CHANNEL is deliberately not set.
 */
import { spawn } from "node:child_process"
import { mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs"
import { homedir } from "node:os"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"

const HERE = dirname(fileURLToPath(import.meta.url))
const PLUGIN = resolve(HERE, "..")
const EXE = process.env.OPENCODE_EXE ?? join(process.env.LOCALAPPDATA ?? "", "Programs", "ai.opencode.desktop", "OpenCode.exe")
const [, , action = "start", scratchArg, portArg] = process.argv

function resolveScratch(input) {
  if (!input) throw new Error("scratch directory is required")
  return resolve(input)
}

function environment(root, port) {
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
    ...process.env,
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

function writeConfig(dirs) {
  const configDir = join(dirs.config, "opencode")
  mkdirSync(configDir, { recursive: true })
  const config = {
    $schema: "https://opencode.ai/config.json",
    plugins: [{ package: PLUGIN, options: { maxChars: 80, debug: false } }],
  }
  const path = join(configDir, "opencode.jsonc")
  writeFileSync(path, `${JSON.stringify(config, null, 2)}\n`, "utf8")
  return path
}

function statePath(root) {
  return join(root, "instance.json")
}

if (action === "start") {
  const root = resolveScratch(scratchArg)
  if (!existsSync(EXE)) throw new Error(`OpenCode.exe not found at ${EXE}`)
  const port = Number(portArg ?? 9333)
  const { env, dirs } = environment(root, port)
  const config = writeConfig(dirs)
  const child = spawn(EXE, [`--remote-debugging-port=${port}`, `--user-data-dir=${join(root, "chromium")}`], {
    env,
    cwd: dirs.work,
    detached: true,
    stdio: "ignore",
    windowsHide: false,
  })
  child.unref()
  const record = {
    pid: child.pid,
    port,
    scratch: root,
    config,
    plugin: PLUGIN,
    startedAt: new Date().toISOString(),
    home: dirs.home,
    appdata: dirs.appdata,
    localappdata: dirs.localappdata,
    temp: dirs.temp,
    configDir: env.OPENCODE_CONFIG_DIR,
    db: env.OPENCODE_DB,
  }
  writeFileSync(statePath(root), `${JSON.stringify(record, null, 2)}\n`, "utf8")
  console.log(JSON.stringify(record, null, 2))
} else if (action === "stop") {
  const root = resolveScratch(scratchArg)
  const record = JSON.parse(readFileSync(statePath(root), "utf8"))
  try {
    process.kill(record.pid)
    console.log(`stopped pid ${record.pid}`)
  } catch (error) {
    console.log(`pid ${record.pid} already stopped: ${error.message}`)
  }
} else if (action === "status") {
  const root = resolveScratch(scratchArg)
  const record = JSON.parse(readFileSync(statePath(root), "utf8"))
  try {
    process.kill(record.pid, 0)
    console.log(JSON.stringify({ ...record, running: true }, null, 2))
  } catch {
    console.log(JSON.stringify({ ...record, running: false }, null, 2))
  }
} else {
  throw new Error(`Unknown action: ${action}`)
}
