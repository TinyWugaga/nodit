# Create a card from the CLI

`nodit new <adr|milestone|task|spec> "<title>"` creates a card with the next free ID; with a server running it writes through the server's API, and the open UI shows the new card without a reload.

## Sub-features

- `cli-new-server` creates a card while the server holds the lock (API path).
- `cli-new-links` writes `--milestone`, `--implements`, `--depends`, `--supersedes`, `--relates` into frontmatter.
- `cli-new-json` prints `{"id","path"}` with `--json`.
- `cli-new-invalid` rejects unknown kinds/flags with a non-zero exit and writes nothing.
- `cli-rev` prints a card body fingerprint (`nodit rev <ID>`).

## How to get to it (user POV)

- Terminal in the project: `nodit new task "Title" --milestone MS-01`.
- Same, while the UI is open in a browser.

## Driving it with nodit-verify

Preconditions:

- Baseline, fixture `demo` (highest task is T-005). Browser pane open on `$URL`.

- **Create.** `$B cli -- new task "Verify SSE refresh" --milestone MS-01 --implements ADR-001 --json`. Exit 0, stdout `{"id":"T-006","path":"docs/tasks/T-006-verify-sse-refresh.md"}`.
- **File.** `cat $PROJECT/docs/tasks/T-006-verify-sse-refresh.md` has `id: T-006`, `status: todo`, `milestone: MS-01`, `implements: [ADR-001]` and a `## Description` section.
- **Live UI.** Without reloading, `find "T-006"` in the browser returns the sidebar entry and the canvas node.
- **Invalid kind.** `$B cli -- new bogus "x"`. Non-zero exit, stderr names the allowed kinds; `ls $PROJECT/docs/tasks` unchanged.
- **Fingerprint.** `$B cli -- rev ADR-001`. Exit 0 and a single hash line.
- **Proof.** The `cli-<n>.txt` transcripts in `$EVIDENCE`, plus a screenshot showing T-006 in the sidebar.

## Gotchas

- `$B cli` runs with cwd = `$PROJECT`, so no `--dir` is needed; passing a repo path would hit the wrong project.
- Without a running server the CLI takes the writer lock itself; with one it must go through the API. To test the lockless path, `$B down` first, then run `node dist-server/cli.mjs new … --dir <copy>` against a fresh copy.
- The ID depends on the fixture; a second run in the same instance yields T-007.
