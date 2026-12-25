---
{"version":1,"owner":"opencode-memory","scope":"repo","id":"ghost-withdrawn-model-is-reported","title":"A withdrawn explicit suggestion model is reported, not silently retried; Desktop failures always toast once","tags":["ghost","desktop","models","diagnostics","card-40"],"kind":"tested-lesson","updated":"2026-12-21","verified":"2026-12-21","origin":"tested-lesson","sources":["src/text.ts","gui/init.js","src/desktop-generate.ts","test/model.test.ts","test/desktop-ghost-generate.test.mjs","README.md"]}
---

# A withdrawn explicit suggestion model is reported, not silently retried; Desktop failures always toast once

- **Defect (owner report 2026-12-17, "ghost is not working"):** the Desktop settings named the explicit model `opencode-go/beam-free`, which OpenCode Go had withdrawn (its successor is `beam-contributor`; free models churn, and the owner's instance uses only free models per `free-test-models`). Settings showed an empty **Effective model** (the **In use** row on 2.6) and **Last result** "No suggestion yet", and nothing was shown to the user.
- **Cause:** `resolveExplicitModel` (`src/text.ts`) passed an explicit model through unchanged when the catalog did not list it, so generation failed after its retries; and the Desktop part (`noteStatus`) showed failures only when **Show suggestion events** was on (the **Event toasts** row on 2.6; default off).
- **Fix:** a catalog that lists the chosen model's provider but not the model throws `ModelNotListedError` (a cached list is refreshed once first; an empty or failed list cannot judge, so the model is passed on). `desktopErrorMessage` words it as "<model> is no longer available, so Ghost cannot suggest. Choose another model in Settings → Ghost." Desktop toasts the first failure of each kind per window even with diagnostics off (at most 20 remembered), and the settings page names the model only after an attempt. The terminal toast names the model too.
- **Why the tests missed it:** `test/model.test.ts` asserted the pass-through as intended, and nothing drove a generation through the Desktop window with an unlisted model or checked what the user sees with diagnostics off.
- **Lesson:** a "pass it through and let the provider decide" step needs a test of what the user sees when the provider says no.

Evidence: test/model.test.ts; test/desktop-ghost-generate.test.mjs; a byte-identical pre-fix copy failed the new Desktop tests and passed with the fix (log in the veyra-core checkout's docs/planning/evidence/veyra-next-40-ghost-model-withdrawn-20261217).
