# Testing Ghost

Ghost has two checks. Neither needs a live OpenCode host, a model or an account.

| Part | Command | What runs |
| --- | --- | --- |
| Terminal part | `npx --yes bun run test` | `bun test` and the changelog tooling (see [CONTRIBUTING.md](../CONTRIBUTING.md)) |
| Desktop 2.6 window | `npm run check:native` | GUI typecheck, `gui/lib/core.js` freshness, `node --check` on both window files, `test/native-gui.test.mjs` |

The legacy Desktop 2.5 bundle, its Vite build and `check:desktop` were removed (2026-12-21, card 12.5).

## Desktop 2.6 window

`gui/` holds the native window: `plugin.toml`, `init.js` and `lib/core.js`. `npm run build:native` builds `lib/core.js`
from `src/native-ghost.ts`, which reuses the 2.5 helpers (options, transcript, model resolution, stateless
generation, cadence). `check:native` fails when `lib/core.js` is out of date.

`test/native-gui.test.mjs` loads `gui/` in the vendored Psychoscript host stub (`test/psychoscript-host.cjs`, ES2019
library). The composer, sessions, server replies and model list are synthetic. It covers:

- the package: `./gui-experimental` exports `gui/plugin.toml`, `files` ships `gui` and keeps `dist`, and the
  `plugin.toml` search entries match the page's entries, none of them repeating a section title;
- the visual standard (veyra-core `docs/memory/plugin-visual-standard-kanban.md`): neutral labelled buttons, no row
  repeating its section or the page title, no placeholder dashes, guidance in every empty or failed state;
- a suggestion after `session.execution.succeeded`, shown with `Composer.SetGhostText` only in an empty composer;
- Tab and Right Arrow accepting only while a suggestion shows in a focused, empty composer, and inserting it without
  sending;
- the retained suggestion: typing hides it, emptying the composer restores it with no new request, and a session
  change, disabling or a model change clears it;
- the Ghost command (2.5 parity): a showing suggestion is inserted when the composer can take it, and otherwise is
  left showing; the command never requests a replacement;
- the model picker: Source, Explicit choice (with variants), In use, a withdrawn model, no chat, loading and a failed
  list with Retry;
- the first failure of each kind toasting once, and Event toasts toasting every outcome.

## Off-screen captures (Windows only)

`test/native-appearance.mjs` draws the window off-screen with a verified Desktop 2.6.6 or 2.6.7 snapshot renderer (pinned
by the executable and DLL hashes) from a private copy of `gui/` with synthetic replies. No window is shown. It is not a
`*.test.mjs` file, so no test runner picks it up.

```text
GHOST_OFFSCREEN_EXE=<opencode-desktop.exe> node test/native-appearance.mjs <out dir> default-dark composer-light@1280x1050
```

States: `default`, `suggested`, `explicit`, `manual`, `off`, `nochat`, `failed`, `loading`, `withdrawn`, `nofree` (no free
model), `menu` and `nofreemenu` (the Source menu open), `picker` and `picked` (the model picker opened and a model
chosen with real clicks), `narrow` (760 wide), `composer` (the chat screen with the suggestion as ghost text) and `slash` (`/ghost` typed, with the slash
menu open). Each is suffixed `-dark` or `-light`, with an optional `@WIDTHxHEIGHT`. The chat states are captured
60 seconds into the renderer's scene, after its reply has finished. Each capture fails unless the drawn tree holds that
state's expected text.

The README images come from these states, scaled with `skills/plugin-readme/scripts/media.mjs fitpng` in veyra-core:

- `hero.png`: `composer-dark@1280x1050`, at 1219 wide;
- `suggestion.png`: a crop of the hero's composer;
- `settings.png`: `suggested-dark@1280x1180`, at 1084 wide so it stays within 1000 high;
- `suggest-command.png`: `slash-dark@1280x1050`, at 1219 wide.

## Not covered here

- The live Desktop window. In particular, the capability prompt Desktop shows and the precedence of Tab against other
  bindings are not verified live.
- The `opencode-ghost.build` contract. The 2.6 window does not provide it, so the updater reports its build as
  unknown.
