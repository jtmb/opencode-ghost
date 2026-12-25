#!/usr/bin/env node
/**
 * A persistent OpenCode Desktop testing instance for Ghost acceptance.
 *
 *   node scripts/desktop-test-instance.mjs start <scratch> [debugPort]
 *   node scripts/desktop-test-instance.mjs stop <scratch>
 *   node scripts/desktop-test-instance.mjs status <scratch>
 *   node scripts/desktop-test-instance.mjs logs <scratch>
 *   node scripts/desktop-test-instance.mjs store <scratch>
 *
 * Isolation comes from the app's own supported switches:
 *   OPENCODE_DESKTOP_USER_DATA, OPENCODE_DESKTOP_TEST_ROOT,
 *   OPENCODE_DESKTOP_ISOLATED_SERVER, OPENCODE_DESKTOP_REMOTE_DEBUGGING_PORT,
 *   OPENCODE_CONFIG_DIR and OPENCODE_DB.
 * The real APPDATA/HOME are left untouched so Electron can resolve its paths.
 * The shared desktop server channel is never set.
 */
import { spawn } from "node:child_process"
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs"
import { join, resolve } from "node:path"
import { DatabaseSync } from "node:sqlite"

const [, , action = "status", scratchArg, portArg] = process.argv
const root = resolve(scratchArg ?? "")
if (!scratchArg) throw new Error("scratch directory is required")
const stateFile = join(root, "instance.json")
const exe = process.env.OPENCODE_EXE ?? join(process.env.LOCALAPPDATA ?? "", "Programs", "ai.opencode.desktop", "OpenCode.exe")

function dirs() {
  const base = {
    userData: join(root, "desktop"),
    config: join(root, "config", "opencode"),
    data: join(root, "data"),
    state: join(root, "state"),
    cache: join(root, "cache"),
    work: join(root, "work"),
    home: join(root, "home"),
  }
  for (const dir of Object.values(base)) mkdirSync(dir, { recursive: true })
  // Electron resolves its known folders under USERPROFILE and exits with
  // "Failed to get 'appData' path" when they are missing.
  for (const dir of ["AppData/Roaming", "AppData/Local/Temp", "Documents", "Desktop", "Downloads"]) mkdirSync(join(base.home, dir), { recursive: true })
  return base
}

