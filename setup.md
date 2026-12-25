# Set up opencode-ghost

This is the executable checklist for an agent. Ghost suggests your next
message after each turn as dimmed inline ghost text in the empty composer,
accepted with Tab or the Right arrow; `/suggest` controls the terminal part.
Upstream is [ozandogrultan/opencode-ghost](https://github.com/ozandogrultan/opencode-ghost)
(MIT, see `LICENSE` beside this guide); this checkout's `package.json` is
version 1.4.0. This guide uses the monorepo route in `SETUP.md`: link the
package in `plugins/opencode-ghost`, never copy it.

## What this changes

| Change | Where |
| --- | --- |
| Installs dependencies | `plugins/opencode-ghost/node_modules`, the lockfile unchanged |
| Links (never copies) the package | `~/.config/opencode/local-plugins/opencode-ghost` -> `<checkout>/plugins/opencode-ghost` |
| Adds one package-root entry | `~/.config/opencode/opencode.json(c)` (Desktop) |
| Adds one package-root entry, only if the terminal palette check shows it is needed | `~/.config/opencode/cli.json` (terminal) |
| Reloads the running OpenCode install | the running OpenCode install |

There is no build step in this guide. The terminal part ships TSX source
that OpenCode's runtime transpiles. On Desktop 2.6 the Desktop part is the
native window in `gui/` (exported as `./gui-experimental`, with its
prebuilt `gui/lib/core.js`). The legacy Desktop 2.5 bundle was removed
(2026-12-21, card 12.5).

## Prerequisites

| Requirement | Check | Expected |
| --- | --- | --- |
| OpenCode V2, at least 2.2.3 (`engines` in `package.json`) | `opencode --version` | a 2.x version, 2.2.3 or newer |
| Node 24 LTS or newer (suite prerequisite in `SETUP.md`) | `node --version` | a version prints |
| npm (provides `npx`) | `npm --version` | a version prints |
| Git | `git --version` | a version prints |
| Bun, fetched by npx, version 1.4.2 (the packageManager field in package.json) | `npx --yes bun --version` | a version prints |

`npx --yes bun` fetches Bun when it is not installed; no global Bun is
required. Ghost also needs a provider and model that support OpenCode's
stateless `generate.text` endpoint, with an explicit `model` option if no
default small model is available (see `README.md`, Requirements). That
sign-in and model choice are the owner's in OpenCode's own settings; the
agent never handles a credential.

## 1. Inspect (read-only)

```sh
git -C plugins/opencode-ghost status --porcelain
```

Expected: clean, or only changes the owner intends to ship. Read the
`plugins` arrays of the global `opencode.json(c)` and `cli.json` for an
existing Ghost entry, and check for **Prompt suggestions** in the terminal
command palette before adding a terminal registration. If an entry or the
link below already exists, stop and resolve it first; do not register the
same plugin twice.

**Upgrading an older checkout.** Before 2026-12-15 Ghost lived in
`vendor/opencode-ghost`. If an existing entry or link still names that path,
repoint it from the monorepo root instead of adding a second one:

```sh
node scripts/migrate-ghost-path.mjs            # dry run: lists what would change
node scripts/migrate-ghost-path.mjs --apply    # repoints opencode.json(c), cli.json and the local-plugins link
node scripts/migrate-ghost-path.mjs --rollback # restores the backed-up originals
```

It changes only the Ghost path, keeps a `<file>.ghost-move-backup` of each file
it changes, and refuses when both folders exist with different contents or when
a config would end up with two Ghost entries. Ghost's Desktop settings are
stored by plugin ID (`opencode-ghost`), not by path, so they carry over.

## 2. Dry run (no writes)

1. Show the owner the entries to be added, one package-root entry per file:

   Desktop, in `opencode.json(c)`:

   ```jsonc
   { "package": "./local-plugins/opencode-ghost" }
   ```

   Terminal, in `cli.json`, only if the palette check in step 1 shows it is
   needed: the same entry. For a fresh install without automatic requests,
   add `"options": { "enabled": false, "automatic": false }` to each entry;
   on an existing installation the owner's saved choices still win
   (`SETUP.md`, Ghost notes).

2. Back up each config file that exists before editing it, for example
   `cp ~/.config/opencode/opencode.jsonc ~/.config/opencode/opencode.jsonc.bak`
   (Windows: `Copy-Item`).

3. Install dependencies and type-check without loading the plugin:

   ```sh
   cd plugins/opencode-ghost
   npx --yes bun install --frozen-lockfile
   npx --yes bun run typecheck
   ```

   Expected: the lockfile is unchanged and the type check exits 0. This
   installs the package's production dependencies, including
   `@opentui/core`, before any registration loads the terminal part.

4. Check the Desktop 2.6 window without loading it:

   ```sh
   npm run check:native
   ```

   Expected: exit 0, with "gui/lib/core.js is current" and every
   `test/native-gui.test.mjs` test passing (see `docs/TESTING.md`).

## 3. Apply

Link the package into the config directory; never copy it:

```sh
mkdir -p ~/.config/opencode/local-plugins
ln -s "$(git rev-parse --show-toplevel)/plugins/opencode-ghost" ~/.config/opencode/local-plugins/opencode-ghost
```

On Windows, create a junction instead: `New-Item -ItemType Junction -Path
"$HOME\.config\opencode\local-plugins\opencode-ghost" -Target
"$(git rev-parse --show-toplevel)/plugins/opencode-ghost"`.

Merge the entry or entries shown in step 2 into the existing `plugins`
array of each file, preserving every other key. Register the package root,
as above: one entry per file, not a second path to `src`.

Warn anyone using the same service before reloading: a reload rebuilds
every loaded location and can cancel pending permission prompts or forms
in other chats. Then reload and check the registry:

```sh
opencode api post /api/location/reload
opencode plugin list
```

Expected: HTTP 204 on reload and one `opencode-ghost` entry in the list.
If the reload reports an error, check the list before doing anything more.
Announce a service restart first if one becomes necessary, because it
interrupts every chat on the service, then check the list again.

## 4. Verify

```sh
npx --yes bun run typecheck
opencode plugin list
```

Expected: the type check exits 0 and the list shows `opencode-ghost`.

In the running app:

- **Settings -> Extensions -> Plugins** lists `opencode-ghost` as active.
- **Settings -> Ghost** opens with the Composer, Model and Diagnostics
  sections (`README.md`, Ghost settings). Its **Last result** row records
  the next suggestion attempt.
- In the terminal part, `/suggest log` opens a dialog with the live state
  and the last generation outcomes (`README.md`, Debugging).

A Desktop plugin-list result does not prove terminal loading or suggestion
behaviour (`SETUP.md`, Ghost notes). Whether a suggestion is generated
depends on the provider and model supporting the stateless generation
endpoint; use the last result in **Settings -> Ghost** or `/suggest log`
to see the recorded outcome instead of treating a missing suggestion as a
load failure.

## 5. Roll back

1. Remove only the entries added in step 3 from `opencode.json(c)` and
   from `cli.json` if one was added there (and the `plugins` key only if
   you created it and it is now empty), or restore the config from the
   backup in step 2 if that will not erase later edits.
2. Remove only the link
   `~/.config/opencode/local-plugins/opencode-ghost` (the junction on
   Windows). The source stays in this checkout.
3. Warn other users of the service, reload as in step 3, and confirm
   `opencode plugin list` no longer lists `opencode-ghost`.
4. Optionally delete the `node_modules` the install created under
   `plugins/opencode-ghost`.

## What this does not do

- It does not replace the OpenCode application; Ghost is a third-party
  plugin package, not a replacement app (`SETUP.md`).
- It does not copy plugin sources into the config directory. After a
  `git pull` in this checkout the link already points at the new source;
  reload OpenCode to load it.
- It does not register a second path to `src`. Each file gets at most one
  package-root entry.
- It does not sign the owner in to a provider, choose a model for them, or
  handle any credential.
