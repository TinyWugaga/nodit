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

- **Edit.** `sed -i '' 's/^status: .*/status: blocked/' $PROJECT/docs/tasks/T-001-card-node.md`. Within a few seconds the Inspector's Status Dropdown reads `Blocked` and the canvas node shows `BLOCKED`, with no reload.
- **Add.** Copy T-005's file to `T-099-sync-probe.md` and change its `id:` to `T-099` and `title:`. `find "T-099"` returns a sidebar entry.
- **Delete.** `rm` that file. `find "T-099"` returns nothing.
- **Invalid.** Break T-002's frontmatter (remove the closing `---`). The `Diagnostics` count in the sidebar increases and T-002's Inspector is read-only.
- **Proof.** Screenshot after each step under `$EVIDENCE/file-sync/`, with the `sed`/`rm` command recorded alongside.

## Gotchas

- These edits are the user path for this feature (external editors), unlike other features where editing files would be cheating.
- The watcher is debounced; poll with `find` for up to ~5 s instead of a fixed sleep.
- An Inspector with an unsaved draft for the same card shows a conflict instead of silently taking the file change.