if (action === "start") {
  const base = dirs()
  const servicePort = Number(portArg ?? 28994)
  const fixturePort = Number(process.env.GHOST_FIXTURE_PORT ?? 47811)
  // "none" omits the setting, for a controlled catalog with no configured small model
  // or no inherited Ghost override.
  const ghostModel = process.env.GHOST_FIXTURE_MODEL ?? "fixture/broke"
  const smallModel = process.env.GHOST_FIXTURE_SMALL ?? "fixture/ok"
  const config = {
    $schema: "https://opencode.ai/config.json",
    // Only the loopback fixture provider is enabled: no real provider can be reached.
    enabled_providers: ["fixture"],
    provider: {
      fixture: {
        npm: "@ai-sdk/openai-compatible",
        name: "Fixture",
        options: { baseURL: `http://127.0.0.1:${fixturePort}/v1`, apiKey: "fixture" },
        models: { chat: { name: "Fixture chat" }, ok: { name: "Fixture ok" }, broke: { name: "Fixture broke" } },
      },
    },
    model: "fixture/chat",
    ...(smallModel === "none" ? {} : { small_model: smallModel }),
    plugins: [{ package: resolve(import.meta.dirname, ".."), options: ghostModel === "none" ? {} : { model: ghostModel } }],
  }
  // Written once per scratch profile; a relaunch must not touch it so its hash
  // can prove the Settings page never rewrites configuration.
  const configFile = join(base.config, "opencode.jsonc")
  if (!existsSync(configFile)) writeFileSync(configFile, `${JSON.stringify(config, null, 2)}\n`, "utf8")
  // A private service port keeps this instance off the owner's background service.
  const serviceFile = join(base.config, "service.json")
  if (!existsSync(serviceFile)) writeFileSync(serviceFile, `${JSON.stringify({ port: servicePort })}\n`, "utf8")
  const env = {
    ...process.env,
    OPENCODE_DESKTOP_USER_DATA: base.userData,
    OPENCODE_DESKTOP_TEST_ROOT: root,
    XDG_CONFIG_HOME: join(root, "config"),
    XDG_STATE_HOME: base.state,
    XDG_DATA_HOME: base.data,
    XDG_CACHE_HOME: base.cache,
    OPENCODE_CONFIG_DIR: base.config,
    OPENCODE_DB: join(base.data, "opencode.db"),
    OPENCODE_DISABLE_AUTOUPDATE: "1",
    OPENCODE_DISABLE_CLAUDE_CODE: "1",
    // The scratch directory sits inside the owner's config checkout; without this
    // the server walks up from its cwd and merges the owner's opencode.jsonc.
    OPENCODE_DISABLE_PROJECT_CONFIG: "1",
    // On Windows the app deletes XDG_STATE_HOME at startup and both the app and
    // the CLI fall back to the home directory for service.json, so a scratch
    // home is what separates this instance's service from the owner's.
    HOME: base.home,
    USERPROFILE: base.home,
  }
  delete env.OPENCODE_DESKTOP_SERVER_CHANNEL
  delete env.OPENCODE_CONFIG_CONTENT
  const child = spawn(exe, [], { env, cwd: base.work, detached: true, stdio: "ignore", windowsHide: false })
  child.unref()
  const record = {
    pid: child.pid,
    scratch: root,
    userData: base.userData,
    config: base.config,
    db: env.OPENCODE_DB,
    servicePort,
    fixturePort,
    ghostModel,
    smallModel,
    startedAt: new Date().toISOString(),
  }
  writeFileSync(stateFile, `${JSON.stringify(record, null, 2)}\n`, "utf8")
  console.log(JSON.stringify(record, null, 2))} else if (action === "stop") {
  const record = JSON.parse(readFileSync(stateFile, "utf8"))
  try {
    process.kill(record.pid)
    console.log(`stopped ${record.pid}`)
  } catch (error) {
    console.log(`already stopped: ${error.message}`)
  }
} else if (action === "status") {
  const record = JSON.parse(readFileSync(stateFile, "utf8"))
  let running = false
  try {
    process.kill(record.pid, 0)
    running = true
  } catch {}
  console.log(JSON.stringify({ ...record, running }, null, 2))
} else if (action === "logs") {
  const record = JSON.parse(readFileSync(stateFile, "utf8"))
  const logRoot = join(record.userData, "logs")
  const newest = existsSync(logRoot)
    ? readdirSync(logRoot, { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => entry.name).sort().pop()
    : undefined
  if (!newest) {
    console.log("no logs yet")
  } else {
    const dir = join(logRoot, newest)
    for (const name of ["renderer.log", "main.log"]) {
      const path = join(dir, name)
      if (!existsSync(path)) continue
      const lines = readFileSync(path, "utf8").split(/\r?\n/).filter((line) => /\[ghost\]|plugin bundle read failed/.test(line))
      console.log(`--- ${name}\n${lines.slice(-20).join("\n")}`)
    }
  }
} else if (action === "store") {
  const record = JSON.parse(readFileSync(stateFile, "utf8"))
  const dbPath = join(record.userData, "drafts.sqlite")
  if (!existsSync(dbPath)) throw new Error(`no store db at ${dbPath}`)
  const db = new DatabaseSync(dbPath, { readOnly: true })
  const rows = db.prepare("select name, key, value from state where key like '%ghost%'").all()
  console.log(JSON.stringify(rows, null, 2))
  db.close()
} else {
  throw new Error(`unknown action: ${action}`)
}
