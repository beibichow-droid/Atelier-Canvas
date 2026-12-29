# Doodle selection transaction boundary

## Architecture

- App retains durable strokes, selected IDs, project serialization, viewport pinning and the existing selection-to-image action. It composes `useDoodleSelection`; it does not subscribe to interaction preview coordinates.
- `doodleSelectionRuntime` owns one marquee/move/resize session, pointer identity, frozen source geometry, final-coordinate commit, and cancellation. Preview updates coalesce through one animation frame.
- `doodleSelectionGeometry` uses the existing bounds, translation, resize-handle and affine mapping functions. Width/padding and minimum resize rules are retained. Release patches only geometry on the latest document, retaining concurrent colors and untouched stroke identities.
- `doodleSelectionStore` exposes an immutable preview snapshot and per-stroke point selectors. `CanvasDoodleStrokeView` subscribes to its own ID; unrelated paths retain the same snapshot. `CanvasDoodleSelectionChrome` alone subscribes to the marquee and preview bounds. App and the full durable-path list do not re-render for these samples.
- `useDoodleSelection` owns listeners, selection Delete routing, committed bindings and document lifecycle. The brush/eraser runtime remains separate; this is not a giant combined all-tools hook.

## Interaction contracts

1. Preview is transient: no durable stroke or selection writes on pointer move. Mouseup uses its actual endpoint and commits once, including an outside release before RAF.
2. Marquee still uses padded stroke bounds, reverse drawing, the 4-world-unit click threshold, and Ctrl/Meta additive union. Direct path click toggling remains in the path component. Right-click no longer selects a stroke inadvertently.
3. Resize retains four UI corner handles, minimum-size behavior and unchanged stroke widths. Preview chrome is calculated from transformed stroke geometry with padding, matching the durable bounds after release. A stationary handle click returns the previous document.
4. Escape, blur, pointer cancellation, lost buttons, hidden canvas, unmount, project replacement, subtool/active-tool changes, selection changes and conflicting source geometry cancel and clear previews. Invalid/deleted stroke IDs cannot cause the former resize non-null dereference.
5. A concurrent color update is preserved. A concurrent geometry/width change cancels rather than being overwritten by the old snapshot. Deferred React updaters also check the document lease and source geometry; a completed commit survives a normal next-gesture start.
6. Delete cancels the active selection gesture first, deletes only selected strokes, and protects input/textarea/select/contenteditable targets. The existing Delete/Del policy is retained (Backspace is not newly assigned).
7. Source validation caches immutable document/selection references. Unchanged pointer samples do not repeatedly scan all strokes. A changed document is indexed once for conflict validation.
8. Existing selected-ID viewport pinning remains unchanged, so a selected stroke stays mounted while its preview crosses the viewport.

## Verification

App: 8,797 → 8,612 lines (185 fewer). CanvasDoodleLayer: 197 → 92 lines (105 fewer). The extracted path and selection-chrome responsibilities are separate small components. App remains too large; this is another bounded step toward a composition root.

New unit coverage: 27 cases. Runtime/store tests cover all four corners, final release, no-op identities, reverse/additive marquee, pointer ownership, cancellation, document conflicts, updater replay and a 1,000-stroke / 200-move no-rescan check.

Final verification on 2026-09-05: 316 test files / 2,017 tests passed. `npm run build:check` passed (TypeScript + production build). The 149 output chunks had no static import cycles; existing large-chunk and outdated Browserslist-data warnings remain. Browser reruns passed: selection 8/8, brush/eraser 7/7, text 7/7. The main browser application started and opened the doodle toolbar normally.

Browser fixture: `/tests/browser/doodle-selection.html`, click **运行选区回归**. It uses the production selection and brush hooks together, actual SVG paths, real corner-handle elements, and native DOM mouse/pointer/keyboard events under StrictMode. Eight groups cover move isolation, four-corner resizing, additive selection, pen marquee, cancel/hidden canvas, project/concurrent edits, Delete/editor protection, and switching back to brush.

The fixture observed no parent render/document write during 200 selection moves, and no attribute mutation on an unselected SVG path. It also checked live preview geometry and one release commit. These are interaction-boundary measurements, not whole-App FPS or Tauri/WebView performance measurements.

The selection-to-image callback is exercised for wiring only; the existing asynchronous export body was compared against the pre-change snapshot and left unchanged. This does not test real image persistence, OSS, paid model generation, the desktop exe, or a physical pen tablet. Project persistence data format remains unchanged; autosave receives final committed geometry rather than intermediate drag samples.

## Next bounded step

Extract the asynchronous selection-to-image export from App into its own action boundary. It still performs blob encoding, lazy service imports, node creation and persistence inside App. Add document leases across each await, side-effect-free node updates, explicit failure handling and tests for project switching during export before changing storage behavior.

After the doodle export boundary, move application UI composition/state ownership in cohesive groups rather than merely moving the giant props tree to another file. Source slimming is not bundle splitting; the existing large production chunk remains separate work.
