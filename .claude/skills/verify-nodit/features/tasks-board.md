# Tasks board

The Tasks view shows tasks as a board by status with milestone progress, can group lanes by milestone, assignee or priority, and lets the user drag a task to another status column.

## Sub-features

- `tasks-open` switches to the Tasks view.
- `tasks-group` regroups lanes via the `分組` radios.
- `tasks-progress` shows per-milestone progress in the `Milestones` summary.
- `tasks-drag` changes a task's status by dragging it to another column.
- `tasks-filter` narrows the board with the header filter and shows `顯示 n / m 個任務`.

## How to get to it (user POV)

- Header tab `Tasks`.

## Driving it with nodit-verify

Preconditions:

- Baseline, fixture `demo`.

- **Open.** Click `role=tab` `Tasks`. `aria-selected` is true and a `Milestones` heading lists `MS-01` and `MS-02`.
- **Group.** Click radio `Milestone`. It becomes `aria-checked=true` and lanes are labeled by milestone.
- **Filter.** Type `T-003` into `Filter nodes…`. The note reads `顯示 1 / 5 個任務`.
- **Drag.** Screenshot, then `left_click_drag` T-001's card into the `Doing` column. `$PROJECT/docs/tasks/T-001-card-node.md` now has `status: doing`.
- **Proof.** Screenshots before/after the drag and the changed file under `$EVIDENCE/tasks-board/`.

## Gotchas

- Drag is HTML5 drag-and-drop; if a synthetic drag does not fire `drop`, report `tasks-drag` as unreachable with the attempted coordinates. Do not set the status through the Inspector and call it verified.
- On 2026-12-18 `left_click_drag` from T-001 (Done) to the Doing column in the built-in browser did not fire `drop`; the file kept `status: done`. Expect `tasks-drag` to be unreachable there.
- Spec lanes (#22) live on the Graph Canvas, not in the Tasks view; this board still groups by the `分組` radios only.
- Milestone progress counts saved file content only; unsaved drafts are excluded by design.
