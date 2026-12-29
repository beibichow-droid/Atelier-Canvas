# Canvas doodle brush / eraser boundary

## Ownership and data flow

- App composes `useCanvasDoodleTool` and retains durable strokes, settings, and selection. Project serialization and viewport culling still use the existing `CanvasDoodleStroke[]` data contract.
- `doodleToolRuntime` owns one pointer session, world-coordinate sampling, pointer identity, and completion/cancellation. Its mutable input buffer is private; immutable preview snapshots are published at most once per animation frame. Coalescing publication does not discard valid pressure samples.
- `doodleTransientStore` has separate draft and cursor subscriptions. App does not subscribe to either. `CanvasDoodleDraft` alone renders live paths; `CanvasDoodleEraserHud` alone renders the viewport cursor. Durable path rendering and selection controls are not subscribed to draft updates.
- `doodleStrokeCommit` builds the durable operation. Brush IDs are allocated before React's updater. Eraser IDs use one operation ID and bounded indices, not an expanding ancestry chain. Unaffected eraser strokes retain their object/ID, and a missed erase returns the previous array.
- `useCanvasDoodleTool` owns global listeners, latest committed bindings, and lifecycle cleanup. The existing stage routing still handles pen pointerdown / compatibility mousedown suppression and paintable-target filtering.

## Preserved behavior

- Existing world-coordinate conversion, zoom-dependent mouse/pen sampling tolerances, pressure normalization, smooth-path algorithm, pressure-segment builder, eraser split geometry, single-click dot dimensions, colors and widths.
- Latest settings are read on commit. Erasing applies to the latest document rather than a stale stroke snapshot.
- Switching doodle subtools completes the previous mode; leaving the doodle tool cancels it. Selection/marquee/move/resize/export implementations remain in their previous location and were checked against the pre-change snapshot.
- Text creation, node event routing, project loading/saving, and generation API behavior were not rewritten.

## Correctness fixes included

- `pointercancel`, blur, Escape, lost buttons, project replacement, hidden canvas, and unmount cancel instead of persisting a half-finished stroke.
- The initiating pointer owns the session; unrelated pointer releases/cancellations cannot finish it. Compatibility mouse events cannot duplicate pen samples or commits.
- Empty `getCoalescedEvents()` results fall back to the actual event. Calls retain their native receiver.
- Mouse release samples its terminal coordinate even before the scheduled preview frame runs. Pen-up does not add its zero-pressure tail, retaining the existing pen sampling policy.
- Project leases / runtime epochs reject deferred React updates from an invalidated session. Completed work survives the next ordinary gesture start. React updater replay does not allocate different IDs.

## Verification (2026-09-05)

- App: 8,989 → 8,797 lines (192 fewer). CanvasDoodleLayer: 266 → 197 lines (69 fewer). App is still large; this is one bounded architectural extraction, not the end of the migration.
- New unit coverage: 24 cases across runtime, stroke commit, and transient store. Full suite: 314 files / 1,990 tests passed.
- `npm run build:check` passed (TypeScript + production build). Static import audit: 149 output chunks, no cycles. Existing large-chunk and outdated Browserslist-data warnings remain.
- Browser fixture: `/tests/browser/doodle-tool.html`, click **运行涂鸦回归**. Seven StrictMode groups passed using the production hook/layer/HUD and native DOM mouse/pointer events: render isolation, pressure/compatibility events, erasing, cancellation, project/hidden-canvas boundaries, tool transitions, and selection callback wiring.
- The fixture observed no parent render or document write during 200 brush moves or 100 eraser-hover moves. Only release writes durable strokes. This is a boundary test, not a whole-App FPS benchmark under media load.
- Existing text browser regression: 7/7 passed again. Main application started and the doodle toolbar opened successfully.
- Selection move/resize/export fixture checks callback wiring, not actual image export or real persisted files. Pen tests use generated browser PointerEvents, not a physical tablet. This turn did not automate the Tauri exe, disk/OSS persistence, or paid image/video generation.

## Next bounded step

Extract doodle selection/marquee/move/resize sessions. They still keep window listeners and per-move document/selection updates in App. Introduce transient selection previews and guarded release commits while retaining Ctrl/Meta additive selection, resize handles, and undo/persistence behavior. Verify these contracts before moving asynchronous selection-to-image export into its own action boundary.

Keep App as a composition root over progressively separated document, interaction, rendering, and application UI responsibilities. Do not replace it with a single giant all-tools hook. Source extraction alone does not reduce bundle size or prove smooth frame rates; production chunk warnings and long-stroke preview cost remain separate optimization work.
