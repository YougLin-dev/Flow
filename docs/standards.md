# Flow Engineering Standard

**Status.** Normative for every change in this repository, human or AI.
**Precedence.** Committed configuration is enforcement truth: `vite.config.ts`,
`src/tsconfig.json`, the root `tsconfig.json`, `lint/boundaries.js`,
`src/nsh.json` and `bun.lock`. If this document and an enforced rule disagree,
the rule wins; fix this document in the same change. Never weaken a rule
silently.
**Language.** MUST and MUST NOT are mandatory; SHOULD is the expected default
unless the PR states a reason and a reviewer accepts it; MAY is optional.
**Enforcement tags.** **Lint** = Oxlint rules in `vite.config.ts` run by
`bun run check`; **Type** = `nsh check src` and the `typeCheck` step;
**Lint test** = `bun run test:lint` (inside `bun run check`); **Test** =
`bun run test` (`nsh test src`); **Host** = `bun run test:host`;
**Review** = the checklist in section 11; **Manual** = light/dark, screen
reader, profiling or target-OS evidence; **CI** = the workflows. A rule claimed
as automated MUST have a fixture or test proving it can fail; for the boundary
plugin that is `lint/boundaries.test.js`. A check that cannot fail is a bug,
not enforcement.

## 1. Purpose, scope and normative language

This standard defines how Flow is extended without eroding its architecture.
Flow is an NSH TSX application whose canvas is a native view tree, backed by a
Rust document core. Its correctness depends on three things a generic style
guide cannot protect: the one-way module graph, NSH's once-run components and
native views, and the split between the headless scene model and the views
that render it.

**Scope.** Every file under `src/` (the NSH app root), plus repository tooling:
`vite.config.ts`, both tsconfigs, `lint/boundaries.js`, `lint/boundaries.test.js`,
`scripts/`, `.github/`, `package.json`, `bun.lock`, `src/nsh.json` and `docs/`.
Feature specifications, copy and roadmap are out of scope.

**The gate.** A change is verified only by `bun run check` (which runs
`nsh check src && vp check --deny-warnings && bun run test:lint && bun run
check:rust`) and `bun run test`. Warnings fail the gate. `bun run test:host`
adds real desktop input and window evidence; `bun run test:bench` runs the
ignored 100k SQLite/search benchmark; `bun run package` adds installer evidence
on the target OS. These commands are the contract, not suggestions. Exception
handling is defined in section 12.

Existing documents stay authoritative for their details:
[architecture](architecture.md), [conventions](conventions.md),
[testing](testing.md) and [packaging](packaging.md). This standard states the
rules those documents explain and resolves their conflicts.

## 2. Core principles

1. `src/` is the NSH application root. Every NSH command targets it.
2. Dependencies flow down. Every piece of state has one narrow owner.
3. An NSH component body runs once. Only bindings re-run; there is no
   re-render and no virtual DOM.
4. Derive values; never mirror them. An effect that writes the signal it reads
   is a bug.
5. The canvas is the view tree. `FlowScene` owns the visible model,
   `CanvasController` owns pointer gestures, and components render the scene;
   no second retained scene or drawing surface exists.
6. Types are proofs at boundaries. `any`, `as` narrowing and `!` replace proof
   with belief and are not allowed in app code.
7. Semantic design tokens and programmatic accessibility are correctness
   requirements, not polish.
8. Test at the lowest layer that can catch the bug. The gate plus the evidence
   for that layer is the definition of done.

## 3. Architecture and dependency rules

### 3.1 App root and NSH configuration

`src/nsh.json`, `src/theme.json`, `src/App.tsx`, `src/assets/` and every app
module MUST stay under `src/`. Every NSH command MUST pass `src` (`nsh run src`,
`nsh build src`, `nsh test src`, `nsh check src`, `nsh package --target <os>
src`). `src/tsconfig.json` MUST extend `./.nsh/tsconfig.json`; the root
`tsconfig.json` MUST extend `./src/tsconfig.json`. Generated `src/.nsh/` and
root `.nsh/out` MUST NOT be edited or committed. Asset and theme paths in
`src/nsh.json` are relative to the app root. (Lint, Type, CI, Review)

### 3.2 The layer graph

`boundaries/no-upward-import` in `lint/boundaries.js` enforces this table for
relative imports. Tests are exempt because they may reach into any layer.

| Layer        | Path                                                                              | MAY import                                    |
| ------------ | --------------------------------------------------------------------------------- | --------------------------------------------- |
| Shell        | `src/App.tsx`                                                                     | pages, components, store, foundations, assets |
| Page         | `src/pages/**`                                                                    | pages, components, store, foundations, assets |
| Component    | `src/components/**`                                                               | components, foundations, assets               |
| Store        | `src/store.ts`                                                                    | store, foundations, assets                    |
| Foundation   | `src/flow/`, `src/native/`                                                        | foundations, assets                           |
| Test         | `src/test-support/`, `**/test/`, `src/flow/document/test/node-session-harness.ts` | every layer; production MUST NOT import it    |
| Asset        | `src/assets/**`                                                                   | nothing                                       |
| Unclassified | any other `src/` module                                                           | nothing until classified                      |

Components, the store and foundations MUST NOT import a page or `src/App.tsx`.
Foundations MUST NOT import the store. Cycles are forbidden. A page MAY import
another page's public module, but MUST NOT reach into another page's private
state or internals; mutable state shared across pages goes through
`src/store.ts`.

Inside each layer, code is grouped into **areas** with one facade
(`flow/canvas`, `flow/document`, `components/canvas`,
`components/composer`); an area is split into the reserved segments
`geometry/`, `model/`, `interaction/` and `test/`, or into part folders
named after what they draw or do. Every area MUST appear in
[`lint/structure-map.js`](../lint/structure-map.js) and
[`docs/code-map.md`](code-map.md); cross-area imports MUST use the facade,
except the same-feature deep import (`components/canvas` ↔ `flow/canvas`)
and the `pages/flow` / `pages/projects` composition roots. A new directory or facade MUST extend
`lint/boundaries.test.js` with both a file and a bare-directory spelling
plus an allowed and a disallowed direction; an unexplained `other`
classification is a review failure. (Lint, Lint test, Review)

