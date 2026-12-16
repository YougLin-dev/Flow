# Testing

Tests under `src/` are `*.test.ts` / `*.test.tsx` files beside the code they
test, run with `nsh test src` (the app root is `src/`). NSH opens each app on an
engine of its own, headless by default, and `await`s the test callback, so tests
can be `async`. The local structure rules have their own Bun tests,
`lint/boundaries.test.js` and `scripts/structure.test.mjs`; they run without
NSH and prove the rule's reports.

```sh
bun run test                       # every app test, headless
bun run test -- --filter camera    # tests whose name contains "camera"
nsh test src/flow/canvas/model/camera.test.ts  # one file
bun run test:host                  # the *.host.test.tsx platform tests on this machine's host
bun run test:host -- --filter zoom # one host behaviour (extra args go to nsh test)
bun run test:lint                  # boundary and structure rule tests (part of check)
bun run check:structure            # area/facade/root gate; part of check
bun run test:bench                 # the ignored 100k SQLite/FTS5/RTree benchmark
bun run test:100k                  # seeds 100k nodes, then drives the real host UI
bun run test:junit                 # also write src/.nsh/junit.xml for CI
```

Rust tests live beside the native crate in `src/native/src/`. `nsh test src`
runs `cargo test` before the TSX tests; `bun run test:bench` runs the release
benchmark that is ignored by the normal suite. The document and frozen v1
schema/guard tests open real SeaORM/SQLite connections (in-memory plus a
file-backed round-trip) so commit, rollback and pragma persistence are
exercised on the production connection surface. The production `src/native/src/search.rs` and `viewport.rs` modules assert that the generated
queries keep FTS5/RTree as the outer table with `CROSS JOIN`,
`edge_index.rs` checks the connector box against the UI's curve geometry, and
`db/tests` covers a scene read between two off-screen cards plus its maintenance
through moves, deletes and undo. `db/tests/session.rs` also drives the managed
session: the project store's lease names the package, `open_package` opens that
path and identity, `close` marks it clean, and a fresh lease reopens it.

The benchmark is manual evidence, not part of the gate. `bun run test:bench`
runs every ignored test; run the 100k fixture alone with:

```sh
cargo test --manifest-path src/native/Cargo.toml --release \
  db::tests::benchmark::hundred_thousand_nodes_benchmark -- --ignored --nocapture --test-threads=1
```

