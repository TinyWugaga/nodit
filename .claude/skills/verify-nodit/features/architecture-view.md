# Architecture view

The Architecture view renders `docs/ARCHITECTURE.md` with a table of contents, mermaid diagrams, and card codes (`ADR-001`, `MS-01`, `T-003`) turned into links that jump to the card.

## Sub-features

- `arch-render` renders headings, tables and the TOC (`contents` tab).
- `arch-structure` shows the `structure` tab tree.
- `arch-mermaid` renders the mermaid block as an SVG.
- `arch-card-link` clicking a card code focuses that card.
- `arch-missing` shows an empty state when the file is absent.

## How to get to it (user POV)

- Header tab `Architecture`.

## Driving it with nodit-verify

Preconditions:

- Baseline, fixture `demo` (its `docs/ARCHITECTURE.md` has headings `概觀`, `主要元件`, a mermaid block, and references to ADR-001, MS-01, T-003).

- **Open.** Click `role=tab` `Architecture`. `get_page_text` contains `概觀` and `主要元件`; `nav` `目錄` lists them.
- **Mermaid.** The page shows a rendered diagram, not the raw ```` ```mermaid ```` text. `find`/`read_page` do not list the SVG; check with `javascript_tool` (`document.querySelectorAll('main svg').length > 0` and `!document.body.innerText.includes('```mermaid')`) plus a screenshot.
- **Structure tab.** Click `role=tab` `structure`; a `tree` appears.
- **Card link.** Click the link `T-003`. The view switches to Graph Canvas and the Inspector opens on T-003 (close the Inspector first if it already shows T-003, otherwise the click proves nothing).
- **Missing file.** `$B down`, `$B up --fixture empty`, open Architecture; an empty/init prompt appears instead of an error.
- **Proof.** Screenshots of the rendered page and of the Inspector after the link click under `$EVIDENCE/architecture-view/`.

## Gotchas

- Mermaid renders asynchronously; wait for the SVG before the screenshot.
- Links are `<a data-card>` intercepted by the app; reading `href` alone (`#card/T-003`) does not prove navigation.