`src/native/` is a Rust foundation, not a second app layer. Only
`flow/document` and `flow/projects` may call `@flow/native` at runtime;
outside them, TSX MUST import the generated native types through
`flow/shared/native-types.ts`.
Rust code owns SQLite, FTS5, RTree, undo history and asset metadata, and
MUST NOT import TSX or the canvas. No TSX module may open SQLite or write
SQL. Database calls cross the boundary in batches, not per node or per
frame. (Review; `boundaries/native-outside-seam`.)

Ordinary database work uses SeaORM entities and SeaQuery in `src/native/`;
handwritten SQL is limited to the frozen DDL in `schema/v1.sql`, the
open/reset statements in `schema/v1.rs` and `schema/reset.rs`, the FTS5/RTree
virtual-table adapters (the production `search.rs`, `edge_index.rs`),
`schema/maintenance.rs` index repair, the connection and integrity PRAGMAs in
`db/worker.rs` and `db/verify.rs`, and the package lifecycle statements in
`schema/package.rs` (checkpoint, snapshot, identity rekey). Do not build query strings by interpolating values, and do not add a second database driver or
ORM. (Review)

### 3.3 Facades and internals

Every **area** keeps one `index.ts` facade; consumers in another area import
the facade, while the internal modules import each other directly. The rule
keeps a replaceable seam and an acyclic graph. It is not a licence to flatten
the layer: `flow/` and `components/` are namespaces of areas, not one
directory of modules. Deep imports from another area, and new modules at
those roots, are structure violations the gate rejects.
(Review; `boundaries/deep-cross-feature`, `scripts/structure.mjs`.)

### 3.4 Import safety and ownership

A module MUST be import-safe: top-level code may declare types, constants and
pure functions only. The only permitted import-time effect is `mount(App)` in
`src/App.tsx`. Timers, frames, listeners, key bindings and subscriptions MUST
be created by the component, page or store action that owns them. (Review)

## 4. Module and public-API design

**Placement.** Every app module belongs to one layer and one area; the area
map and allowed imports are in [`docs/code-map.md`](code-map.md). New modules
MUST NOT sit at the `components/`, `flow/` or `pages/` root; within an area
use the reserved segments (`geometry/`, `model/`, `interaction/`, `test/`) or
a part folder named after its job. A component becomes a folder when it has
two independently useful parts or grows past about 300 code lines. `utils/`,
`helpers/`, `common/`, `misc/`, `data/` and `types/` are forbidden.
(`scripts/structure.mjs`, review.)

- One job per module, named after it. Components are PascalCase `.tsx`, one
  component per file, named after the export. Modules and directories are
  kebab-case. Tests are `<subject>.test.ts(x)` beside the subject. (Lint for
  names; Review for placement)
- `max-lines` caps a module at 500 code lines, excluding blanks and comments.
  It is a prompt to find a seam, never a target. Avoid `utils.ts` grab bags.
  (Lint)
- Exports MUST be named. Default exports are allowed only in
  `vite.config.ts`, `scripts/**` and `lint/**`, as configured. App modules
  MUST NOT default-export. (Lint)
- Object shapes MUST use `interface`, including every exported
  `<Name>Props`; unions, tuples, mapped and conditional types MUST use `type`.
  Props interfaces MUST document non-obvious fields. (Lint, Type, Review)
- Exported functions SHOULD declare their return type when it is not obvious;
  async exports MUST declare `Promise<T>`. Parameters at an export boundary
  MUST be typed. (Review, Type for the resulting contract)
- The public surface is deliberately small: component props, store readers and
  actions and documented foundation modules. Everything else is internal.
  Exported names and signatures SHOULD evolve additively; a breaking rename
  MUST update every call site, test and doc in the same change. (Review)
- Data is immutable by default. Fields the owner does not mutate SHOULD be
  `readonly`; exported constant tables SHOULD be `readonly` or `as const`. A
  function MUST NOT mutate a parameter, prop or imported object unless its
  name and contract say it mutates. Mutable `let` state may exist only inside
  its owner. (Type, Review)
- Comments explain why (a platform quirk, an invariant, a workaround), not
  what the next line does. No commented-out code. (Review)

## 5. TypeScript and error handling

- Code MUST compile under the committed flags: `strict`,
  `verbatimModuleSyntax`, `exactOptionalPropertyTypes`, `noImplicitReturns`,
  `noUnusedLocals`, `noUnusedParameters`, `noImplicitOverride` and
  `noFallthroughCasesInSwitch`. A contributor MUST NOT weaken a flag.
  `@ts-ignore` is forbidden. `@ts-expect-error` is allowed only with the
  upstream issue and a removal condition on the same line. (Type)
- `any` MUST NOT appear in app code or tests, explicitly or through an unsafe
  flow. `typescript/no-explicit-any` and all `typescript/no-unsafe-*` rules
  are errors. Values from NSH, `JSON.parse` or any untyped source MUST enter
  as `unknown` and be narrowed with `typeof`, `in`, `instanceof`, `isRecord`
  or a validating type predicate before use. (Lint, Type, Review)
- `as` MUST NOT replace a guard in app code and `!` MUST NOT be used.
  Exceptions are narrow: tests may cast through `unknown` to build a typed
  stand-in for a platform object, and a documented platform boundary may cast
  after a guard and with
  a comment naming the invariant. Any remaining cast is a review item. (Lint
  `no-unsafe-type-assertion` and `no-non-null-assertion`; tests disable only
  the former.)
- A switch over a closed union (`ResizeHandle`, operation kinds, path rules, drag
  modes, future routes) MUST handle every member or end with a `default` that
  throws an `Error` naming the unexpected value. A normal fallback is
  forbidden because it hides a new member. (Lint, Type, Review)
- Type-only imports MUST use `import type` or `import { type X }`. With
  `exactOptionalPropertyTypes`, optional props MUST be passed conditionally,
  not assigned `undefined`. (Type, Lint)
