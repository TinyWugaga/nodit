# Edit a card in the Inspector

Selecting a card opens the Inspector, where the user edits title, status, priority, assignee and managed sections; each edit is written back to the card's markdown file with a minimal diff and the card on the canvas updates.

## Sub-features

- `inspector-open` opens the Inspector from the sidebar, the canvas node, or the filter box.
- `inspector-status` changes Status (and Priority) through the themed Dropdown.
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

- **Open from sidebar.** `find "T-003"` → click the sidebar hit (the `generic` inside the sidebar button; check its position in a screenshot if unsure). The Inspector header shows `003` and the title, with Status `To do`, Priority `Medium` and the link picker `連結到…`.
- **Change status.** `find "To do"` → click the last hit (the Inspector's Status trigger). `find "option"` returns four options; click the one containing `Doing`. Wait ~2 s. The trigger reads `Doing`, the plate shows `DOING` and the chip `Saved`; the canvas node shows `DOING`.
- **File side effect.** `grep '^status:' $PROJECT/docs/tasks/T-003-*.md` prints `status: doing`; `git diff --no-index examples/demo/docs/tasks/T-003-inspector.md $PROJECT/docs/tasks/T-003-inspector.md` shows only that line.
- **Read-back.** `curl -s $URL/api/project` lists T-003 with status `doing`.
- **Rename.** Click the title textarea, select all, type a new title. The sidebar entry and the file's `title:` change; the filename does not.
- **Raw.** Click `edit raw`. A `Raw markdown` dialog shows the full file text.
- **Proof.** Screenshot after the change → `$EVIDENCE/inspector-edit/after.jpg`; copy the changed `.md` next to it; save the API read-back.

## Gotchas

- At the pane's default ~800 px width the sidebar is hidden and refs are off-viewport; resize to 1440×900 first.
- Status/Priority are not native selects since #23: `form_input` does nothing on them, and `find "combobox"` returns nothing until a searchable Dropdown is open.
- `find "To do"` also matches cards on the canvas or Tasks board; pick the hit inside the Inspector (it comes last, and its click coordinates are in the right-hand panel).
- The listbox renders in a portal at the end of `<body>`; its options are only in the tree while it is open.
- Title edits are debounced drafts; wait for `SAVED` before checking the file.
- The 2026-12-18 proof used T-003 on a fresh `demo` run.
