# Edit a card in the Inspector

Selecting a card opens the Inspector, where the user edits title, status, priority, assignee and managed sections; each edit is written back to the card's markdown file with a minimal diff and the card on the canvas updates.

## Sub-features

- `inspector-open` opens the Inspector from the sidebar, the canvas node, or the filter box.
- `inspector-status` changes Status (and Priority) through the select.
- `inspector-title` renames the card through the title textarea.
- `inspector-raw` opens the `Raw markdown` dialog via `edit raw`.
- `inspector-readonly` shows a card with parse errors as read-only.

## How to get to it (user POV)

- Click a card in the left sidebar (e.g. `T-003 側欄編輯器`).
- Click a card node on the Graph Canvas.
- Type its code in `Filter nodes…`, then click the remaining sidebar entry.

## Driving it with nodit-verify

Preconditions:

- Baseline, fixture `demo`. T-003 exists with `status: todo`.

- **Open from sidebar.** `find "T-003"` → click the first ref. The Inspector header shows `003` and the title; `find "combobox"` returns `To do`, `Medium`, `連結到…`.
- **Change status.** `form_input` the `To do` combobox to `doing`, wait ~2 s. The combobox name becomes `Doing`, the plate shows `DOING` and the chip `SAVED`; the canvas node shows `DOING`.
- **File side effect.** `grep '^status:' $PROJECT/docs/tasks/T-003-*.md` prints `status: doing`; `git diff --no-index examples/demo/docs/tasks/T-003-inspector.md $PROJECT/docs/tasks/T-003-inspector.md` shows only that line.
- **Read-back.** `curl -s $URL/api/project` lists T-003 with status `doing`.
- **Rename.** Click the title textarea, select all, type a new title. The sidebar entry and the file's `title:` change; the filename does not.
- **Raw.** Click `edit raw`. A `Raw markdown` dialog shows the full file text.
- **Proof.** Screenshot after the change → `$EVIDENCE/inspector-edit/after.jpg`; copy the changed `.md` next to it; save the API read-back.

## Gotchas

- At the pane's default ~800 px width the sidebar is hidden and refs are off-viewport; resize to 1440×900 first.
- The Status combobox's accessible name is its current label, so after a change re-`find "combobox"`; the old name no longer matches.
- `form_input` needs the value (`doing`), not the label.
- Title edits are debounced drafts; wait for `SAVED` before checking the file.
- The 2026-10-30 proof used T-006 created by the CLI recipe in the same run; T-003 is the fixture-only equivalent.
