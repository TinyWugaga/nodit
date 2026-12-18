# Live sync of external file edits

When a person or an AI edits a card's markdown directly, the server's watcher rescans and the open UI updates the card; a broken file shows up in Diagnostics instead of crashing the view.

## Sub-features

- `sync-edit` an edited frontmatter field shows up in the UI.
- `sync-add` a new card file appears.
- `sync-delete` a deleted card file disappears.
- `sync-invalid` a malformed file produces a Diagnostics entry and a read-only card.

## How to get to it (user POV)

- Keep the UI open, edit `docs/tasks/*.md` in an editor or via an AI agent.

## Driving it with nodit-verify

Preconditions:

- Baseline, fixture `demo`; browser open on Graph Canvas, T-001 selected in the Inspector.
- If the shell is sandboxed (Claude Code's default Bash), start with `$B up --poll`; otherwise no edit below ever reaches the UI.

- **Edit.** `sed -i '' 's/^status: .*/status: blocked/' $PROJECT/docs/tasks/T-001-card-node.md`. Within a few seconds the Inspector's Status Dropdown reads `Blocked` and the canvas node shows `BLOCKED`, with no reload.
- **Add.** Copy T-005's file to `T-099-sync-probe.md` and change its `id:` to `T-099` and `title:`. `find "T-099"` returns a sidebar entry.
- **Delete.** `rm` that file. `find "T-099"` returns nothing.
- **Invalid.** Break T-002's frontmatter (remove the closing `---`). The `Diagnostics` count in the sidebar increases with an entry for `docs/tasks/T-002-…` (`frontmatter 缺少結尾的 ---`), and T-002's Inspector shows `LOCKED`, a warning and a `用 raw 編輯修正` button. The API's top-level `diagnostics` does not list parse errors; check the sidebar.
- **Proof.** Screenshot after each step under `$EVIDENCE/file-sync/`, with the `sed`/`rm` command recorded alongside.

## Gotchas

- These edits are the user path for this feature (external editors), unlike other features where editing files would be cheating.
- The watcher is debounced; poll with `find` for up to ~5 s instead of a fixed sleep.
- On 2026-12-18 a run without `--poll` from a sandboxed shell never picked up the edit (API still `done` after 6 s), while a plain chokidar script also received no FSEvents there; with `--poll` every step passed within 3 s. Polling is a different code path from the FSEvents default users get, so a pass under `--poll` does not prove native watching. The same day, `up` without `--poll` from the user's own (unsandboxed) terminal picked up the edit, the added file and the deletion within ~200 ms each (checked through `/api/project`, not the UI). To re-check native watching, run outside the sandbox (e.g. Claude Code's `run_in_terminal`).
- An Inspector with an unsaved draft for the same card shows a conflict instead of silently taking the file change.