- Every promise MUST be awaited, returned, or have both handlers. No floating
  promise, no async function in a `void` position, no `await` on a
  non-thenable. Use `try/catch` with a `catch` variable of type `unknown`, or
  return the rejection. A bare empty catch is forbidden; a catch that
  deliberately skips an unsupported platform call MUST say so in a comment and
  belongs only at a documented platform boundary. Throw `Error`
  objects; unsupported async platform operations MUST return
  `Promise.reject(new Error(...))`, not throw synchronously. (Lint for empty
  blocks, Review for deliberate skips.)

## 6. State, reactivity, UI and accessibility

### 6.1 State has one narrow owner

| Owner                                | Owns                                                                                   |
| ------------------------------------ | -------------------------------------------------------------------------------------- |
| `src/store.ts`                       | app settings, the last session, which windows are open, quitting and project shutdowns |
| App root (`src/App.tsx`)             | the projects home (catalogue store and list) and the window declarations               |
| Project window (`ProjectWindow`)     | its `ProjectStore`/lease, `FlowPage` and the save/close interception                   |
| Page (`src/pages/flow/FlowPage.tsx`) | `FlowScene`, `CanvasCamera`, `CanvasController`, stage size, composer and session      |
| TitleBar (per window)                | that window's pin                                                                      |
| Component                            | transient press, hover, cursor and pinch state it renders                              |
| Future routing (`NavStack`)          | stable route identity and the data the page needs; not used yet                        |

Every signal in `src/store.ts` MUST stay module-private. The module MUST export
readers (`appSettings()`, `appSession()`, `openProjectWindows()`,
`projectsWindowOpen()`, `settingsWindowOpen()`, `isQuitting()`) and actions
(`setAppSettings`, `openProjectWindow`, `closeProjectWindow`,
`shutdownAllProjects`, …), never a signal, setter or mutable object. Actions
MUST enforce their invariants: closing the last project opens Projects unless
the app is quitting; an already open project is focused, not opened twice. A
reader MUST read the signal when called, not capture it at module load. The
store MUST NOT hold per-window document state such as a lease, camera or
scene. Its registry carries what a window needs to be opened (the catalogue
store handle the app root opened asynchronously) and the shutdown callback the
quit coordinator calls; neither is document state, and both die with the
window. A page MUST NOT keep a private copy of store state. Components MUST take values and
intent callbacks as props and MUST NOT import the store. A controlled
component keeps no private copy: it receives the current value plus a change
callback, and the owner applies the change so the next value matches what the
control reported. Use one `batch` only when several writes form one invariant;
`batch` is not a performance ritual. A viewport snapshot, a change set, one
gesture step and one pointer event are each one invariant, which `FlowScene`'s
commands and `CanvasController`'s entry points therefore batch; a method that
writes a single signal stays unbatched. (Review; boundary lint for component and
foundation imports; `store.test.ts` and `App.test.tsx` for behavior. No lint
checks signal privacy.)

### 6.2 Reactivity

A component body MUST be one-time setup. Props and signals MUST be read where
they are used (`props.title`, `appSettings()`), never destructured or cached in
the body unless a one-time read is intended. Conditional bindings (`&&`,
ternary) are fine; reactive lists SHOULD use `<Each>` and reactive conditionals
MAY use `<If>` or function children. Static `.map` over a constant array is
fine. Event handlers are installed once and MUST read the current value when
invoked. Async work MUST read signals synchronously before the first `await`;
reads after `await` or in timers are not tracked. Values derivable from other
state MUST use `computed` (or a cheap closure), not a second signal written by
an effect. Canvas-wide state MAY keep a keyed per-id mirror
(`flow/shared/keyed-flags.ts`) for view bindings; the mirror MUST be written in the
same method and `batch` as the source signal, NEVER from an effect. An effect
MUST synchronize an external system (theme repaint, window level) and MUST NOT
write a signal it also reads.
User intent belongs in the handler or keymap action that received it. NSH does
not accept signal writes from inside the canvas draw/layout computation;
publish from a layout event, an action or after the frame, as `FlowPage` does
in `onSize` and for the camera-scale store the zoom probe reads. (Review; behavior tests expose stale
snapshots. No lint sees destructuring, mirroring or effects.)

### 6.3 UI, design tokens and accessibility

Colors, radii, spacing, typography and shadows MUST come from semantic tokens
in `src/theme.json` via `token()` or token classes such as `bg-card`,
`text-muted-foreground`, `border-border` and `rounded-(--radius)`. App code
MUST NOT contain raw hex, `rgb()`/`rgba()`/`hsl()` or palette classes. When a
role is missing, add a semantic token with both light and dark values. Token
classes adapt automatically, so `dark:` MUST NOT be used for token colors; use
`hover:`, `active:`, `focus:` / `focus-visible:`, `selected:` and `disabled:`
or component state props. Exceptions: `src/theme.json` itself and test fixtures. A new or changed
token pair MUST
be checked as an actual foreground/background pair: 4.5:1 for normal text,
3:1 for large text, UI boundaries, focus and state indicators. Do not assume a
token is accessible in every pairing. Raw point values are allowed only for
audited platform chrome geometry or canvas coordinates, with a comment.
(Review, Manual light/dark; no lint rule covers raw colors.)

