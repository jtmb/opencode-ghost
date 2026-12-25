---
{"version":1,"owner":"opencode-memory","scope":"repo","id":"repository-guide","title":"Repository guide","tags":["project","entrypoints","commands"],"kind":"guide","updated":"2026-12-15","verified":"2026-12-15","sources":["README.md","AGENTS.md"]}
---

# Repository guide

## Purpose

Ghost is an OpenCode V2 plugin that offers next-prompt suggestions in the empty composer: a TUI part with `/suggest` controls, and a desktop part (`./gui-experimental`) configured from **Settings → Ghost**.

## Start points

- `src/tui.tsx` is the TUI plugin entrypoint; helper modules under `src/` handle options, text, transcript construction, composer state, lifecycle, keymaps, and diagnostics.
- `src/gui.tsx` is the desktop entrypoint, built to `dist/gui-experimental.cjs`; `src/desktop-*.ts` hold its settings, cadence, composer and generate helpers.
- Read `README.md` for installation, desktop settings and user commands. `install.sh` and `scripts/install.mjs` implement the documented TUI installer.

## Documented checks

TUI: `bun install`, `bun run test`, `bun run typecheck`, `bun run lint:sh`, and `bash scripts/changelog.sh check`.
Desktop: `npm run check:desktop` (GUI-only typecheck, Vite GUI build, bundle check, `test/desktop-ghost*.test.mjs`); live acceptance on Windows with `scripts/desktop-acceptance-run.ps1`.

## Authority

This guide is an orientation aid. Current project instructions, README files, and canonical documentation take precedence when details change.

Re-verified 2026-12-15 after the move to `plugins/opencode-ghost`: the entrypoints, the README sections, `install.sh`, `scripts/install.mjs`, the documented checks and `scripts/desktop-acceptance-run.ps1` are all still present.
