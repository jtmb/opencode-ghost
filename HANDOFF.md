# HANDOFF — opencode-ghost

What this is: OpenCode Ghost, an OpenCode V2 plugin that suggests the next prompt in an empty composer. It has a terminal part (`src/tui.tsx`) and a Desktop 2.6 window (`gui/plugin.toml`, `gui/init.js`, `gui/lib/core.js` built from `src/native-ghost.ts`; the `./gui-experimental` export). The legacy 2.5 Desktop bundle, Vite/Solid build, its sources and checks were removed (2026-12-21, card 12.5).

Desktop 2.6 native window (2026-12-21, veyra-core card 12.5, subtask
`mxx6umjj-a-9s94mh`). The `./gui-experimental` export is now `gui/plugin.toml`:
`gui/init.js` plus `gui/lib/core.js`, built by `npm run build:native` from
`src/native-ghost.ts`, which reuses the 2.5 helpers. The Settings page follows the
Kanban visual standard in three sections:
- **Composer**: Show suggestions, After each reply, Minimum interval, Wait after a reply, Maximum length.
- **Model**: Source, Explicit choice, In use.
- **Diagnostics**: Event toasts, Last result.

The ghost uses `Composer.SetGhostText`. Tab and Right Arrow are hidden commands,
enabled only while a suggestion shows. The check is `npm run check:native`
(`test/native-gui.test.mjs`, 16 tests); `docs/TESTING.md` describes it and the
off-screen captures. Evidence: `docs/planning/evidence/vf-12-5-remaining-2-6-20261218/visual-standard/ghost/`
at the monorepo root. The legacy 2.5 bundle, Vite/Solid build and `check:desktop` were
removed (2026-12-21, card 12.5). Stated limits:
- the 2.6 window provides no `opencode-ghost.build` contract (the updater shows the build as unknown);
- the capability prompt and Tab precedence are not yet verified in a live Desktop window.

The historical 2.5 notes below described the removed rollback bundle.

Moved to `plugins/opencode-ghost` (2026-12-15, Veyra next card 02). The whole
package moved from `vendor/opencode-ghost` with its history (141 tracked files,
all pure renames). The plugin IDs `opencode-ghost` (Desktop) and `ghost`
(terminal) are unchanged. Desktop settings are kept by plugin ID, so they carry
over. Checked live in an isolated packaged Desktop by
`scripts/acceptance/ghost-move-pass.mjs` (monorepo root): settings changed with
Ghost loaded from a `vendor/` copy, then the same profile restarted from
`plugins/`. The settings were kept: 120 seconds, events on, automatic off. With
the opt-in `automatic: false`, a turn that finished while the chat was on
screen made only its own request, with no automatic suggestion. Ctrl+Shift+G
made exactly one suggestion request. As a control, switching automatic on made
the next visible turn cause exactly one automatic suggestion request. (The
capture at that moment shows the default placeholder, so only the request is
claimed, not that the suggestion was displayed.) Evidence:
`docs/planning/evidence/ghost-move-20261215/` at the monorepo root. Older
installs repoint with `node scripts/migrate-ghost-path.mjs --apply` (see
`setup.md`). The 14 `install.sh` tests that need Git Bash run and pass on Windows
with the normalized sandbox `PATH`.

Searchable Desktop model picker (2026-12-07): **Settings → Ghost → Model**
uses the chat's model list and saves a choice immediately. Automatic and
configured-default modes retain the explicit choice for reuse. Only the
Desktop part changed. See [picker verification](docs/planning/evidence/searchable-model-picker/g3.md)
for the local check; it does not substitute for the packaged Desktop check.

The former 2.5 Desktop bundle and its Vite build were replaced by the Desktop 2.6 native window above; `npm run check:native` and the helper/test suites are the local checks. The historical bundle hashes and live-acceptance notes below are superseded.

How to verify

- `npm run check:native`
- `npx --yes bun run test && npx --yes bun run typecheck`
- `bash scripts/changelog.sh check` (use Git Bash on Windows)
- Optional, takes keyboard focus for about five minutes and uses only a loopback fixture: `powershell -NoProfile -ExecutionPolicy Bypass -File scripts/desktop-acceptance-run.ps1 -Scratch <dir>`
- Native proof already captured on 2026-11-28: `docs/planning/desktop-native-proof.md` (the isolated run's install used `plugins/gmail/scripts/desktop-fixture.mjs`, not the repo-local provider).

Decisions and memory

- Durable decisions live in `docs/memory/`, written only through `plugins/project-memory/scripts/repo_memory.py` in the enclosing config checkout (`check`, `save`, `propose` then `apply --reviewed`). Never hand-edit `MEMORY.md` or the notes.

Known limits

- The Bun/TUI suite ran locally with Bun 1.4.2 (210 pass, 1 skip across 19 files); the terminal part is unchanged.
- Windows `lint:sh` needs Git Bash's `bash` ahead of `%WINDIR%\system32` on `PATH`, because the inline single-quoted command breaks under Bun's shell.
- The packaged Desktop app loads its own GUI bundle: after a rebuild, reload it in Settings → Extensions → Plugins (no app restart needed).
- Documentation writes were refused for the docs and integrator lanes in this session; if a later change cannot be written, the owner must allow it.
