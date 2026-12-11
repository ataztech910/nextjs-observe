# Screenshots for the theory scene

- `devtools-performance.png`: actual Chrome Performance UI after importing the retained trace.
- `devtools-timeline.png`: viewport crop of the same UI, showing network and main-thread tracks.
- `early-click.png`: original app screenshot after the first click, with the original order unchanged.
- `slide.html`: offline composition of those screenshots with separate editorial captions.
- `sources.json`: raw trace/result and screenshot hashes, plus the generated slide hash.

The slide uses `graph/src/assets/measurements/SSR-visible-interactive.png` (relative to the presentation root).
It is embedded into the current graph deck's `slide-02`, replacing its former text-only boundary illustration.
This is a staging position in the old deck, not completion of the agreed 21-slide rewrite.
Speaker notes explain the endpoints and limits; no new timing was collected for these screenshots.

Raw `trace.json` and `result.json` remain in ignored `../artifacts/load-inspection/`.
The screenshots and composition are tracked files; a checkout retains the visuals but not the raw trace.
Imported DevTools lab metric summaries do not establish functional success: sorting was checked separately.
This scene shows an early click before JS arrived, not an isolated hydration cost or an accepted optimization.

## Additional mini-example cards

`mismatch-slide.html` composes the actual `mismatch-console.png` and separate DOM-observation captions.
The readable warning was reproduced on the development diagnostic page; production corroboration stays in
`../RECOVERY_PRODUCTION.md`. It is embedded as `#step=mini-mismatch`.

`layout-slide.html` composes the existing `layout-interleaved.png` / `layout-batched.png` screenshots with
values from `../layout-inspection-result.json`. Only viewport crops omit empty lower panel space;
the full screenshots remain here. It is embedded as `#step=mini-layout`.

Both HTML compositions are self-contained editing/review artifacts; PNG copies in graph assets are the actual slides.
`mini-examples-sources.json` records the source/output hashes. No new timing collection was used to create these cards.
