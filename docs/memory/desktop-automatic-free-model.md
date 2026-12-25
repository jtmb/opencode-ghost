---
{"version":1,"scope":"repo","owner":"opencode-memory","id":"desktop-automatic-free-model","title":"Ghost's automatic choice on Desktop is a free model; it is greyed out with the reason when there is none","tags":["desktop","model","free","settings"],"kind":"decision","updated":"2026-12-22","verified":"2026-12-22","sources":["src/free-model.ts","src/native-ghost.ts","gui/init.js","test/desktop-ghost-free-model.test.mjs","test/native-gui.test.mjs"],"claims":[{"id":"automatic-is-free","type":"decision","status":"active","evidence":["src/free-model.ts","test/native-gui.test.mjs"]},{"id":"greyed-out-needs-a-menu","type":"tested-lesson","status":"active","evidence":["gui/init.js","test/native-gui.test.mjs"]},{"id":"free-allowance-is-per-provider","type":"tested-lesson","status":"active","evidence":["src/free-model.ts","test/desktop-ghost-free-model.test.mjs"]},{"id":"settings-names-its-server","type":"tested-lesson","status":"active","evidence":["src/native-ghost.ts","test/native-gui.test.mjs"]}]}
---

# Ghost's automatic choice is a free model

Owner, 2026-12-22: "remove automatic small model. Rename it to automatic free model", "it will pick from a free model",
"if not free model available make it grey out and say why. also make sure explicit model selector works".

- **Free means every listed price is zero** (`automatic-is-free`). No price listed (subscriptions such as OpenAI sign-in
  and Claude Agent) is unknown, so not free. The old choice followed the title agent or a small paid model. This replaces
  the "small model only" and "never another provider" rules for Desktop; the terminal part keeps them.
- **Only a menu entry can be greyed out** (`greyed-out-needs-a-menu`). Desktop's `ui.select` options have no disabled
  state; `Menu.OpenAsync` entries do (`enabled: false` with a `detail`). Source is a frame drawn like the dropdowns beside it.
- **A used-up free allowance covers the whole provider** (`free-allowance-is-per-provider`). On 2026-12-22 all nine free
  models of `opencode` answered "Free usage limit reached" while a free one of `opencode-go` worked. A limit refusal sets the
  provider aside for 15 minutes, any other refusal only the model; at most three are asked for one suggestion.
- **Settings hides the chat** (`settings-names-its-server`), so the model list names the chat's server itself. Before, a chat
  on another machine got this computer's models.
