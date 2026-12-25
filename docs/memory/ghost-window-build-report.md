---
{"version":1,"owner":"opencode-memory","scope":"repo","id":"ghost-window-build-report","title":"Ghost's Desktop window has no stamped build report on 2.6; the updater shows the build as unknown","tags":["desktop","gui","build","updater"],"kind":"tested-lesson","updated":"2026-12-21","verified":"2026-12-21","sources":["gui/init.js","gui/plugin.toml","docs/TESTING.md"],"claims":[{"id":"no-build-contract-on-2-6","type":"observation","status":"active","evidence":["gui/init.js","gui/plugin.toml","docs/TESTING.md"]}],"origin":"tested-lesson"}
---

# Ghost's Desktop window has no stamped build report on 2.6; the updater shows the build as unknown

The Desktop 2.6 window (`gui/init.js`, manifest `gui/plugin.toml`) provides no `opencode-ghost.build` contract, so the Veyra updater shows Ghost's Desktop window build as unknown.

The 2.5 window reported `{ build }` from a slot stamped by the `stamp.mjs` Vite plugin, and `test/check-gui-bundle.mjs` re-derived the fingerprint from the shipped bundle. That bundle, its stamp and those tests were removed with the legacy Desktop 2.5 build on 2026-12-21 (card 12.5), and no 2.5 rollback copy remains.

If a build report is added again, keep the provider optional: a host without cross-plugin contracts (or one that refuses the token) must not stop Ghost loading.

Evidence: `gui/init.js`; `gui/plugin.toml`; `docs/TESTING.md` ("The `opencode-ghost.build` contract. The 2.6 window does not provide it...").
