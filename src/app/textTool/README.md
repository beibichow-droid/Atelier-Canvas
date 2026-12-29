# Canvas text tool boundary

## Ownership

- `App.tsx` composes the tool and retains durable text boxes, selection, and editing identity. These are still consumed by project persistence and viewport pinning; their format and ownership have not changed.
- `textToolRuntime.ts` owns one create/drag session. Pointer samples coalesce through one animation frame. Creation publishes transient geometry; dragging previews through DOM transforms. Release commits the final pointer coordinate once through a functional document updater.
- `textToolStore.ts` exposes independent draft and drag-ID snapshots. Only `CanvasTextDraftOverlay` subscribes to draft coordinates. App and `CanvasTextLayer` observe drag identity (start/end), preserving the stage cursor without per-move App updates.
- `textToolGeometry.ts` retains the existing minimum dimensions, typography, theme defaults, and reverse-draw geometry.
- `textToolEvents.ts` owns window release/cancel and keyboard routing. `useCanvasTextTool.ts` owns attachment, document lifetime, latest bindings, and editor focus.
- `CanvasTextLayer` remains a presentation/editor component; it delegates drag gestures instead of maintaining another interaction runtime.

## Interaction invariants

1. Moving never writes durable text boxes. A no-op text click returns the previous document array.
2. Mouseup uses its actual coordinate, including release outside the canvas before an animation frame runs.
3. Drag commit patches only coordinates on the latest box, preserving edits made during the gesture.
4. Document replacement, hidden canvas, unmount, tool changes, Escape, lost buttons, pointer cancellation, and window blur cancel active work. Document leases also protect deferred React updaters.
5. Completed creation is not invalidated merely by starting the next gesture. A project change still invalidates it.
6. Creation consumes the subsequent canvas click only when release occurred inside the canvas. An outside release must not swallow the next unrelated click.
7. Textarea mousedown retains native caret/selection behavior. Delete is ignored for active editors and external input/select/contenteditable targets. An old editor's blur cannot clear another editor's identity.

## Verification (2026-09-05)

- App: 9,148 → 8,989 lines (159 fewer); text layer: 181 → 159 lines. This is a responsibility extraction, not a claim that source-file size alone determines frame rate.
- New unit coverage: 23 cases across runtime, store, and events. Full suite: 311 files / 1,966 tests passed.
- `npm run build:check` passed (TypeScript + production build). Static import audit: 149 output chunks, no cycles. Existing large-chunk warning remains.
- Browser: open `/tests/browser/text-tool.html` on the Vite server and click **运行文本回归**. All 7 StrictMode groups passed using the production hook, layer, overlay, and coordinate conversion with native DOM events: draft render isolation, reverse drawing, dragging/outside release, Chinese input/focus/delete protection, cancellation, project/hidden-canvas isolation, and selected deletion.
- The browser harness observed no parent render during 200 draft moves, and no parent render/document writes during drag moves. These measurements cover this interaction boundary, not whole-App FPS under production media load.
- Main browser application started and its text tool entry could be activated. This is not a Tauri exe end-to-end run, real disk/OSS persistence test, native IME candidate-window test, or paid generation test.

## Next bounded extraction

Move doodle draft/HUD interaction state out of App next, keeping its existing brush pressure, coalesced pointer samples, smoothing, eraser, selection, and resize contracts. Separate transient previews from durable strokes and verify cancellation/project boundaries before changing rendering strategy. Avoid turning the text runtime into a generic all-tools controller prematurely.
