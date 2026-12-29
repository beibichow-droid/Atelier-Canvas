# Doodle selection export action boundary

## Ownership

- App composes `useDoodleExport` and retains document data / selected node identity. App: 8,612 → 8,539 lines, 73 fewer. Source slimming is ongoing, not complete.
- `doodleExportRaster` freezes selected geometry and derives padded bounds before any await. It preserves the original grey background, line caps/joins, polyline and single-dot rendering. The temporary raster surface is released after encoding, including errors.
- `doodleExportServices` lazily loads the existing OSS/local persistence helper. Its staging node is private, not a React placeholder. This avoids a blank or permanently uploading node when preparation fails.
- `doodleExportRuntime` owns the document lease, repeated-click gate, loading notification, prepared URL lifetime, guarded insertion and selection. Node allocation/IDs occur outside the replayable node updater. Success is reported only after a committed node adopts the prepared content.
- `useDoodleExport` owns latest committed bindings, lifecycle subscription and adoption reconciliation. Its action callback stays stable across App renders.

## Deliberate interaction change

Export now shows a loading toast while encoding/persistence runs, then inserts one usable image node at the original selected bounds. It no longer exposes an empty placeholder before persistence finishes. Repeated clicks during the same export are ignored; a new export is allowed after adoption, failure, or project cancellation. Source strokes and selection are not deleted or rewritten.

The output remains an input-image node named 涂鸦画板, with original world origin, computed display dimensions, image metadata and original-asset linkage. The original export used polylines rather than the smoothed SVG preview; that rendering behavior was retained intentionally.

## Lifecycle and storage safety

- Project replacement or unmount invalidates work across encoding, lazy imports, storage and queued React updates. Old success/error messages cannot appear in a new project.
- Prepared local URLs stay owned by the export until a node adopts them. Cancelled/unadopted URLs are revoked and unregistered; adopted URLs belong to the existing document/media lifecycle. Remote OSS assets and shared IDB/disk records are not deleted by UI cleanup.
- The shared `doodleInputImageExport` helper keeps its existing API for inline drawing/crop callers; optional `isCurrent` adds stage checks for this action. OSS failure still falls back locally. A cancelled OSS result does not start a new local fallback.
- Local persistence succeeds if either IDB or the disk copy succeeds. If both fail, the action reports failure instead of creating a node pointing at an unpersisted original. Disk failure alone still permits IDB fallback; IDB write failure still permits a successful disk copy.
- Cancellation stops subsequent work and document publication. The underlying storage/upload APIs cannot abort writes already in progress; unused shared cache or remote assets may remain, rather than deleting potentially shared data.

## Verification (2026-09-05)

- 33 new unit cases across runtime, raster failure cleanup, service ownership and shared persistence. Full suite: 320 files / 2,050 tests passed.
- `npm run build:check` passed (TypeScript + production build). Static import audit: 149 output chunks, no cycles. Existing large-chunk and outdated Browserslist-data warnings remain.
- `/tests/browser/doodle-export.html`: click **运行导出回归**. Six StrictMode groups passed using the actual selection export button/hook, real PNG encoding, decoded bitmap pixel checks, and controlled storage substitutes. Checks cover size/background/line/dot pixels, world origin, selected-node state, duplicate clicks, frozen geometry, project switching, failure/retry, unmount/remount, stable callbacks and concurrent node preservation.
- Existing selection browser regression passed again (8/8); the main browser application started normally.
- Pixel-test correction: the initial (1,1) background sample intersected the antialiased blue round cap (RGBA 184,184,248,255). The final test samples an uncovered background pixel and separately asserts line/dot pixels; no production raster change was made to satisfy it.
- Unit storage tests mock IDB/disk/OSS boundaries. The browser fixture does not perform real disk/OSS writes, paid generation or desktop-exe automation. The passing checks are not a guarantee of zero bugs in every desktop environment or a whole-canvas FPS measurement.

## Next bounded architecture work

Move sidebar panel open/close and mutual-exclusion policy out of App (`SidebarPanelKey`, `closeSidebarPanelsExcept` and related callbacks), then move subscriptions into panel hosts. Preserve Chat's coexistence exception, project-panel DOM layout timing, toolbar docking and canvas suspension behavior. Do not merely relocate the giant props tree into another component.
