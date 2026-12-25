#!/usr/bin/env node
/**
 * Manual Desktop acceptance helper (read-only by default).
 *
 *   node scripts/desktop-cdp.mjs snapshot
 *   node scripts/desktop-cdp.mjs screenshot <path>
 *   node scripts/desktop-cdp.mjs eval "<expression>"
 *
 * It talks to the running OpenCode Desktop window over the Chrome DevTools
 * Protocol on 127.0.0.1:9222 (the app sets --remote-debugging-port when it is
 * available). It never types, clicks or navigates unless an `eval` you supply
 * does so; prefer read-only expressions and record the output as evidence.
 */
const HOST = process.env.OPENCODE_CDP_HOST ?? "127.0.0.1:9222"
const [, , action = "snapshot", ...rest] = process.argv

async function targets() {
  const response = await fetch(`http://${HOST}/json/list`)
  if (!response.ok) throw new Error(`CDP list failed: HTTP ${response.status}`)
  return response.json()
}

async function page() {
  const list = await targets()
  const candidate = list.find((item) => item.type === "page" && /^app:|^http:\/\/127\.0\.0\.1/.test(item.url)) ?? list.find((item) => item.type === "page")
  if (!candidate?.webSocketDebuggerUrl) throw new Error("No page target with a debugger URL")
  return candidate
}

function connect(url) {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(url)
    socket.addEventListener("open", () => resolve(socket))
    socket.addEventListener("error", (event) => reject(new Error(`CDP socket error: ${event.message ?? "unknown"}`)))
  })
}

let nextID = 1
function send(socket, method, params = {}) {
  const id = nextID++
  return new Promise((resolve, reject) => {
    const onMessage = (event) => {
      const message = JSON.parse(event.data)
      if (message.id !== id) return
      socket.removeEventListener("message", onMessage)
      if (message.error) reject(new Error(`${method}: ${message.error.message}`))
      else resolve(message.result)
    }
    socket.addEventListener("message", onMessage)
    socket.send(JSON.stringify({ id, method, params }))
  })
}

const target = await page()
const socket = await connect(target.webSocketDebuggerUrl)

if (action === "snapshot") {
  const result = await send(socket, "Runtime.evaluate", {
    expression: `JSON.stringify({
      title: document.title,
      url: location.href,
      visibleText: document.body.innerText.slice(0, 1200),
      ariaLabels: [...document.querySelectorAll("[aria-label]")].map((node) => node.getAttribute("aria-label")).filter(Boolean).slice(0, 200)
    })`,
    returnByValue: true,
    awaitPromise: false,
  })
  console.log(result.result.value)
} else if (action === "screenshot") {
  const path = rest[0]
  if (!path) throw new Error("screenshot needs a path")
  const result = await send(socket, "Page.captureScreenshot", { format: "png" })
  const { writeFileSync } = await import("node:fs")
  writeFileSync(path, Buffer.from(result.data, "base64"))
  console.log(`screenshot written: ${path}`)
} else if (action === "eval") {
  const expression = rest.join(" ")
  if (!expression) throw new Error("eval needs an expression")
  const result = await send(socket, "Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true })
  console.log(JSON.stringify(result.result.value ?? result.result.description ?? null))
} else {
  throw new Error(`Unknown action: ${action}`)
}

socket.close()
