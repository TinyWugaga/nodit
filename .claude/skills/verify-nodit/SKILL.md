---
name: verify-nodit
description: Launch an isolated, built Nodit instance (local CLI server + React web UI on a copied fixture project) and drive it like a user — through the browser UI and the `nodit` CLI — to prove a change works, capturing screenshots, CLI transcripts and the markdown files it writes. Use when asked to verify, smoke-test, demo or screenshot a Nodit feature in the real app rather than with vitest.
---

# verify-nodit

Nodit is a local tool: `nodit <dir>` starts a Node HTTP server that owns a writer lock on `<dir>`, scans `docs/` markdown cards (ADR / Milestone / Task / Spec), serves the built UI from `dist/`, and writes every UI edit back to the markdown file with a minimal diff. The **primary surface is the web UI** (Graph Canvas, Architecture, Tasks views). The **secondary surface is the CLI** (`nodit new|rev|init|import`), which talks to the running server's API when one holds the lock.

Everything goes through one helper, run from the repo root:

```bash
.claude/skills/verify-nodit/bin/nodit-verify --help
```

## Isolation rules (read first)

- The user often has their own instances running: `nodit-server` on **4319**, Vite on **5173/5174**, against `examples/demo`. **Never drive, restart or kill those.** Never point a verification at `examples/demo` itself — it is a committed fixture, and the server would take its writer lock.
- `nodit-verify up` copies a fixture into `.verify/runs/<RUN_ID>/home/project`, sets `HOME` to `.verify/runs/<RUN_ID>/home` (so `~/.nodit/recent.json` and the project switcher's browse root stay inside the run), and picks the first free port from **4419** up. Two runs can coexist; each has its own port, project copy and HOME.
- `.verify/` is gitignored.

## Launch

```bash
.claude/skills/verify-nodit/bin/nodit-verify up                 # fixture: examples/demo (14 cards)
.claude/skills/verify-nodit/bin/nodit-verify up --fixture nodit # examples/nodit (this repo's own ADRs/Specs)
.claude/skills/verify-nodit/bin/nodit-verify up --fixture empty # empty dir, not initialized (for init journeys)
.claude/skills/verify-nodit/bin/nodit-verify up --poll          # watcher polls instead of FSEvents (see below)
eval "$(.claude/skills/verify-nodit/bin/nodit-verify env)"      # exports RUN_ID RUN_DIR PROJECT URL PORT EVIDENCE
```

- If `dist/` or `dist-server/` is older than any file in `src/ core/ server/`, `up` runs `npm run build` first (tsc + vite + esbuild; give the command a long timeout or run it in the background). `--no-build` refuses to start on a stale build instead of silently verifying old code.
- It runs the **built** artifact (`node dist-server/cli.mjs`), the same thing `npm install -g` ships — not `tsx` and not Vite dev mode.
- `--poll` sets `watch.usePolling: true` in the copied project's `nodit.config.json`. Use it when the shell that runs `up` is sandboxed: there FSEvents deliver nothing, so the server never sees external file edits (`doctor` still passes). It only matters for features that edit files outside the UI, such as `file-sync`; `doctor` prints `poll=1` when it is on.
- It also creates `home/project-b` (a copy of `examples/nodit`) as a second project for switch journeys.
- **Ready** = `GET /api/project` answers with our snapshot **and** `GET /` serves `index.html` with an injected `<meta name="nodit-token">` (without it the UI is read-only). `up` prints `ready: run=… url=… pid=…` and the evidence dir only after both hold; it fails after 10 s and points at `server.log`.

## Doctor

Run whenever anything looks off, and before driving a run you did not just start:

```bash
.claude/skills/verify-nodit/bin/nodit-verify doctor [RUN_ID]
```

Read-only. Checks: pid alive · the port is owned by that pid · `/api/health.root` is this run's project · `.nodit/owner.json` session/owner match `/api/health` (i.e. this server really holds the writer lock) · the UI page carries a write token · the build is newer than sources. Prints `initialized, N docs`. Any `FAIL` exits 1: run `down` and `up` again rather than repairing in place.

## Drive

### Browser UI

Use the Claude desktop app's built-in browser (`mcp__Claude_Browser__*`); no Playwright/Cypress exists in this repo.

1. `preview_start` with `url: $URL` (e.g. `http://127.0.0.1:4419`). Note the `tabId`.
2. **Immediately `resize_window` to 1440×900.** The pane defaults to ~800 px wide, where the sidebar and Inspector collapse and `find` returns refs that are "outside the viewport". The app clears the size at the end of each turn — set it again every turn.
3. Locate elements with `find` / `read_page` by accessible name, then act by `ref`. Stable handles in this app:
   - Header view tabs: `role=tab` named `Graph Canvas`, `Architecture`, `Tasks`.
   - Header filter: textbox with placeholder `Filter nodes…`; clear button `清除搜尋`.
   - Project switcher: button titled `切換到另一個本地專案` (shows the project name) → dialog `開啟專案` with a path textbox (placeholder `/Users/me/code/my-repo`) and button `開啟`.
   - Sidebar: one button per card containing its code (`T-006`) and title. The buttons have no accessible name of their own, so `find "<code>"` returns a `generic` inside the sidebar button; clicking that ref opens the card. In `read_page` the sidebar buttons show up unnamed.
   - Inspector: Status/Priority are the themed `Dropdown` (not native `<select>`, so **`form_input` does not work**). The trigger is a `button` with `aria-haspopup=listbox` whose visible text is the current label (`To do`, `Doing`, `Medium`). To change it: `find "<current label>"` → click the hit inside the Inspector (usually the last one; earlier hits are canvas/board cards) → a `listbox` of `option`s opens in a portal → `find "<new label>"` and click its `option` ref (or `read_page` the option to confirm). The link picker `連結到…` is a searchable Dropdown with an inner `role=combobox` filter. Title is a textarea; buttons `Center on canvas`, `Delete`, link text `edit raw`; close button `aria-label=關閉` (`find` may miss it; use `read_page`). A chip next to the kind tag reads `Saved` once the write landed.
   - Canvas toolbar: `role=toolbar` `Canvas tools`; `Add Node` (title `Add node (N)`) opens a `menu` of kinds.
   - Dialogs: `Raw markdown`, `Delete card`, `Initialize project`, `Nodit 說明手冊`; toasts are `role=status`.
   - Tasks view: `radiogroup` `分組` with radios `不分組`, `Milestone`, `Assignee`, `Priority`.
   - Architecture view: `nav` `目錄` with tabs `contents` / `structure`; card codes in the document are links with `data-card="<ID>"`. Clicking one switches to Graph Canvas with that card selected in the Inspector.
   - Graph Canvas toolbar also has `顯示全部連線（L）` (toggle all links; by default task links only show on hover/selection) and, when Spec lanes overlap, a button starting `Spec 泳道互相重疊` that re-lays out cards by Spec and saves.
4. Prefer `find`/`get_page_text` for assertions; take a `screenshot` for the proof frame.

### CLI

```bash
.claude/skills/verify-nodit/bin/nodit-verify cli -- new task "Some title" --milestone MS-01 --implements ADR-001 --json
.claude/skills/verify-nodit/bin/nodit-verify cli -- rev ADR-001
```

Runs the built CLI with cwd = the run's project and HOME = the run's home, prints stdout/stderr, returns the CLI's exit code, and writes a transcript (command, stdout, stderr, exit code) to `$EVIDENCE/cli-<n>.txt`. With the server running, `new`/`init`/`import` go through the server's API; that is the realistic path.

### API (for read-back, not for driving)

```bash
.claude/skills/verify-nodit/bin/nodit-verify api GET /api/projects/recent
curl -s "$URL/api/project"     # full snapshot: docs[].card.{id,status,…}
```

`api` adds the token, session and Origin headers the server requires. Use it to read state back or to set up preconditions — never as the proof of a UI feature.

## Evidence

Store everything under `$EVIDENCE/<feature-id>/` (`.verify/runs/<RUN_ID>/evidence/`). Proof standards:

- Exercise the real user path: click in the UI or run the CLI. Writes made through `api` or by editing files prove nothing about the UI.
- Capture the action **and** the resulting state: a screenshot after the action showing the changed UI (copy the browser tool's saved image path into `$EVIDENCE/...`), plus `get_page_text`/`find` output when text matters.
- Verify the side effect, which in Nodit is always a file: copy the changed markdown from `$PROJECT/docs/...` into the evidence dir and check the frontmatter/section changed as expected and nothing else did. Add a read-back from `curl $URL/api/project`.
- CLI proof is the transcript `nodit-verify cli` writes (includes exit code).
- `nodit init --dry-run` is the only "dry" mode; confirm it wrote nothing by listing `$PROJECT` before and after, not by trusting the flag.

## Cleanup

```bash
.claude/skills/verify-nodit/bin/nodit-verify down [RUN_ID]
```

Sends SIGTERM to **the pid this run recorded** (the server releases its lock on SIGTERM; SIGKILL after 5 s), copies `server.log` into evidence, and deletes the run's `home/` (project copy, HOME, recent list). **`$EVIDENCE` survives** at `.verify/runs/<RUN_ID>/evidence/`; `down` lists what is left. Never `pkill node` / kill by name — the user's own Nodit and Vite are node processes too. After a failed attempt, still run `down` for that run. Reset the browser pane with `resize_window` preset `desktop` when done.

## Helpers

`bin/nodit-verify` (executable bash, macOS `stat`/`lsof`) is the only helper. Subcommands: `build`, `up [--fixture demo|nodit|empty] [--port N] [--no-build] [--poll]`, `doctor [RUN_ID]`, `env [RUN_ID]`, `cli [RUN_ID] -- <nodit args>`, `api [RUN_ID] <METHOD> <PATH> [JSON]`, `down [RUN_ID]`. `RUN_ID` defaults to the last run started from this checkout (`.verify/last-run`). Per-run layout: `.verify/runs/<RUN_ID>/{run.env, server.log, home/, evidence/}`.

## Feature map

`features/README.md` indexes one recipe per user-facing feature. Read it before driving; a proof covers every entry point a feature file lists, not just the most convenient one.
