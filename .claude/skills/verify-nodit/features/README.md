# Nodit verification map

The maintained source for verifying Nodit's user-facing behavior. Read this index, then use the matching feature file as the recipe. All commands assume the repo root as cwd and `B=.claude/skills/verify-nodit/bin/nodit-verify`.

## Baseline preconditions

- `$B up` (fixture `demo` unless the feature says otherwise) printed `ready:`; `eval "$($B env)"` exported `URL`, `PROJECT`, `EVIDENCE`.
- `$B doctor` prints no `FAIL`.
- Browser pane opened with `preview_start {url: $URL}` and resized to 1440×900 this turn.
- The `demo` fixture contains ADR-001…004, MS-01…02, T-001…005, SPEC-001…003, two reviews, and one Diagnostics warning (ADR-002 superseded by ADR-004 but still `accepted`).
- Never drive an instance this run did not start (the user's own server is usually on 4319).

## Driving conventions

- Find elements by accessible name with `find` / `read_page`; act by `ref`. Use coordinates only on the React Flow canvas, and only after a screenshot.
- Select values with `form_input` using the option value (`doing`), not the label (`Doing`).
- Every mutation lands in a markdown file under `$PROJECT/docs/`. Assert the file, then the UI.
- Restart from a fresh `up` rather than undoing mutations by hand.

## Proof and skip reporting

- UI proof: a screenshot after the action plus the text/`find` result that shows the new state, saved under `$EVIDENCE/<feature-id>/`.
- Mutation proof: the changed markdown file copied into evidence, and a read-back from `curl $URL/api/project`.
- CLI proof: the `cli-<n>.txt` transcript `$B cli` writes (command, stdout, stderr, exit code).
- Report an unreachable entry point with the attempted step and the unmet precondition. Do not report it as verified through another path.

## Feature entry contract

Each feature file starts with an H1 and one paragraph of user-visible behavior, then exactly four H2s in order: `Sub-features`, `How to get to it (user POV)`, `Driving it with nodit-verify`, `Gotchas`.

## Features

| Feature | File | Last proven |
| --- | --- | --- |
| Edit a card in the Inspector | [inspector-edit.md](./inspector-edit.md) | 2026-10-30 (status change, sidebar entry) |
| Create a card from the CLI | [cli-new-card.md](./cli-new-card.md) | 2026-10-30 (`new task` with server running) |
| Live sync of external file edits | [file-sync.md](./file-sync.md) | not yet driven |
| Tasks board | [tasks-board.md](./tasks-board.md) | not yet driven |
| Architecture view | [architecture-view.md](./architecture-view.md) | not yet driven |
| Switch project | [project-switch.md](./project-switch.md) | not yet driven |

Not mapped yet: `nodit init` (UI rocket button / banner, `--fixture empty`), legacy JSON import, AI review attachments (`docs/reviews/`), Add Node from the canvas, link editing.
