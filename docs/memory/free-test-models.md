---
{"version":1,"owner":"opencode-memory","scope":"repo","id":"free-test-models","title":"Live Ghost tests and the owner's instance use only OpenCode Go free models","tags":["testing","models","desktop","ghost"],"kind":"decision","updated":"2026-12-17","verified":"2026-12-21","sources":["README.md","scripts/desktop-fixture-provider.mjs"],"origin":"user-instruction","claims":[{"id":"opencode-go-free-only","type":"decision","status":"active","evidence":["README.md"]}]}
---

# Live Ghost tests use only OpenCode Go free models

Owner decision, 2026-11-25 (Ghost chat `ses_<redacted>`): "please only use free models from opencode go for your tests and for my instance."

- Any Ghost test or check that reaches a real model, and any Ghost or throwaway-chat model chosen in the owner's own OpenCode Desktop instance, uses only an OpenCode Go free model (`opencode-go/*-free`).
- Free models from other providers (for example `opencode/*-free`, including the server's default) are not used for these tests, and neither are paid models.

Implementation note, not an owner statement: the deterministic acceptance run uses the local loopback fixture (`scripts/desktop-fixture-provider.mjs`), which answers on `127.0.0.1` and reaches no model service.

Evidence: README.md; scripts/desktop-fixture-provider.mjs.
