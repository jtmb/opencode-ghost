#!/usr/bin/env node
/**
 * Deterministic loopback OpenAI-compatible provider for Ghost Desktop acceptance.
 * No external traffic: every request is answered locally and recorded (model,
 * stream flag, request kind, outcome) without message bodies.
 *
 *   node scripts/desktop-fixture-provider.mjs <port> <log.jsonl>
 *
 * Models:
 *   broke  -> HTTP 402 insufficient-balance rejection
 *   ok     -> fixed next-prompt suggestion
 *   chat   -> fixed assistant reply for the dummy conversation
 */
import { appendFileSync } from "node:fs"
import { createServer } from "node:http"

const port = Number(process.argv[2] ?? 47811)
const log = process.argv[3]
const SUGGESTION = "run the fixture tests again"
const REPLY = "Fixture reply: done."

const record = (entry) => {
  const line = JSON.stringify({ at: new Date().toISOString(), ...entry })
  if (log) appendFileSync(log, `${line}\n`)
  console.log(line)
}

const kindOf = (messages) => {
  const text = JSON.stringify(messages ?? [])
  if (text.includes("ghost-write the next message")) return "ghost"
  if (/title/i.test(text.slice(0, 600))) return "title"
  return "chat"
}

createServer((req, res) => {
  const chunks = []
  req.on("data", (chunk) => chunks.push(chunk))
  req.on("end", () => {
    const url = req.url ?? ""
    if (req.method === "GET" && url.endsWith("/models")) {
      res.writeHead(200, { "content-type": "application/json" })
      res.end(JSON.stringify({ object: "list", data: ["broke", "ok", "chat"].map((id) => ({ id, object: "model", owned_by: "fixture" })) }))
      return
    }
    let input = {}
    try {
      input = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}")
    } catch {}
    const model = String(input.model ?? "")
    const kind = kindOf(input.messages)
    if (!url.endsWith("/chat/completions")) {
      record({ model, kind, url, outcome: "404" })
      res.writeHead(404).end()
      return
    }
    if (model === "broke") {
      record({ model, kind, stream: !!input.stream, outcome: "402-insufficient-balance" })
      res.writeHead(402, { "content-type": "application/json" })
      res.end(JSON.stringify({ error: { message: "Insufficient balance. Top up the fixture account to continue.", type: "insufficient_quota", code: "insufficient_balance" } }))
      return
    }
    const content = model === "ok" && kind === "ghost" ? SUGGESTION : kind === "title" ? "Fixture session" : REPLY
    record({ model, kind, stream: !!input.stream, outcome: "200" })
    const id = `fx-${Date.now()}`
    const created = Math.floor(Date.now() / 1000)
    const usage = { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 }
    if (input.stream) {
      res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache", connection: "keep-alive" })
      const send = (value) => res.write(`data: ${JSON.stringify(value)}\n\n`)
      send({ id, object: "chat.completion.chunk", created, model, choices: [{ index: 0, delta: { role: "assistant", content }, finish_reason: null }] })
      send({ id, object: "chat.completion.chunk", created, model, choices: [{ index: 0, delta: {}, finish_reason: "stop" }], usage })
      res.end("data: [DONE]\n\n")
      return
    }
    res.writeHead(200, { "content-type": "application/json" })
    res.end(JSON.stringify({ id, object: "chat.completion", created, model, choices: [{ index: 0, message: { role: "assistant", content }, finish_reason: "stop" }], usage }))
  })
}).listen(port, "127.0.0.1", () => record({ event: "listening", port }))