Every interactive element MUST expose a programmatic name, role and state.
Prefer `nsh/base` controls (`Button`, `Checkbox`, and the like) over a
pressable `View`; an icon-only control MUST set `accessibilityLabel`, and a
`testID` is not a name. Expose selection with `selected`, disabled with
`disabled`, and never with color alone. The canvas MUST have a label;
selection count and zoom MUST be mirrored in accessible text whenever their
chrome is shown. Every chrome action MUST
be keyboard operable except a
documented path-dependent exception. Keyboard-operable views MUST have a
visible `focus-visible:` style: a press gives its control the keyboard focus
on a desktop, and that focus MUST NOT leave a highlight behind, as the
system's caption buttons keep none. Canvas direct manipulation is the documented
exception: selecting, moving and resizing cards is a pointer gesture. Every
edit reachable that way also has a native path: selecting a card opens the
composer, whose controls are ordinary NSH controls with names, focus and
keyboard operation, and Escape dismisses the top layer. A drag- or pinch-only non-canvas
operation MUST have a single-pointer, non-drag alternative; new camera
animation MUST honor `reduceMotion()`. Small icon targets SHOULD use
`hitSlop` to reach roughly 44 by 44 points. Contrast is 4.5:1 for normal text
and 3:1 for large text, interactive control boundaries, focus and state
indicators; decorative card and section borders are exempt. (Review, Manual
host screen-reader pass; `App.test.tsx` uses `id:` and `label:` selectors.)

## 7. The native canvas

Paths below are the current area homes; the area map is in
[code-map](code-map.md).

### 7.1 Scene, views and camera

`src/flow/canvas/model/scene/scene.ts` is the only scene model. It holds the nodes and edges of
the current viewport snapshot, the selection, transient gesture geometry,
previews and the connection preview; it owns no views. `FlowScene` MUST
reconcile the snapshot from `document.scene(rect, margin, maxCards)` via
`apply(snapshot, { maxCards })`, keep the card budget, throttled reads and
selected-card pinning, and MUST NOT
instantiate the whole document. (Test, Review)

`components/canvas/FlowCanvas.tsx` renders one world view whose transform is the
camera's `translate(x, y) scale(s)` with origin `0 0`; cards and connectors
position themselves in world coordinates inside it. The dot grid and the
selection overlay are screen-space siblings. Do not cache a card's screen
rectangle in a view, run a second layout pass, or build a parallel scene:
`CanvasCamera.toWorld`/`toScreen` is the one mapping. Moving the camera MUST
change the view transform, not the cards. (Test, Review)

The camera MUST store logical `x`, `y` and `scale` and rebuild its transform
from those values; it MUST NOT compose deltas onto a previous transform. Keep
world, screen/points and view-local space explicit, converting only through
the camera. A card's persisted bounds are an axis-aligned world rectangle;
selection handles, marquee boxes and the composer are screen-space geometry.
(Review)

### 7.2 Hit testing and pointer input

Hit tests MUST answer from the scene model, never from pixel sampling:
`nodeAt` returns the topmost card by `z` (ties to the last), `portAt` the
topmost typed port under a point within a side or type filter (a covering card
hides a lower card's port), and `edgeAt` the connector
within the edge hit distance. A miss returns `null`. A selected card that
leaves the viewport stays in the scene, with its port buttons and connectors,
while pinned. (Test)

`CanvasController` is the one pointer router: it selects and toggles cards,
drags, resizes from a handle, box-selects, pans with a secondary-button drag,
and drives the port/edge gestures. The page MUST NOT add a second press path; new canvas
interaction belongs in the controller and its pure geometry modules in
`flow/canvas/geometry/`. A press that starts an edge gesture MUST be
consumed before card selection. (Test, Review)

The minimap panel is a control overlay, not the canvas surface: its drag is
routed by `flow/minimap/minimap-controller.ts` with its pure mapping in
`flow/minimap/minimap.ts`, and it never starts a canvas gesture or writes the
document.

Direct manipulation is the documented pointer exception: selecting, moving
and resizing cards is a gesture. Every edit reachable that way MUST also have
the native composer path. A drag MUST set transient overrides and write the
document once on release (`setNodeBounds`); a cancelled gesture MUST drop the
overrides without a write. Touch is one finger for the active gesture and two
fingers for pinch-zoom/pan; trailing mouse events after touches MUST be
ignored. Hover MUST NOT change the selection. (Test, Host for real pointers)

### 7.3 Resources and lifecycle

Every disposable object the page creates — the viewport refresh (which also
disposes the camera), preview loader, minimap loader and drag controller,
runner, assets and document —
MUST be disposed by the page's `cleanup` (through the workspace's `dispose`),
exactly once, in dependency order. The scene and controller hold no long-lived
resource. Key bindings MUST be
owned by the page's scope (declared in `pages/flow/workspace/bindings.ts` and bound by the
page) or by the mounted palette's `Command`, and every command
MUST exist once. A component ref that the app holds MUST be dropped when its
component unmounts: NSH keeps that component's key bindings in the keymap
until the ref is garbage collected. Async work MUST drop its result after
disposal. Tests that
construct a scene, camera or controller MUST keep them local to the test.

### 7.4 Geometry and numeric robustness

Coordinates MUST be finite before they reach layout or the camera; reject
non-finite values at the boundary. A zoom factor MUST be positive and finite,
and `zoomAround` MUST clamp the result to `MIN_SCALE`/`MAX_SCALE`. A fit MUST
center finite content without dividing by zero for an empty document.
Rectangles MAY compare approximately (a drag is committed only when it moved
more than a sub-point), and a resize MUST never produce a size below the
minimum. The composer MUST stay anchored below its card and the inline editor
inside the card body; both may extend past the stage rather than move away
from the card they belong to, and the card's own placement keeps them near
the stage in normal use. Geometry MUST NOT be coerced with
truthiness such as `Number(x) || 0`; use `Number.isFinite`. (Test, Review)

Distances used by hit tests are world distances (ports, edge proximity) while
selection handles and the marquee are measured in screen points; do not mix
them. Dot spacing is constant in screen space, so the grid stays legible at
every zoom. Text inside the world view scales with the camera; controls that
must stay readable (the composer, chrome) live outside it.

## 8. Async, lifecycle, performance and security

### 8.1 Async and lifecycle

Signal reads needed by async work MUST happen synchronously before the work
starts. Stale results MUST be dropped by revision or identity. Errors MUST
surface in the UI where the owner can act; log-only feedback is not handling.
An effect MAY return its cleanup; otherwise use `cleanup(fn)`. NSH has no
`onMount`; do not write one. Cleanup MUST be idempotent. Store-started one-shot
work is allowed only when explicit and documented. (Review, Type, Test)

