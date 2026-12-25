<!-- plugin-readme: v1 ui -->
<p align="center"><img src="assets/splice.png" width="224" height="224" alt="Ghost logo"></p>
<h1 align="center">Ghost</h1>
<p align="center">Next-prompt suggestions for OpenCode: the message you would send next, ghosted dimmed in the empty composer.</p>
<p align="center"><a href="#installation">Installation</a> · <a href="setup.md">Setup guide</a> · <a href="#features">Features</a> · <a href="#documentation">Documentation</a></p>
<p align="center"><img src="assets/readme/hero.png" width="800" alt="OpenCode Desktop chat Fix flaky reconnect in the event stream after a finished reply, with the dimmed suggestion also update the changelog waiting in the empty composer"></p>

---

An OpenCode plugin that suggests your next message, in the style of Claude Code: after each turn a model of your choice, or a free or small one it picks itself, reads the recent conversation and writes the message you would most likely send next, shown as a dimmed inline placeholder in the empty composer with Tab or the Right arrow to accept it. Why "ghost": it writes the line you were about to type, then waits for you to take it.

Ghost has two parts that share option names but are registered separately. The **terminal part** is an OpenCode V2 TUI plugin controlled by `/suggest`. The **Desktop part** shows the same suggestion as the Desktop composer's ghost text, adds the **Ghost: suggest next prompt** command (`mod+shift+g`, `/ghost`) and a **Settings → Ghost** page, and stores its choices in the Desktop app's own plugin settings rather than in configuration files. On Desktop 2.6 it is the native window in `gui/` (the package's `./gui-experimental` export), with no build step. This vendored copy is based on [ozandogrultan/opencode-ghost](https://github.com/ozandogrultan/opencode-ghost) by Ozan Dogrultan (MIT; see [Credits and licence](#credits-and-licence)).

Ghost suggests your whole next prompt, after a turn, with a model reading the recent conversation (one model call per turn; on Desktop up to three when a free model refuses). Its sibling [quill](https://github.com/ozandogrultan/opencode-quill) instead completes the rest of the current word while you type, locally and with no model calls; the two activate only in their own domains, so both can be installed at once with no key conflicts.

Every screenshot below was drawn off-screen by the Desktop 2.6.6 snapshot renderer from a private copy of `gui/` (`test/native-appearance.mjs`), with made-up data only: the renderer's sample chat, a made-up conversation and model list, and a synthetic server reply standing in for the suggestion model. The suggestion "also update the changelog" is that synthetic reply, not a model's output; the settings page's Last result reads "Suggested 25 characters" for it.

## Features

### Ghost settings

Open **Settings → Ghost** (or run **Ghost settings**) to configure the Desktop part without editing configuration. The page uses OpenCode's native settings rows and stores its values in the Desktop app's own plugin settings, not in `opencode.json(c)` and not in `cli.json`. It has three sections:

- **Composer**: **Show suggestions** turns Ghost on or off. **After each reply** suggests automatically when a reply finishes, at most once per **Minimum interval**, after the **Wait after a reply** pause. **Maximum length** shortens longer suggestions to fit, ending in an ellipsis. The timing rows say when they do not apply (for example "Applies when After each reply is on.").
- **Model**: **Source** picks which model writes suggestions: the plugin's `model` setting else a free model, the **Automatic free model**, or an **Explicit model**. See [The automatic free model](#the-automatic-free-model). **Explicit choice** opens a searchable model picker, with a variant choice when the model has variants. **In use** names the model Ghost will actually call and says what happens when it refuses. A withdrawn model is named there in red, with what to do.
- **Diagnostics**: **Event toasts** (off by default) toasts every suggestion outcome, not only the first failure of each kind. **Last result** is the most recent attempt in this window, or how to get the first one.

Choosing **Explicit model** before saving a model opens the picker when the list is available. Picking a model saves it and switches to **Explicit model** at once. Changing the active model drops any held suggestion. Turning **After each reply** off keeps **Ghost: suggest next prompt** and `/ghost` available. Without an open chat, or when the list fails, the picker is disabled and says why. A failed list also offers **Retry**.

<p align="center"><img src="assets/readme/settings.png" width="800" alt="Settings page for Ghost: Composer with Show suggestions and After each reply on, Minimum interval 1 minute, Wait after a reply No wait, Maximum length 120 characters; Model with Source Plugin setting else automatic, Explicit choice Choose a model, In use Acme Mini, low, a free model; Diagnostics with Event toasts off and Last result Suggested 25 characters"></p>

### Next-prompt suggestion

After a turn finishes, Ghost debounces, builds a short transcript of the recent turns, and asks a model for one line that sounds like you. The suggestion renders as the composer's dimmed ghost text while the composer is empty in an idle session, including when unfocused. With the composer focused, `Tab` or `→` inserts it as editable text; Enter does not accept or submit the ghost. Acceptance never replaces a draft or touches the clipboard.

Typing and pasting abort pending generation and hide the preview. Emptying the composer restores the same suggestion without another API call, and focus changes reuse it. Navigation keys leave it intact. Acceptance, a new turn, a session change, disabling suggestions, a model change and unloading all discard the retained suggestion.

The screenshot is a crop of the hero's empty composer: the dimmed ghost text waiting after the finished reply. It reads "also update the changelog" because the capture's synthetic server reply says so; with a real suggestion model the ghost is a line in your own voice.

<p align="center"><img src="assets/readme/suggestion.png" width="800" alt="Crop of the empty OpenCode Desktop composer: the dimmed ghost text also update the changelog, with the Build agent and model pickers below"></p>

### Suggest on demand

You do not have to wait for the automatic suggestion. **Ghost: suggest next prompt** (`mod+shift+g`, `/ghost`) inserts the suggestion already showing, or, when none is showing, asks for one now; it appears as ghost text, and Tab, Right Arrow or the command again inserts it. It skips the automatic interval. With **Show suggestions** off the command is disabled. The sibling command **Ghost settings** (`/ghost-settings`) opens the settings page above.

The screenshot shows `/ghost` typed in the composer with the slash menu open: **/ghost** ("Insert the suggestion, or ask for one now", bound to Ctrl+Shift+G) and **/ghost-settings** ("Configure next-prompt suggestions").

The terminal part is controlled the same way by `/suggest`: `/suggest` toggles suggestions on/off (persisted), `/suggest model provider/model` sets a persisted runtime model override, `/suggest model clear` clears it, `/suggest debug` toggles outcome toasts, and `/suggest log` shows the live state with the last generation attempts and display changes in a dialog. Re-enabling with `/suggest` starts generation for the current idle session without the debounce when it has conversation text.

<p align="center"><img src="assets/readme/suggest-command.png" width="800" alt="OpenCode Desktop chat with /ghost typed in the composer and the slash menu open: /ghost Insert the suggestion, or ask for one now with the Ctrl+Shift+G hint, and /ghost-settings Configure next-prompt suggestions"></p>

## See it in action

<p align="center"><img src="assets/demo.gif" width="800" alt="Animation: a next-prompt suggestion appears dimmed in the empty composer and Tab accepts it into the draft"></p>

The kept upstream demonstration: a suggestion appears in the empty composer as dimmed ghost text, and Tab accepts it as editable text without submitting. This animation is the upstream GIF, kept as recorded upstream rather than re-captured; the stills above are the captured evidence for this vendored copy.

## Installation

Paste this into an OpenCode chat and the agent installs it for you:

```text
Install the Ghost plugin by following plugins/opencode-ghost/setup.md step by step.
Dry-run first, show me what will change, then apply it and run the verification step.
```

**Prefer the terminal?** From the monorepo root, link the package (never copy it) and register its package root once per config file:

```bash
cd plugins/opencode-ghost
npx --yes bun install --frozen-lockfile
npx --yes bun run typecheck
```

```sh
mkdir -p ~/.config/opencode/local-plugins
ln -s "$(git rev-parse --show-toplevel)/plugins/opencode-ghost" ~/.config/opencode/local-plugins/opencode-ghost
```

On Windows, create a junction instead: `New-Item -ItemType Junction -Path "$HOME\.config\opencode\local-plugins\opencode-ghost" -Target "$(git rev-parse --show-toplevel)/plugins/opencode-ghost"`. Then add `{ "package": "./local-plugins/opencode-ghost" }` to `plugins` in `~/.config/opencode/opencode.json(c)` for Desktop, and the same entry to `~/.config/opencode/cli.json` only if the terminal command palette does not already show **Prompt suggestions**. Reload OpenCode and confirm one `opencode-ghost` entry in `opencode plugin list`. There is no build step in this route: the terminal part ships TSX source that OpenCode's runtime transpiles, and on Desktop 2.6 the Desktop part is the native window in `gui/` (with its prebuilt `gui/lib/core.js`). The full dry-run, apply, verify and rollback sequence is in [setup.md](setup.md).

## Usage

| Surface | Works in | How to open | What it does |
| --- | --- | --- | --- |
| Ghost ghost text | Desktop and terminal | Empty composer in an idle chat, after a finished reply | Shows the suggested next message dimmed in the placeholder |
| Accept suggestion | Desktop and terminal | Focused empty composer, `Tab` or `→` (the terminal can change these with `acceptKeys`) | Inserts the ghost as editable text; never submits, never uses the clipboard |
| **Ghost: suggest next prompt** | Desktop only | `mod+shift+g`, or `/ghost` in the composer | Generates a suggestion on demand, or inserts the one already showing |
| **Ghost settings** page | Desktop only | Settings → Ghost, the **Ghost settings** command, or `/ghost-settings` | Show suggestions, After each reply, interval, wait, maximum length, the suggestion model (Source, Explicit choice, In use), Event toasts and Last result |
| `/suggest` | Terminal only | Composer | Toggles suggestions, sets or clears the model override, toggles debug toasts, or shows `/suggest log` |

## Configuration

Both parts can use the same package and options. Register the package root in `opencode.json(c)` for Desktop and in `cli.json` for the terminal; a Desktop registration alone does not put **Prompt suggestions** in the terminal command palette. Pass options with the object form, for example `{ "package": "./local-plugins/opencode-ghost", "options": { "model": "provider/small-model" } }`.

| Option | Type | Default | Notes |
| --- | --- | --- | --- |
| `enabled` | boolean | `true` | Initial state; `/suggest` toggles it at runtime (persisted). On Desktop, **Settings → Ghost** owns this. |
| `automatic` | boolean | `true` | Desktop only: initial **After each reply** state on first launch. `false` keeps the command and `/ghost` available. Later choices in Settings win. |
| `model` | string | A free model on Desktop, OpenCode's small model in the terminal | Explicit `provider/model` override. On Desktop this is the plugin setting that the **Source** "Plugin setting, else automatic" uses, that "Automatic free model" bypasses, and that an **Explicit model** replaces. |
| `acceptKeys` | string list | `["tab", "right"]` | Terminal accept keys by the names the terminal reports; modifier aliases are normalised and keys with unknown modifiers are ignored. |
| `maxChars` | number | `120` | Requested character budget in every generation prompt and the maximum displayed length; Ghost enforces it when normalising the suggestion. |
| `idleDelayMs` | number | `500` | Debounce after a turn finishes before generating (terminal part). |
| `recentMessages` | number | `10` | How many recent messages feed the suggestion prompt. |
| `system` | string | built-in | Override the system prompt sent to the suggestion model. |

### The automatic free model

On Desktop, **Automatic free model** uses a model of the chat's server whose listed prices are all zero, cached tokens included. It never uses a paid one, nor one that lists no price, such as a model that comes with a subscription. It prefers the chat's own provider, then stable and small models, and asks for the least thinking. When a free model refuses, for example because the day's free allowance is used up, Ghost asks the next free one, three at most, and leaves the one that refused alone for 15 minutes. **Last result** says why when all of them refuse.

When the server lists no free model, the choice is greyed out and the page says why: choose an **Explicit model**, or connect a provider that has a free one.

The end of your conversation goes to the provider of the model that writes the suggestion. The automatic choice can be another provider than the chat's, and providers of free models may keep what they are sent. Choose an **Explicit model** to decide that yourself.

For a fresh install without automatic requests, use `{ "enabled": false, "automatic": false }` on each entry: the terminal part starts with suggestions off (`/suggest` re-enables them) while the Desktop part keeps manual suggestion available. On an existing installation the owner's saved choices still win.

In the terminal, model precedence is the persisted `/suggest model` override, then the `model` option, then OpenCode's effective title-agent model (including a migrated legacy small model), then the host's same-provider small-model policy. Ghost never uses the main model as a generation fallback and never retries with another provider. Without a matching small model it warns and shows no suggestion; set `model` explicitly if no default small model is available.

## Requirements

- OpenCode v2, at least 2.2.3 (the `engines` field in `package.json`), for the terminal part; OpenCode Desktop for the Desktop part, which loads GUI parts from the global `opencode.json(c)`, not `cli.json`.
- A provider, model and authentication method that support OpenCode's stateless `generate.text` endpoint. Normal session generation support does not guarantee compatibility; use `/suggest log` or the settings page's Last result to inspect failures.
- Node 24 LTS or newer and npm (`node --version`, `npm --version`), Git, and Bun fetched by npx (`npx --yes bun --version`); no global Bun is required. See [setup.md](setup.md) for the full prerequisite table.
- A local checkout needs its production dependencies installed, including `@opentui/core`, before the terminal part loads.

## Documentation

- [Setup guide](setup.md) - prerequisites, the dry run, what changes and where, rollback and verification.
- [Testing](docs/TESTING.md) - the terminal, Desktop 2.6 window checks, and the off-screen captures.
- [Contributing](CONTRIBUTING.md) - the check suite and commit conventions.
- [Changelog](CHANGELOG.md) - what changed in each release.
- [Agent instructions](AGENTS.md) - the design rules for this plugin's source.
- [Releasing](RELEASING.md) - how releases are cut.
- [License](LICENSE) - the MIT licence text.

### Development

```bash
cd plugins/opencode-ghost
npx --yes bun install
npx --yes bun run test
npx --yes bun run typecheck
npx --yes bun run lint:sh
bash scripts/changelog.sh check
```

On Windows as observed upstream, `lint:sh` needs Git Bash on `PATH`: the inline single-quoted command breaks under Bun's shell, and the default `bash` is WSL's. Put Git for Windows' `bin` directory ahead of it on `PATH`.

No build step for the terminal part: like other OpenCode TUI plugins, the package ships TSX source and OpenCode's runtime transpiles it. The Desktop 2.6 window is `gui/init.js` plus `gui/lib/core.js`, which `npm run build:native` builds from `src/native-ghost.ts` (it reuses the tested 2.5 helpers). Its Node-only check does not run the terminal suite:

```bash
npm run check:native
```

It runs the GUI typecheck, fails if `gui/lib/core.js` is out of date, checks the syntax of both window files, and runs `test/native-gui.test.mjs`. That test loads the window in a vendored host stub with a synthetic composer, server and model list, and covers the visual standard, acceptance, the model picker and failure states. [docs/TESTING.md](docs/TESTING.md) describes it and the off-screen captures (`test/native-appearance.mjs`, Windows, Desktop 2.6.6 snapshot renderer).

The legacy Desktop 2.5 bundle and its Vite/Solid build were removed (2026-12-21, card 12.5); Desktop 2.6 is the
only Desktop window. Live Desktop acceptance still needs the app; the unit checks do not replace it. On Windows,
`scripts/desktop-acceptance-run.ps1 -Scratch <dir>` runs acceptance against the installed app in an isolated testing
instance with a loopback provider; visibility is checked by screenshot plus the renderer log line, and accepting a
suggestion there needs a real `Tab` or `Right` keydown delivered to the window.

## Limits

- **No inline typing completions.** This ghost is a next-prompt placeholder for an empty composer, not a completion after typed text; slash-argument and history ghosts are not supported.
- **Provider compatibility.** Stateless generation depends on the provider, model and authentication method. Generation errors show a warning toast with the model override command, once per plugin load or since the last `/suggest model` change; invalid overrides and provider failures warn without retrying through another provider or a session. Provider rejections such as an insufficient-balance error are never retried and never fall back. The Desktop part does retry the host's cold-start "Model not found" answer twice (after 1 s and 2 s), because the server loads its default location lazily right after startup.
- **Cost.** One generation call per debounced completion in the visible, idle session, plus one when re-enabling with `/suggest`. Desktop's automatic free model can make up to three, all to free models, when one refuses. Point `model` at a cheap or free model when you can.
- **Focus and mode safety.** Modal and form editors are never acceptance targets. Non-base keymap modes, autocomplete capture, selections and composer extmarks suppress the ghost, and without an eligible ghost `Tab`/`Right` fall through to the host (OpenCode V2's default agent-cycle shortcut is Shift+Tab, which the accept command only claims while a ghost is visible in an empty, idle, focused composer).
- **Attachment visibility.** V2 does not expose draft attachments to plugins, so a ghost may appear in drafts that only carry attachment previews without extmarks. Disable suggestions with `/suggest` when using such attachments.
- **Renderer integration.** In the terminal, composer discovery depends on the host renderer hierarchy and its composer identity guard, so a host composer change needs re-verification. On Desktop 2.6 the window uses the host's own ghost-text API (`Composer.SetGhostText`, cleared by the host on any edit), and Tab and Right Arrow are commands that are enabled only while a suggestion shows in a focused, empty composer.
- **Desktop 2.6 build report.** The 2.6 window does not provide the optional `opencode-ghost.build` contract, so the updater shows its Desktop window build as unknown. Which capability Desktop asks for, and the key precedence against other Tab bindings, are covered by the host-stub tests but not yet verified in a live Desktop window.
- **Desktop differences.** A Desktop suggestion is generated only after a successful execution, never on load, session switch, or elapsed time; a failed request still consumes the automatic interval; and the Desktop part never falls back to the composer's main model or another provider. A failed suggestion is shown once in an error toast ("Ghost cannot suggest", with the reason) even with **Event toasts** off; the same failure is not repeated in that window until a suggestion succeeds. A chosen model that the server no longer lists for its provider (for example a free model the provider has withdrawn) is caught before any request: the toast names the model and says to choose another, and after that attempt the **In use** row on the settings page names it in red too, rather than Ghost silently suggesting nothing. A provider that is missing from the list is not judged; the request is sent and its error shown. Its logs are redacted lines without prompts or suggestion text, and opening Settings keeps the held suggestion and last result while only switching to a different session clears them.

## Credits and licence

Based on [ozandogrultan/opencode-ghost](https://github.com/ozandogrultan/opencode-ghost) by Ozan Dogrultan. MIT License — Copyright (c) 2026 Ozan Dogrultan (see [LICENSE](LICENSE)).
