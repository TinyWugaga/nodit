# Switch project

The project switcher in the header opens another local project inside the browse root; the server takes the new project's writer lock before releasing the old one, and other tabs on the old project are told to reload.

## Sub-features

- `switch-open` opens the `開啟專案` dialog from the header.
- `switch-path` opens a project by typing its absolute path.
- `switch-browse` navigates folders (`上一層`) and opens one marked as a project.
- `switch-recent` lists recently opened projects.
- `switch-outside` rejects a path outside the browse root.
- `switch-away` a second tab shows the `專案已切換` alert.

## How to get to it (user POV)

- Header crumb button showing the project name (title `切換到另一個本地專案`).

## Driving it with nodit-verify

Preconditions:

- Baseline, fixture `demo`. The run's HOME (browse root) contains `project` and `project-b` (a copy of `examples/nodit`).

- **Open dialog.** Click the button titled `切換到另一個本地專案`. A dialog `開啟專案` appears.
- **Open by path.** Type `$RUN_DIR/home/project-b` into the path textbox, click `開啟`. The crumb reads `project-b`; the sidebar lists `ADR-010`. `curl -s $URL/api/health` shows `root` ending in `project-b`, and `$RUN_DIR/home/project/.nodit/owner.json` is gone.
- **Recent.** `$B api GET /api/projects/recent` lists both projects.
- **Outside root.** Open the dialog, enter `/tmp`, click `開啟`. A `role=alert` says the path is outside the browse root; the current project is unchanged.
- **Second tab.** Before switching, open a second tab on `$URL`; after switching in the first, the second shows alertdialog `專案已切換`.
- **Proof.** Screenshots of the dialog, the switched header, and the alert; the health read-backs under `$EVIDENCE/project-switch/`.

## Gotchas

- The browse root is the run's HOME only because `nodit-verify up` sets `HOME`; launching the server any other way exposes the user's real home directory.
- `type` appends to the path textbox; after the `/tmp` step select all (`cmd+a`) before typing the next path.
- `doctor` checks `health.root` against the run's original project and reports FAIL after a successful switch; that is expected.