### 8.2 Performance

The canvas renders only the cards in the viewport snapshot; per-frame work
MUST be proportional to visible cards, not the document. App code MUST NOT
rebuild the scene, traverse the whole document, or write a signal every frame.
A gesture updates transient overrides; the document write happens once on
release, and viewport reads stay throttled. Avoid allocating in pointer move
handlers beyond the override map, and never add a second render or layout
loop. Frame budgets (about 10 ms of app work and 16.7 ms per frame at 60 Hz,
50 ms input-to-feedback) are SHOULD targets [measured manually on the reference host](testing.md#measuring-performance);
they MUST NOT be asserted in CI without a stable benchmark. (Review,
Manual profiling; the `perf` lint category is only a warning.)

### 8.3 Security and the sandbox

`src/nsh.json` MUST keep the `capabilities` key; its presence is what switches
the app to allow-list mode. `capabilities.network.hosts` MUST stay empty unless
a real integration needs a host. Adding a host MUST be a reviewed change with
an ADR, using the exact host; a wildcard MUST NOT be used. Bundled files MUST
use imported assets or `asset:` URIs. Even though NSH enforces the sandbox in
Rust, app code MUST validate a document-supplied URL (HTTPS scheme, expected
host) before `fetch`, `Image.getSize` or `loadContent`. `eval`, `new Function`,
`vm` and dynamic `import()` of user-controlled strings MUST NOT be used.
Untrusted JSON MUST be size-limited, parsed with `JSON.parse`, schema-validated
for required and additional properties, nested types and array lengths, and
rejected on failure; numbers MUST be finite and bounded before geometry or
image use. Clipboard, drop, picker, query strings and file names are untrusted.
(Review; NSH build/package validation when run.)

### 8.4 Dependencies, CI and release

Dependencies MUST be declared in `package.json`, pinned exactly (no `^` or
`~`), resolved by the committed `bun.lock`, and installed in CI with
`bun install --frozen-lockfile`. Rust dependencies MUST be declared in
`src/native/Cargo.toml`, resolved by the committed `src/native/Cargo.lock`, and
covered by the same ADR rule for a new runtime dependency. `packageManager`
MUST name an exact Bun version and `engines` the supported minimum. A new
runtime dependency MUST have an ADR covering need, license, maintenance,
runtime and bundle cost, and why an existing package is
insufficient. Lifecycle scripts and `trustedDependencies` require review.
Removing a package MUST remove its imports, types, tests and docs. `bun audit
--audit-level=high` SHOULD run before a release. (CI, Review)

Workflows MUST declare `permissions: contents: read` and elevate per job only.
Secret-bearing actions SHOULD be pinned to a full commit SHA. Secrets MUST be
available only to the release job through `env:` and MUST NOT be interpolated
into `run:` or exposed to fork code. Installer scripts SHOULD be vendored or
checksum-verified instead of piping a mutable remote script to a shell; the NSH
CLI MUST be pinned in CI to a release that satisfies `src/nsh.json`'s `"nsh"`
requirement, and `src/native/Cargo.toml` MUST pin the matching `nsh-core`
release from crates.io. The CLI is installed from the pinned release's own
installer, which checks the downloaded archive's SHA-256. The
release workflow MUST run
`bun run check` and `bun run test` before `bun run package`, and the release
tag MUST equal `version` in `src/nsh.json` (the workflow checks this). `build`
increments per release; `id` never changes. Installers SHOULD be
signed/notarized and checksummed before public distribution, as described in
[packaging](packaging.md). (CI, Review)

No `console.log`, `debugger`, scratch file, probe test, commented-out code or
unreviewed suppression may remain in `src/`. `console.error` is allowed for a
failure that is surfaced to the user; `scripts/**` may log progress. Declared
probes are the one exception: they live only in `components/probes/`, are
mounted behind `host.params`, and carry no production logic. (Lint, Review)

## 9. Testing and verification

| Level     | Files                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | Proves                                                                                                                    |
| --------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| Unit      | `src/flow/canvas/model/camera.test.ts`, `src/flow/canvas/model/scene/scene.test.ts`, `src/flow/canvas/geometry/selection.test.ts`, `src/flow/composer/placement.test.ts`, `src/flow/canvas/interaction/canvas-controller.test.ts`, `src/flow/composer/composer-state.test.ts`, `src/flow/canvas/geometry/grid.test.ts`, `src/flow/canvas/geometry/connection.test.ts`, `src/flow/canvas/geometry/preview-grid.test.ts`, `src/flow/document/lifecycle/seed.test.ts`, `src/flow/document/lifecycle/database-path.test.ts`, `src/flow/nodes/node-kinds.test.ts`, `src/store.test.ts` | Pure logic, the scene model, gestures, placement, drafts, grid and preview coverage, data and store behavior              |
| Native    | `src/native.test.ts`, `src/flow/document/session/node-session-*.native.test.ts`, `src/flow/document/session/node-session-inline.native.test.ts`, `src/flow/projects/project-store.native.test.ts`, Rust tests in `src/native/src/db/tests/` (the 100k fixture in `db/tests/benchmark.rs`), `src/native/src/search.rs`, `viewport.rs`, `schema/v1/tests/`, `schema/package.rs` and the `project/` modules                                                                                                                                                                          | SeaORM persistence, FTS5/RTree plans, commands, history, search, package snapshots/rekeying and the managed project store |
| Lint rule | `lint/boundaries.test.js`, `scripts/structure.test.mjs`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | Layer/area classification, rule reports, fs resolution, roots, facades and budgets                                        |
| App       | `src/App.test.tsx`, `src/App.projects.test.tsx`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | The mounted app headless: text, presses, drags, keyboard, composer and inputs                                             |
| Host      | `src/App.host.test.tsx`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | The mounted app on the real window: rendering, native input, title bar, pinning and appearance repaint                    |

Tests under `src/` MUST sit beside the subject, import from `nsh/test`, and use
the lowest level that catches the bug. Tooling tests such as
`lint/boundaries.test.js` and `scripts/structure.test.mjs` use `bun:test`
because they run under Bun, not NSH, and are part of `bun run check` through
`bun run test:lint`. Each test MUST
cover one behavior and be named for the user action or invariant. A test whose
subject is the platform itself (window, native input, rendering, desktop APIs)
MUST live in a `*.host.test.tsx` file: `bun run test:host` runs only those
files, and they still run headless in `bun run test`. Pure unit tests MUST NOT
be repeated on the host, where they cannot observe a platform difference. App
tests MUST select by `id:<testID>`,
`label:<accessibilityLabel>`, `text:<text>`, `view:<id>` or a bare string (test
id, label, then text). There is no `role:` selector; do not write one.
Positional selectors MUST NOT be used. `app.waitUntil` MUST be used instead of
sleeps; a permitted real timer MUST carry a comment and reviewer approval.
Tests MUST NOT share mutable state. App tests MUST stub the network (a request
not listed fails by default) and use a manual clock when time matters; `live`
network is allowed only in an explicit integration test with review. Canvas
state MUST be asserted through overlays, the scene or the camera, not pixels.
`store.ts` readers and actions MUST be unit-tested directly in `store.test.ts`
and their page wiring MUST be covered by `App.test.tsx`; this resolves the
older "store through the page" wording in `docs/testing.md`. (Test, Host,
Review)

A deterministically reproducible bug fix MUST add a regression test that fails
before it and passes after. A new canvas gesture or placement rule MUST add a
controller or geometry unit test, and a user-reachable flow MUST add an
`App.test.tsx` step. `bun run test:host` MUST be reported for desktop input,
window chrome or window level changes; `bun run package` MUST be reported for
packaging changes.
CI runs the headless suite on Windows, macOS and Linux; it does not run a
native host job, so host evidence is a local/manual gate. The PR MUST separate
automated evidence from host/manual evidence. (Test, Host, CI)

## 10. Documentation and design records

A change that alters behavior, commands, architecture, conventions, testing,
packaging or the sandbox MUST update the affected canonical document in the
same PR: `README.md`, `docs/architecture.md`, `docs/conventions.md`,
`docs/code-map.md`, `docs/testing.md`, `docs/node-editor.md` when the document
contract changes, `docs/packaging.md`, `CLAUDE.md` or this standard. Each rule
MUST have one canonical home; summaries MUST link to it, and if a summary and
the canonical text disagree, the PR MUST fix the summary. Examples MUST use
real paths and commands. (Review)

An ADR MUST be added under `docs/adr/NNNN-kebab-title.md` before adding or
removing a runtime dependency, adding a network host or capability, adding a
platform module or changing the facade contract, adding a page or `NavStack`,
adding a semantic token that changes the design language, or changing release
or versioning policy. Each ADR MUST state Status, Context, Decision,
Consequences and Alternatives considered. Accepted ADRs are immutable and are
superseded by a new ADR, never edited in place. Routine fixes and
pattern-following components do not need one. (Review)

Commits SHOULD follow Conventional Commits. A user-visible change MUST add an
`Unreleased` entry to `CHANGELOG.md` using Keep a Changelog categories; create
the file with the first entry. A release is a SemVer `vX.Y.Z` tag whose version
equals `version` in `src/nsh.json`. `feat` maps to MINOR, `fix` to PATCH and a
breaking change to MAJOR, except while the app is `0.y.z`. A stable surface
(store reader/action, facade export, documented module) MUST be marked
`@deprecated` with its replacement and removal release and survive at least one
MINOR release before removal as a breaking change. (Review, CI)

The repository has `.github/CODEOWNERS` with a global owner and per-area
entries; keep its area entries aligned with `lint/structure-map.js`.
`README.md` and `CLAUDE.md` link this standard. A PR MUST implement one self-contained
behavior, ideally one layer. It SHOULD stay near 100 changed lines and SHOULD
be split above roughly 1,000, excluding `bun.lock` and generated output.
Refactors, formatting, dependency bumps and behavior changes MUST be separate
PRs, and each split MUST leave the gate green. (Review)

## 11. Review checklist and definition of done

**Definition of done.** A change is DONE only when all of the following hold:

1. `bun run check` passes with zero warnings.
2. `bun run test` passes.
3. Input, window chrome or OS changes pass `bun run test:host` on the affected
   OS, or the PR states why not; packaging changes pass `bun run package` on
   the target OS.
4. A behavior change has a regression test that fails before and passes after;
   a new canvas gesture or placement rule has a unit test and, when
   user-reachable, an app test.
5. Affected docs, `CLAUDE.md`, this standard, the changelog and any required
   ADR are updated in the same PR.
6. No undeclared probe/scratch file, commented-out code, `console.log`, `any`,
   unreviewed suppression or warning remains. A declared probe lives in
   `components/probes/` behind `host.params`.
7. New colors use tokens and their pairs were contrast-checked; new controls
   have a name, role, state, keyboard path and a non-drag alternative where
   needed.
8. The PR states automated evidence, host/manual evidence, and every
   incomplete item with its reason, owner and follow-up.

**Review checklist.** Reviewers MUST verify:

- Imports follow the layer table and have no cycles.
- `unknown` is narrowed; no `any`, `as` narrowing or `!`.
- Store signals are private; every write goes through an action; components
  do not import the store; no state is mirrored.
- Component bodies are one-time setup; props are read in bindings; effects
  only synchronize; every timer, listener, key binding and page-owned object
  has an owner and cleanup.
- Canvas changes keep geometry in `flow/`, gestures in `CanvasController` and
  views in components; the scene reconciles only the viewport; there is no
  second render or layout loop.
- Geometry is finite; the camera stores logical `x`/`y`/`scale` and rebuilds
  its transform from them; hit tests use the scene model, not pixels; world
  and screen spaces are not mixed.
- Tests are at the lowest level, use `waitUntil`, stable selectors, no sleeps
  except a documented one, and clean up page-owned objects.
- Tokens, contrast, names, roles, states, focus and drag alternatives were
  checked.
- `src/nsh.json` still declares `capabilities`; no convenience host was added;
  untrusted input is validated; dependencies are exact and locked.
- Docs, changelog and ADR are updated; no scratch files or debug output.

Reviewers MUST try to falsify the change at its boundaries: non-finite, zero
and negative inputs; a singular matrix; minimum and maximum zoom; empty
selection; a 1 by 1 resize; touch followed by mouse; light and dark; reduced
motion; unmount during async work; stale bounds; an out-of-range zoom; and a
card that leaves the viewport mid-gesture. Reviewers SHOULD approve when the change definitely improves code
health, not when it is perfect; optional style notes MUST be marked `Nit:` and
formatting owned by Oxfmt is not a review topic. (Review)

## 12. Enforcement matrix and exception process

| Area                                                          | Enforced by                                                                                                                                                                                       | A finding is                                                                                              |
| ------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| App root and commands                                         | Scripts pass `src`; `nsh check src`; Review                                                                                                                                                       | A command without `src`, a moved config or an edited `.nsh/`                                              |
| Formatting                                                    | `bun run check` (`vp check --deny-warnings`)                                                                                                                                                      | Any diff or warning                                                                                       |
| Types and strict flags                                        | `nsh check src`, `vp` typeCheck                                                                                                                                                                   | Type error, weakened flag, unexplained suppression                                                        |
| `any`, unsafe values, assertions, promises, exhaustive unions | Oxlint in `vite.config.ts`                                                                                                                                                                        | A lint error                                                                                              |
| Names, default exports, 500-line cap                          | `unicorn/filename-case`, `import/no-default-export`, `max-lines`                                                                                                                                  | A lint error                                                                                              |
| Layer direction and cycles                                    | `boundaries/no-upward-import`, `import/no-cycle`, `lint/boundaries.test.js`                                                                                                                       | A lint error, including bare directory and unclassified imports; a failing rule test                      |
| Native seam                                                   | `boundaries/native-outside-seam`, `flow/shared/native-types.ts`                                                                                                                                   | `@flow/native` outside `flow/document` or `flow/projects`, or a type import outside the seam              |
| Area structure, facades and segments                          | `boundaries/{deep-cross-feature,forbidden-area,segment-direction,native-outside-seam,unclassified-source}`, `scripts/structure.mjs`, `lint/structure-map.js`                                      | A lint/structure finding; a root module, a deep cross-area import, a missing facade or a forbidden folder |
| Store privacy, derivation, props, resources                   | Review; `store.test.ts`, `App.test.tsx`                                                                                                                                                           | A review finding; no lint rule sees these                                                                 |
| Tokens, contrast                                              | Review; Manual light/dark                                                                                                                                                                         | A raw color, a new token without both schemes, a failing pair                                             |
| Accessibility                                                 | Review; App tests using `label:`/`text:`; Manual host pass                                                                                                                                        | An unnamed control, color-only state, missing keyboard path                                               |
| Canvas scene and interaction                                  | `flow/canvas/model/scene/scene.test.ts`, `flow/canvas/interaction/canvas-controller.test.ts`, `flow/canvas/geometry/selection.test.ts`, `flow/composer/placement.test.ts`, `App.test.tsx`; Review | A new gesture with no unit or app test; geometry outside `flow/`                                          |
| Input and lifecycle                                           | `flow/canvas/interaction/canvas-controller.test.ts`, `App.test.tsx`; Host (manual/local); Review                                                                                                  | A missing cleanup, a second press path or a forgotten override clear                                      |
| Performance                                                   | Review; Manual profiling                                                                                                                                                                          | A second render loop, per-frame scene rebuild or per-pointer-move document write                          |
| Sandbox                                                       | NSH build/package when run; Review                                                                                                                                                                | A missing `capabilities` key or an unjustified host                                                       |
| Dependencies                                                  | `bun install --frozen-lockfile`; Review; ADR                                                                                                                                                      | A range, missing lockfile change, unreviewed install script                                               |
| Tests                                                         | `bun run test`, `test:host`, `test:bench`                                                                                                                                                         | A failing or missing test                                                                                 |
| Release                                                       | `.github/workflows/release.yml` (check, test, tag/version); Review                                                                                                                                | A tag/version mismatch (CI); an unsigned installer or missing smoke test (Review)                         |
| Docs, ADR, changelog                                          | Review                                                                                                                                                                                            | A missing update                                                                                          |

**Exceptions.** A rule MAY be broken only through a written exception. Prefer
a scoped override in `vite.config.ts` with a comment naming the rule, reason,
owner and tracking issue or expiry. An inline suppression
(`oxlint-disable`, `@ts-expect-error`, a cast) MUST carry the same
justification at the narrowest scope. Global disables of type-safety,
boundary, filename or sandbox rules MUST NOT be merged. An exception that
outlives its expiry MUST be removed or promoted to an ADR. An emergency fix
that bypasses review MUST be reviewed retroactively within one business day.
(Review)

**Adoption debt.** These current deviations MUST NOT be copied, and each MUST
be fixed when its file is touched:

- The canvas renders every visible card as an NSH view. The card budget,
  throttled reads and selected-card pinning keep low-zoom scenes bounded, but a
  minimum-size or cluster representation at very low zoom is still to be
  designed.
- The workflows still use mutable action tags and pipe NSH installers to a
  shell; the tag/version check is now in `release.yml`. Vendor or checksum the
  installer scripts when CI security is next reviewed.
- `SearchPalette`'s failure and result-count text is visual only; NSH's
  desktop hosts expose no live-region API, so a screen reader does not hear
  those status changes (the `Command` does mark its list busy while a search
  is under way). Revisit when NSH adds one.
- `scripts/package.mjs` builds installers; the release workflow uploads them
  and no CI job installs, hashes or launches them. Packaging changes need a
  manual smoke test on the target OS, and Linux resource placement in
  cargo-packager is still unverified.
- macOS signing on CI is incomplete: `FLOW_MACOS_SIGNING_IDENTITY` names an
  identity, but a clean `macos-latest` runner has no certificate installed. A
  release that must be signed needs an import step and notarization
  credentials; until then CI produces ad-hoc-signed builds.
- Flow is desktop-only; the app tests target the headless/desktop surface and
  do not cover web, iOS or Android. Those are not release targets.

## 13. Recipes for common changes

**New page.** Add `src/pages/<name>/` with an `index.ts` facade and one
PascalCase `<Name>Page.tsx`; mount it in `src/App.tsx`. The two current pages
are `pages/flow` and `pages/projects`; the shell switches between the project
list and the canvas with `<If when={home.current()}>`, not a navigation stack.
Use `createNavStack<Route>()` and `<NavStack>` only when route identity or
back-stack behavior is actually needed; pages stay mounted, so use stable
route identity and carry page data in the route. Share mutable state only
through `src/store.ts`; keep camera and scene state in the page. Add an
app-level test flow and update `docs/architecture.md` if ownership changes.
(Test, Review)

**New component.** Add one `src/components/<area>/<Name>.tsx` with an exported
`interface <Name>Props`; take current values and intent callbacks, not setters.
Do not import the store, a page or `App.tsx`; the page binds readers and
actions. Use tokens, a stable `testID`, an accessible name and the documented
states. Test it through the page; unit-test only pure helpers. (Review, Test)

**New area.** Name the capability with a domain noun; add it to
`lint/structure-map.js` and `docs/code-map.md`; create its `index.ts` with a
doc comment stating purpose, invariants and allowed imports; add reserved
segments or part folders only as needed; add lint tests for one allowed and
one disallowed direction. If it has app-wide state, decide explicitly between
`store.ts` (App/chrome) and `flow/<area>/model` (feature-local). A new
top-level layer, not an area, requires an ADR. (Review, Lint test.)

**New canvas feature.** Keep pure geometry in `flow/canvas/geometry/`, the
model in `flow/canvas/model/`, gestures in `flow/canvas/interaction/`, camera
math in `flow/canvas/model/camera.ts`, and the view in
`components/canvas/`. Add the unit test for the new rule and an app-level flow when
the user can reach it. Do not add a canvas library or a second render loop.
Update the area map in `docs/code-map.md` and the coverage list in
`docs/testing.md`. (Test, Review)

**New dependency.** Add an ADR first for a runtime dependency. Use
`bun add --exact <package>`, commit the updated `bun.lock`, verify
`bun install --frozen-lockfile`, review new transitive packages, install
scripts, maintainers and licenses, and run `bun audit --audit-level=high`
before release. Remove imports, types, tests and docs when removing a package.
(CI, Review)

**New semantic token.** Add the role to both `light` and `dark` in
`src/theme.json`; use it through `token()` or a token class; validate the
actual foreground/background pair for contrast; do not add `dark:` for it. If
the grid or a canvas view uses it, verify the appearance change with an app
test. (Review, Test, Manual)

## 14. Anti-patterns

- **Architecture:** a component importing the store; a foundation importing a
  page; a page importing another page's internals; a second `mount()`; a new
  `src/` directory without a boundary classification; a new module at the
  `components/`, `flow/` or `pages/` root; a deep import into another area
  instead of its facade; a `utils/`, `helpers/`, `common/`, `misc/`, `data/`
  or `types/` grab bag.
- **State and reactivity:** exporting a signal or setter; a page-local copy of
  store state; mirroring zoom or selection into a second signal; destructuring
  props in a component body; an effect that writes the signal it reads; a
  `setInterval` that writes state every frame; reading a signal after `await`
  and expecting tracking.
- **Types:** `any`; `as` instead of a guard; `!`; `@ts-ignore`; a union
  `default` that returns a normal fallback; `JSON.parse(text) as T`.
- **Canvas:** screen geometry cached in a card view; hit-testing by pixel; a
  second press path beside `CanvasController`; writing the document on every
  pointer move; a second render loop; a canvas or scene-graph library; a scene
  that instantiates the whole document.
- **UI:** raw hex, `rgb()` or a palette class in app code; `dark:` for token
  colors; a `testID` used as an accessible name; color-only selection; a
  drag-only chrome action with no keyboard or single-pointer alternative; an
  icon button with no label. Canvas direct manipulation is the documented
  pointer exception, not a precedent for chrome.
- **Process and security:** removing `capabilities` or adding a wildcard host;
  `eval` or `new Function`; an unpinned action tag or `curl | sh` in the
  release path; `console.log`, an undeclared probe test or commented-out code
  left in `src/`; a large mixed-purpose PR; a behavior change with no test,
  doc, changelog or ADR where required.

## Sources

Local, enforced truth: `package.json`, `vite.config.ts`, `src/tsconfig.json`,
the root `tsconfig.json`, `lint/boundaries.js`, `src/nsh.json`, `src/store.ts`,
`src/flow/**`, `src/components/canvas/**`,
[architecture](architecture.md), [conventions](conventions.md),
[testing](testing.md) and [packaging](packaging.md).

External references used for the rules: NSH
[project structure](https://nsh.dev/docs/project-structure),
[coding guides](https://nsh.dev/docs/coding-guides),
[reactivity](https://nsh.dev/docs/reactivity),
[canvas](https://nsh.dev/docs/canvas),
[testing and trace](https://nsh.dev/docs/testing-and-trace) and
[sandbox and capabilities](https://nsh.dev/docs/sandbox-and-capabilities);
the TypeScript Handbook's
[Do's and Don'ts](https://www.typescriptlang.org/docs/handbook/declaration-files/do-s-and-don-ts.html);
[WCAG 2.2](https://www.w3.org/TR/WCAG22/); Google's
[small CLs](https://google.github.io/eng-practices/review/developer/small-cls.html)
and [review standard](https://google.github.io/eng-practices/review/reviewer/standard.html);
[Semantic Versioning](https://semver.org/), [Keep a Changelog](https://keepachangelog.com/en/1.1.0/)
and [Conventional Commits](https://www.conventionalcommits.org/en/v1.0.0/);
Bun's [lockfile](https://bun.sh/docs/install/lockfile) documentation.
