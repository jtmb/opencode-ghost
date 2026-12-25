#!/usr/bin/env node
/**
 * Diagnostic launcher for a scratch OpenCode Desktop testing instance.
 * Captures the app's stdout/stderr so an early exit is visible.
 *
 *   node scripts/desktop-probe.mjs <scratch-dir> [seconds]
 */
import { spawn } from "node:child_process"
import { mkdirSync, writeFileSync } from "node:fs"
import { join, resolve } from "node:path"

const [, , scratchArg, secondsArg] = process.argv
const root = resolve(scratchArg ?? "artifacts/temp/ghost-desktop/probe")
const seconds = Number(secondsArg ?? 15)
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
const configDir = join(dirs.config, "opencode")
mkdirSync(configDir, { recursive: true })
writeFileSync(join(configDir, "opencode.jsonc"), `${JSON.stringify({ $schema: "https://opencode.ai/config.json", plugins: [{ package: resolve(import.meta.dirname, "..") }] }, null, 2)}\n`)

const env = {
  ...process.env,
  XDG_CONFIG_HOME: dirs.config,
  XDG_DATA_HOME: dirs.data,
  XDG_STATE_HOME: dirs.state,
  XDG_CACHE_HOME: dirs.cache,
  OPENCODE_CONFIG_DIR: configDir,
  OPENCODE_DB: join(dirs.data, "opencode", "opencode.db"),
  OPENCODE_DISABLE_AUTOUPDATE: "1",
  ELECTRON_ENABLE_LOGGING: "1",
  OPENCODE_DESKTOP_USER_DATA: join(root, "desktop"),
  OPENCODE_DESKTOP_TEST_ROOT: root,
  OPENCODE_DESKTOP_ISOLATED_SERVER: "1",
  OPENCODE_DESKTOP_REMOTE_DEBUGGING_PORT: "9444",
}
delete env.OPENCODE_DESKTOP_SERVER_CHANNEL
delete env.OPENCODE_CONFIG_CONTENT

const exe = process.env.OPENCODE_EXE ?? join(process.env.LOCALAPPDATA ?? "", "Programs", "ai.opencode.desktop", "OpenCode.exe")
const logPath = join(root, "probe-output.log")
const out = []
const child = spawn(exe, [`--user-data-dir=${join(root, "chromium")}`], {
  env,
  cwd: dirs.work,
  stdio: ["ignore", "pipe", "pipe"],
})
child.stdout.on("data", (chunk) => out.push(`[out] ${chunk}`))
child.stderr.on("data", (chunk) => out.push(`[err] ${chunk}`))
child.on("exit", (code, signal) => out.push(`[exit] code=${code} signal=${signal}`))

await new Promise((done) => setTimeout(done, seconds * 1000))
let alive = true
try {
  process.kill(child.pid, 0)
} catch {
  alive = false
}
writeFileSync(logPath, out.join(""), "utf8")
console.log(JSON.stringify({ pid: child.pid, alive, seconds, logPath, output: out.join("").slice(0, 3000) }, null, 2))
try {
  child.kill()
} catch {
  // already gone
}