The `100k-grid-edges-images-v2-typed-ports` fixture is file-backed and builds
100,000 grid nodes, 99,000 within-row connectors, and 2,000 image nodes with
four-item image batches linked to real PNG assets. It prints avg/p95/max with
row counts for Fit, 0.15 and 0.40 scene reads (nodes and edges), previews,
public 1,000-node set/undo/redo cycles, open/migrate plus recovery, the common
and CJK searches, and the `gc`/`compactBounds` maintenance commands. It
asserts counts, geometry and stable row shapes, never timings. The measured
table, with its machine and build provenance, is in
[`plans/rust-core.md`](plans/rust-core.md#v1-core-fixture-100k-grid-edges-images-v2-typed-ports).

Test paths below are relative to `src/` unless stated otherwise.

Headless is the default gate: fast, deterministic and identical on every OS.
The host target repeats only the platform tests (`*.host.test.tsx`) through
the real input, window and desktop APIs; use it when changing title-bar
geometry, window levels, appearance repainting, real pointer/keyboard plumbing
or anything that only exists on a real desktop. `scripts/test-host.mjs` runs
each host test file in its own `nsh test` process with `--target`, because the
host loads a test bundle before an app registers its native module. That also
means a test file that imports `@flow/native` at run time cannot run there:
name it `*.native.test.ts` (for example `flow/document/session/node-session-run.native.test.ts`)
and keep it headless. Test the TSX side of those modules through that headless
test instead of duplicating the run in an app test.

Every host test also runs headless in `bun run test`, so its logic regresses
in the fast gate; the host run only repeats the platform-sensitive checks.
Pure unit tests are never sent to the host: they cannot observe a platform
difference, so a second run there would only cost time.

`bun run test:100k` is a real-host smoke, not part of `bun run test`: the
script deletes the package's `assets/` directory and an ignored Rust seed
deletes the database files before writing the same 100,000-node /
99,000-edge text graph as the release benchmark's
`100k-grid-edges-images-v2-typed-ports` fixture into
`.nsh/bench/flow-100k.db`, but deliberately leaves its 2,000 image nodes as
text and stores no image batches. (Image previews load as `blob:` URLs from
the asset cache (`flow/document/assets/asset-urls.ts`); a real image batch
would add decode cost that masks graph and canvas work. The Rust benchmark
still reads the persisted image assets.)
The smoke points the app at the database with `FLOW_DB_PATH` and runs
`src/Smoke100k.host.test.tsx` with `--target`, `--trace`, `--fps` and
`--verbose`. The test opens with `flowZoomProbe`/`flowSelectionProbe`, then
pans, zooms, searches for the last node, reveals and selects it, closes that
card's composer, fits the document (5%), zooms once more and saves screenshots
(`flow-100k-reveal.png`, `flow-100k-overview.png`). Every wait reads probe
state, not painted text; every other `nsh test` run skips the test because
the gate is the `flow-100k` bench path in `FLOW_DB_PATH`. That is a
**development-host** profile, not the release Rust benchmark: it includes
test-host setup and paint, and its wall times are observations, not
thresholds. Review the screenshots manually and treat their artifacts as
git-ignored evidence. At the Fit scale (~5%) each card is only a few pixels
tall; the overview screenshot is taken after one more zoom step. A
minimum-size or cluster representation at very low zoom is still to be
designed.

## Measuring performance

Use `bun run dev:release -- --fps -v` on the real desktop for performance
investigations. This optimizes the generated host and app Rust core; normal
`bun dev` leaves those hot crates at `-O0`. It uses the same persistent
`.nsh/dev/projects` root as `bun dev`; an explicit `FLOW_DB_PATH` selects a
single legacy document for either command. Record the machine, OS, commit, window size,
display refresh rate, host profile, document/card/connector counts, and
selection size with every measurement.

Let startup settle and discard cold readings. After a short warmup, observe
for several seconds and repeat the same gesture several times. Report ranges
and work counts; do not promote one noisy run to an optimization result.
The monitor excludes its first four frames and four commits as cold. Each
four-number duration is **mean/p50/p95/max in milliseconds**:

- `fps shown/refresh` is the number of refreshes that changed something per
  second over the last second, followed by the display's refresh rate. Low
  `fps` while idle is not slowness. This host's monitor closes frames on each
  refresh.
- `frame` is main-thread work per shown frame, excluding presentation; `tick`
  is the compositor-paced ticker (animations and frame callbacks); `drain`
  applies arriving engine batches; `paint` draws the Direct2D tree;
  `present` queues the swap-chain frame; `canvas` is canvas recording and
  replay within paint; `gap` is time between shown frames.
- `over` is the percentage of retained shown frames whose main-thread work
  exceeded one refresh, not a count of dropped input events.
- `commits` is engine wake-ups that produced commits per second over the last
  second. `js` is app code (handlers, timers, microtasks, list binds, and
  render decoding); `core` applies ops, expands components, typesets, lays
  out, and diffs to mount items. `items` is mean mount items per commit.
- `engine` is the engine-thread busy share over the last second; `cpu` is
  process CPU over wall time as a percentage of one core (150% is 1.5 cores
  busy); `mem` is the working set in MB on Windows.

The two FPS mechanisms are separate: `--fps -v` enables the Windows `nsh::fps`
monitor and its logging. `FLOW_FPS=1` separately mounts the app's `FrameRate`
overlay (`FLOW_FPS=1 bun run dev:release -- --fps -v` enables both). `FrameRate`
asks for continuous display frames, so leave `FLOW_FPS` unset when measuring
idle wakeups or comparing the app's unforced frame rate.

Headless tracing is a separate mechanism:

```sh
nsh test src/App.test.tsx --filter "clears the selection with Escape" --trace
```

It prints mount batches with item counts under named steps, such as
`── press(Fit): N items`, and logs engine `nsh::perf` records separately.
Those records include per-commit op counts, total core-side commit duration,
list-binding JS time, mount items, and node counts; event-handler JS time is
a separate `event js` record. Compare counts and timings across repeated runs
rather than assuming percentile distributions. Headless traces exclude
Windows presentation and real-input/paint work: they provide engine work
counts, not substitutes for release-host measurements.

The real-host `bun run test:100k` smoke passes `--trace`, `--fps` and
`--verbose` to `nsh test`; `--verbose` is required because the nonverbose
logger suppresses `nsh::fps` monitor records. Host `--trace` prints mount
batches under the step they came in and the time of each commit. Treat commit
and `event js` as separate `nsh::perf` records while the batches identify the
steps; do not promise every composite under a step. `--fps` real-host
frame/paint/canvas records supplement a headless `nsh test <file> --trace`
trace. The smoke uses a development host and is a separate profile from the
release Rust benchmark; use `bun run dev:release -- --fps -v` (above) for
release-host measurements, and record the fixture revision with any
comparison.

On system time, endless native animations do not block an app-test step's
quiet wait. Manual-clock settling instead checks whether the engine is idle;
reading an animated native value through an action may advance the clock by
one display frame before its result publishes. Keep loop and scheduler policies
deterministic with explicit clocks/fakes, and keep trace/timing budgets as
manual evidence rather than CI assertions.

The budgets in [§8.2](standards.md#82-performance) are manual SHOULD targets,
not CI assertions without a stable benchmark. Record these scenarios and their
response metrics:

- **Framed group drag**: reveal enough cards, drag a rectangle around several
  to select them, and drag the group by its selection frame. Record
  card/connector/selection counts, `commits`, `js`, `items`, `frame`, `paint`,
  `canvas`, and `engine` before and after a change.
- **Pan/zoom with selected cards**: keep the same group selected, pan with a
  secondary-button drag, and zoom around the pointer. Record the same fields
  plus `fps shown/refresh` and `over`; do not infer smoothness from `fps`
  alone. Repeat while idle to measure baseline engine wakeups.
- **Large document/low zoom**: run `bun run test:100k`, review its ignored
  screenshots, and inspect the pan, zoom, search-reveal, Fit and trace/fps
  costs. Its database is the text-only variant of the synthetic
  `100k-grid-edges-images-v2-typed-ports` fixture; the ignored
  release Rust benchmark covers the image-rich file-backed variant. Record
  which fixture revision and host profile generated a run when comparing.
  Future benchmark additions are manual evidence, not CI timing gates.

### Before baseline

These are historical observations from before the 2026-11-12 typed-port change
removed the connector comet; they cannot be reproduced on `main` and are kept
as the starting point for plans 001–018, not as thresholds or CI assertions:

- Advisor probe of the real development document (11 cards, 26 connectors),
  1800×1180 release/LTO Windows host at Flow `1956ebb` / NSH `f0b4659`: all
  cards selected with 26 flowing connectors cost about 2.5 ms main-thread work
  per comet wave step (paint 2.4–2.7 ms, canvas about 0.8 ms). The same probe
  on the debug dev host measured about 6.2 ms/step. A separate optimized
  headless 11-card group-drag probe measured unbatched `setOverrides` at
  about 6 ms JS versus about 0.6 ms batched; a separate debug-host observation
  was about 14 ms. These distinct setups are not a universal 2.5× multiplier
  on every operation.
- A `bun dev -- --fps -v` log on the **debug dev host** with a 240 Hz display:
  dragging the framed 11-card selection reported 70–75/240 fps, 67 commits/s,
  13–15 ms JS per commit, 48–56 mount items per commit, and 97–100% engine
  busy. These debug readings prompted this measurement recipe; re-measure in
  release before choosing follow-up work.
- The separate [release-database baseline](plans/rust-core.md#p0-measured-results)
  has its own provenance; do not use its older search figures as canvas-host
  evidence.

## The test levels

| Level  | Where                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | What it proves                                                                                                                                                                                                                                                                                                                            |
| ------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Unit   | `flow/canvas/model/camera.test.ts`, `flow/minimap/minimap.test.ts`, `flow/minimap/minimap-controller.test.ts`, `flow/document/assets/minimap-loader.test.ts`, `pages/flow/workspace/search-navigation.test.ts`, `flow/shared/keyed-flags.test.ts`, `flow/canvas/interaction/hover-flags.test.ts`, `flow/canvas/model/scene/scene.test.ts`, `flow/canvas/model/scene/scene-preview-stacking.test.ts`, `flow/document/assets/preview-loader.test.ts`, `flow/shared/async-drain.test.ts`, `flow/shared/geometry.test.ts`, `components/canvas/world/connector-layer.test.ts`, `flow/canvas/geometry/selection.test.ts`, `flow/composer/placement.test.ts`, `flow/canvas/interaction/canvas-controller.test.ts`, `flow/canvas/interaction/frame-connection.test.ts`, `flow/canvas/interaction/right-gesture.test.ts`, `flow/canvas/interaction/context-menu.test.ts`, `pages/flow/workspace/flow-effects.test.ts`, `pages/flow/workspace/page-chrome.test.ts`, `flow/composer/composer-state.test.ts`, `flow/canvas/geometry/grid.test.ts`, `flow/canvas/geometry/connection.test.ts`, `flow/canvas/model/edge-layer.test.ts`, `flow/canvas/geometry/preview-grid.test.ts`, `flow/document/lifecycle/seed.test.ts`, `flow/document/lifecycle/database-path.test.ts`, `flow/nodes/node-kinds.test.ts`, `flow/projects/project-list.test.ts`, `flow/projects/project-session.test.ts`, `store.test.ts` | Pure logic, the scene model, gesture routing, camera math, placement, drafts, grid and preview coverage, minimap mapping, sampling and dragging, search reveals, connector geometry, right-button pan and menu placement.                                                                                                                 |
| Native | `native.test.ts`, `flow/document/session/node-session-*.native.test.ts`, `flow/document/session/node-session-inline.native.test.ts`, `flow/projects/project-store.native.test.ts`, Rust tests in `db/tests/` (the 100k fixture in `db/tests/benchmark.rs`) and `src/native/src/search.rs`, `viewport.rs`, `edge_index.rs`, `schema/v1/tests/`, `schema/package.rs` and the `project/` modules                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | SeaORM schema/persistence, assets, FTS5/RTree plans, connector curve bounds, the project open guard, commands, history, undo, runs, the composer session, package snapshots/rekeying, and the managed project store over fixed real roots under `.nsh` that each test clears through the store (the test host grants no `fs` capability). |
| App    | `App.test.tsx`, `App.composer.test.tsx`, `App.pan.test.tsx`, `App.projects.test.tsx`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | The mounted app headless: text, presses, drags, keyboard, composer, inputs and the project list.                                                                                                                                                                                                                                          |
| Host   | `App.host.test.tsx`, `Smoke100k.host.test.tsx`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | The same app on the real window: rendering, native input, title bar, its window menu, pinning and appearance repaint; the 100k smoke.                                                                                                                                                                                                     |

The Where column lists representative paths. For the TSX files,
`find src -name '*.test.ts*' -not -path '*/.nsh/*'` lists the tracked tests;
the Rust test modules are the ones named in the Native row. Prefer the lowest
level that can catch the bug. The scene and controller unit
tests construct a `FlowScene` and `CanvasCamera` and drive the controller's
pointer methods directly; only behaviour that needs the mounted view tree
belongs in an app-level `App.*.test.tsx` file, and only behaviour whose subject is the platform
belongs in `App.host.test.tsx`.

## Writing an app test

```tsx
import { expect, test } from "nsh/test";
import { openApp, percentOf, selectedOf } from "./test-support/app";

test("adds a card with the toolbar and deletes it with Backspace", async () => {
  const app = await openApp();
  await app.waitUntil(() => percentOf(app) > 0);

  await app.press("id:add-text-node");
  await app.waitUntil(() => selectedOf(app) === 1);

  // The new node's composer is open, so Backspace is held back; Escape closes
  // the composer while keeping the node selected.
  await app.keyboard.press("escape");
  await app.keyboard.press("backspace");
  await app.waitUntil(() => selectedOf(app) === 0);
  expect(selectedOf(app)).toBe(0);
});
```

- `openApp()` (in `test-support/app.ts`) mounts the app with the camera and
  selection probes; each test gets a fresh engine and module state.
- Find elements by `testID` (`app.press("id:flow-canvas")`,
  `app.drag("id:flow-canvas", { x, y })`), by accessible label
  (`app.press("label:Fit")`) or by visible text
  (`app.shows("text:No cards match")`). Avoid positional selectors.
- `app.drag(target, { x, y })` moves by a delta from the element's center;
  `app.press`, `app.hover`, `app.keyboard.press`, `app.texts()` and
  `app.screenshot()` cover the rest. Mouse buttons need a desktop platform:
  open with `{ platform: "windows" }` (or another desktop) before
  `app.rightClick`; the default headless app is a phone and has no secondary
  button. Right-button drags cannot be driven by the test API, so that path
  is unit-tested.
- Wait with `app.waitUntil(predicate)`, never `setTimeout`. The viewport
  refresh and preview reads land on later turns, so a state that follows a
  drag needs a wait.
- `app.waitUntil` has a timeout; a predicate that never becomes true fails with
  the wait, not a hang.

## Testing the canvas

Cards and the composer are ordinary views, so their text appears in
`app.texts()` and their controls are found by `testID` or label. Pointer
interaction still goes through the canvas: `app.drag("id:flow-canvas", delta)`
moves the pointer, and the `flowZoomProbe`/`flowSelectionProbe` values reflect
the scene; the app chrome has no zoom or selection readout.

For behaviour below the pointer, test the pieces directly:

- `FlowScene` in `flow/canvas/model/scene/scene.test.ts`: viewport reconciliation, pinning,
  change sets, overrides, selection and world-space hit tests; in
  `flow/canvas/model/scene/scene-preview-stacking.test.ts`, the zIndex a marquee's preview ranks.
- `CardGeometry` in `flow/canvas/model/cards/card-geometry.test.ts`: a move wakes only the
  position memo and a resize only the size memo, an unchanged rectangle wakes
  neither, a missing rectangle clears both, and the card-local chrome and
  port points compose back onto the world point they came from.
- `CardContent` in `flow/canvas/model/cards/card-content.test.ts`: a viewport read with the same
  fields wakes nothing, a new title or body wakes only itself, a status wakes
  the status and its label, and a kind wakes the accent and the image check.
- `CanvasController` in `flow/canvas/interaction/canvas-controller.test.ts`: press/drag/resize/
  marquee/pan/connect against a real scene and camera with a recorded host.
- `HoverFlags` in `flow/canvas/interaction/hover-flags.test.ts`: hover and marquee gestures wake
  only the cards whose own flags changed.
- `CanvasCamera` in `flow/canvas/model/camera.test.ts`: pan, zoom-around, fit and centering
  invariants.
- `flow/shared/{equality,shortcuts,result-inputs}.test.ts`: the exact and
  tolerant comparisons (null handling and the 0.01 world-unit epsilon), the
  shortcut key names, and the result DTO factories (shared defaults,
  caller-supplied batch ids, optional asset keys). `keepsWheel` has no unit
  test because it is a deliberate no-op; the three views that pass it as
  `onWheel` (`CanvasContextMenu`, `InlineTextEditor`, `ComposerSheet`) are its
  only wiring.
- `components/canvas/world/connector-layer.ts`: the canvas position/size and
  padded origin mapping for a layer box, including the missing-box and
  no-padding cases, the accessor staying live, and the cubic trace in canvas
  coordinates.
- `flow/shared/async-drain.ts`: a join settles with the active drain, a
  join that needs newer inputs runs exactly one more iteration, a join that
  found the same inputs adds none, and a racing start joins instead of
  reading twice. `flow/document/assets/preview-loader.ts` keeps its existing oracle for
  target equality, empty lists, the one follow-up with newest targets and
  dispose mid-drain.
- `minimapLayout`/`minimapRect`/`minimapViewport`/`unionBounds` and
  `minimapDragCenter` in `flow/minimap/minimap.test.ts`: uniform fitting, the
  content-plus-viewport union (a pulled-away view shrinks the silhouettes),
  the minimum silhouette size, the viewport rectangle clamped into the panel,
  the press-scale drag mapping and a finite empty-document layout.
- `MinimapController` in `flow/minimap/minimap-controller.test.ts`: a press alone
  moves nothing, a drag centers by its pointer delta, and moves without a
  drag (or with a zero scale) do nothing.
- `MinimapLoader` in `flow/document/assets/minimap-loader.test.ts`: one overview read per
  burst of changes, a stale revision dropped with one follow-up, an unchanged
  overview not republished, a read scheduled only for a change that can move
  a silhouette, and a failed read not spinning.
- `composerAnchor` in `flow/composer/placement.test.ts`: placement and camera tracking.
- `inlineBodyBox` in `flow/canvas/model/cards/inline-body.test.ts`: the
  in-place editor's scaled body box.
- `ComposerState` in `flow/composer/composer-state.test.ts`: drafts, reloads and saves.

`App.test.tsx` drives the mounted path headless: toolbar adds and delete,
selection and Shift toggling, zoom/fit, search reveal, and the canvas and card
context menus. `App.pan.test.tsx` covers arrow-key pan; `App.composer.test.tsx`
covers opening, running, editing, removing inputs and switching nodes;
`App.host.test.tsx` repeats the platform-sensitive subset (box selection, real
pointer, title bar, pin, appearance). `App.projects.test.tsx` drives the managed startup: it
creates and opens a project through the dialog, returns to the list (reopening
proves the lease was released), renames, duplicates and deletes through a
row's actions menu, closes a row menu by scrolling, imports a package folder
by path and shows a failed import in its dialog, backs up a project and
restores it over a later rename, dismisses the
dialog with Escape, shows a project held by another window without opening
it, and renames the open project from the canvas (the new title survives the
close and a reopen). It also covers several project windows (focusing an open
one, closing one while another stays), closing a project with `mod+w`,
Settings as its own window, quitting with several projects open, the
Windows/Linux last-window quit and the macOS stay-and-reopen. `App.startup.test.tsx`
covers a clean `lastProject` launch, an unclean run's Continue card,
quitting from that card, and missing or held fallbacks. `pages/projects/projects-home.test.ts` covers the list state with a fake
store: load failure and retry, create, rename, duplicate, delete (including a
stale list read that cannot resurrect the row), import, open refusals and the
open-error copy, the quiet re-read after a failed action, and a deep status
read that runs again when an action supersedes it.
`pages/projects/projects-home-backup.test.ts` covers the backup/restore path
trimming, the empty-path refusal before the store, the restore row update, and
the deep re-read after a failed backup or restore.
`pages/projects/projects-home-foreground.test.ts` covers the foreground
revalidation: a quiet failure keeps the visible list, a successful return
recovers a failed load, and a return during an in-flight load is ignored.
`pages/projects/projects-home-rename-active.test.ts` covers the live rename's
active-project title state.
`components/app/TitleBar.test.tsx` proves the bar follows its title accessor,
and `App.host.test.tsx` repeats the managed open rename on the real host and
asserts the title bar's text, so the shell's rename wiring is covered too. The
host file also proves the bar's controls keep no highlight a press's focus
gave them and show the keyboard's focus (`focus-visible:`), and that the `⋯`
ends where the system caption buttons begin; the press and caption ones are
gated to a real host, whose presses take the focus and which draws the
screenshot that tells it from a headless run. The same host gate covers the
project dialog whose `autoFocus` field takes the keyboard as it opens; the
headless `App.projects.test.tsx` proves that Return on the delete
confirmation presses Cancel.
`pages/projects/project-action-run.test.ts` pins the dismissed-dialog rule
(no write starts, no result applies, a late failure reaches the list).
`ProjectsPage.test.tsx` mounts the page over a fixed damaged package through a
test-support entry (the test host cannot seed one) and checks that its menu
hides rename, duplicate and backup but keeps restore and delete, and that the
confirmation names the package; a second
test-support entry proves that a foreground return and a system wake each run
a quiet list read.
`App.host.test.tsx` repeats the subset
whose subject is the platform itself (window, real input, rendering, desktop
APIs). `bun run test:host` runs every `*.host.test.tsx`; besides `App.host`,
`Smoke100k.host.test.tsx` is the only other host file, and it returns
immediately unless `FLOW_DB_PATH` names the 100k bench package. The camera
probe is the easiest observable: `percentOf(app)` reads `id:zoom-probe`, which
`FlowPage` mounts when `host.params.flowZoomProbe` is set.

## Rules

- One behaviour per test; the name says what the user does ("clears the
  selection with Escape"), not which function runs.
- A test whose subject is the real platform (window, native input, rendering,
  desktop APIs) goes in a `*.host.test.tsx` file and therefore also runs under
  `bun run test:host`; everything else stays headless-only. `bun run test`
  still runs both, so logic regressions fail without a host.
- An app test that needs the project list passes `host.params.projectsRoot`
  (and a fixed root under `.nsh`, cleaned through the store as
  `App.projects.test.tsx` does); one that needs the legacy single-document
  canvas passes `host.params.databasePath`, as the host test's helper does.
  Without either, a real host with a data directory starts on the project
  list, and a headless run has no data directory and keeps the in-memory
  canvas.
- App tests use `app.waitUntil`, never a sleep; no retries, no shared mutable
  state between tests. A real timer is allowed only where the behavior is
  timer-based, with a comment and reviewer approval.
- Assert on outcomes (text, selection, position), not internal call counts,
  unless you are testing the controller or scene directly.
- A bug fix comes with a test that fails before it and passes after.
- Do not add `any` to make a test compile; build a typed stand-in and cast
  through `unknown` where a full platform object cannot exist.
- Test-only helpers live in `src/test-support/` or an area's `test/` folder;
  `test-support-in-production` fails if production code imports them.

## Coverage expectations

- `flow/canvas/model/scene/scene.ts`: a snapshot prunes and pins, change sets apply, overrides
  win until committed, selection ignores unknown ids, ports/edges hit test in
  world coordinates, a connector keeps the ports the read carried when its
  far card left the scene or both cards did, a selected card pinned through
  a read that reports neither end keeps its connectors, an edge with no
  ports and no cards is dropped, and previews only include visible cards.
- `flow/canvas/model/cards/card-geometry.ts`: a drag override or command move wakes only the
  moved card's position memo, a resize wakes only its size memo, a viewport
  read that leaves a card where it was wakes neither, and the chrome and port
  helpers work in card-local points.
- `flow/canvas/model/cards/card-content.ts`: the same through every card text: a viewport read
  that carries a card's fields unchanged wakes no value, and each value
  wakes only what reads it.
- `flow/canvas/model/camera.ts`: pan/zoom/fit invariants (the point under the cursor stays
  put, content stays centered), centering a world point, wheel notch factors
  and their conversion from wheel deltas, clamping and the view signal. The
  wheel has no test driver; its delta-to-notch and notch-to-factor math is
  unit-tested.
- `flow/minimap/minimap.ts` and `flow/document/assets/minimap-loader.ts`: the document-to-panel
  mapping, press-to-world round trip, the debounced overview read and its
  revision guard. The overview query itself is covered in Rust: every card
  with its geometry and bounds, the 400-card cap on a larger document, a
  sample that is neither the first inserted nor the top stacked cards, and an
  empty document.
- `flow/canvas/geometry/selection.ts`: handle placement and reach, normalized rectangles,
  touching-edge intersections, and resizing that keeps the opposite edge fixed
  and never goes below the minimum.
- `flow/projects/project-list.ts`: the frozen recency/updated/title ordering, trimmed case-insensitive title filtering, and distinct open-here/open-elsewhere copy; `project-session.ts`: open passes the lease path and `seedDemo: false`, a failed open releases the lease, shutdown precedes release, and a failed close releases the lease only when the worker acknowledged it.
- `flow/composer/placement.ts`: placement directly under the card, no viewport clamping
  and camera pan/zoom.
- `flow/canvas/interaction/canvas-controller.ts`: card press and drag commit, cancel, Shift
  toggle, marquee (a single-card box leaving a normal selection), hand pan,
  resize, new connections and reconnects.
- `flow/canvas/interaction/frame-connection.test.ts`: a multi-card frame's typed group ports
  (their ordering, capacity state and mixed-kind union), the per-card ports
  it keeps usable, the nearer port winning where a group port's reach
  overlaps a card's, a still press that writes nothing, and the group
  connections pulled from either side.
- `flow/canvas/interaction/right-gesture.ts`: the right-drag threshold and pan, the still press
  a release opens its menu for, and the refusal while another gesture owns
  the canvas.
- `flow/canvas/interaction/context-menu.ts`: menu placement at the press and its clamping at the
  stage edges, a press that opens its menu only on release, a drag that leaves
  none, the move fallback for a release the host did not report, re-anchoring
  an open menu, a press on a card's body, title row or port targeting that
  card's own menu, and the selection a menu opening makes (keeping a multiple
  selection, and never following a right drag). The menu's items, their
  actions and Escape path are app tests, as are its dismissal when the camera
  moves or the card moves or leaves the scene, and the composer staying
  closed when a right click selects a card.
- `pages/flow/workspace/page-chrome.ts`: the handlers the page root binds — the secondary
  press, move and release forwarded to the menu controller (a fake in the unit
  test) and the wheel zoom about the pointer, including a wheel that moves no
  notch and a wheel reported in lines. The wheel has no test driver, so the
  test drives the handlers directly rather than through the view tree.
- `flow/composer/composer-state.ts`: draft loading, same-node sync, reset, count
  clamping and saving settings/body.
- `flow/canvas/geometry/grid.ts`: the tile count covers the stage at every wrapped camera
  offset, including a 4K width, and an invalid tile side falls back to one.
- `pages/flow/FlowPage.tsx` and its `workspace/` modules: through
  `App.test.tsx` for interaction flows; the page keeps the owner scope, so its
  workspace/action/effect closures are not unit-tested directly. Composer
  selection, runs, input removal, body edits and switching nodes are app
  tests. The menu-dismissal effects are the exception and have their own unit
  test (`workspace/flow-effects.test.ts`), because they are driven by scene
  and camera changes rather than a pointer.
- `components/composer/{ComposerSheet,ComposerAttachments,ComposerFooter,
  ImageComposer,TextComposer}.tsx`: through `App.test.tsx` and
  `App.composer.test.tsx`, where their controls must re-read session signals
  inside JSX (components run once). The composer tests cover both variants on
  the shared sheet (the same shell testIDs, the text-only counter, the
  image-only settings) as well as each control.
- `components/search/SearchPalette.tsx`: through `App.test.tsx` — opening by shortcut
  and button, typing, choosing a result by click or Enter, Escape and the
  selection that follows a hit; the host search test presses a filter. The
  tests find the search field by its label (`label:Search cards`), because
  NSH's `Command` names no test id for it. Kind
  filtering itself is asserted through the Rust search tests; the highlighted
  row and the arrow keys belong to the `Command` and are not asserted through
  the native view tree. The real-host 100k smoke exercises the camera reveal and records
  trace/fps evidence.
- `flow/nodes/node-kinds.ts` and `flow/canvas/geometry/connection.ts`: direct unit tests for settings
  parsing/clamping, connection rules, port points, sampled curves and hit
  distances.
- `flow/shared/geometry.ts`: direct unit tests for point containment, the
  touching-edge overlap rule with its margin, and the union box.
- `components/primitives/icon-shape.ts`: direct unit tests for Lucide node
  conversion — paths, circles, ellipses, rects with corner radii, lines,
  polylines/polygons and malformed values.
- `flow/document/session/node-session.ts`, `flow/document/commands/node-commands.ts`, `flow/document/session/inline-editor.ts`
  and `flow/execution/`: `node-session-{run,commands,inputs,composer}.native.test.ts`
  drive the real Rust document through a mock picker and the mock providers:
  runs and stale propagation (`run`), manual text and copying/deleting a node
  including drafts (`commands`), uploads and input ordering (`inputs`), and
  closing on removal (`composer`). The inline
  editor's own lifecycle lives in `node-session-inline.native.test.ts`:
  saving a draft once, an external body change closing the draft, a failed
  write keeping it, and a late write not closing a reopened editor. Provider
  output goes through the immutable batch/asset path, not a fake.
- `store.ts`: readers and actions directly in `store.test.ts`, and their page
  wiring through `App.test.tsx`; the signals stay private by design.
- `lint/boundaries.js`: `lint/boundaries.test.js` covers layer classification,
  bare-directory targets, upward reports and the fail-closed `unknown` report.
  Extend it when adding a directory or layer.
