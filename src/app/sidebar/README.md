# Sidebar command boundary

## Ownership

- `sidebarController` owns the toolbar's ten-panel mutual-exclusion policy, pointer-event boundary and three library active-tool selections. It has no document, node, generation, media or React dependency.
- `useSidebarController` adapts the existing React setters and history/production/memory stores to that policy. Its command map is memoized by setter dependencies, not panel contents or open snapshots. Store-backed toggles read current state at invocation, including repeated clicks before React commits.
- `useProjectPanelVisibility` preserves the original synchronous ref and DOM-before-React update order. `useCanvasPanelLayout` still owns pose persistence, docking, material 360px / other sidebar 256px / closed 16px layout and its existing project layout effect.
- `CharactersPanelHost` owns the role-library visibility subscription and lazy mount. `charactersPanelStore` owns window-local visibility only, not character data. The boolean/functional setter remains usable by existing node-action bindings. A temporarily unmounted host does not reset visibility; a new browser window starts closed.
- `LeftToolbar` now owns production-center and character visibility subscriptions; App no longer passes these booleans. Full-state production panel hosts continue observing tab/focus changes. App retains only the memory-open boolean needed for canvas suspension.
- `useCanvasPanelLayout` observes an occupied-space projection for characters plus other local panels. `CanvasToolbarDock` consumes its inset rather than repeating the panel list in App. Material 360px, standard 256px, closed 16px, AI-role override and keyed orientation remount are preserved.
- App shrank from 8,539 to 8,414 lines in the command extraction, then to 8,386 in the host/subscription extraction. Neither step introduces a replacement giant component receiving the old props tree.

## Preserved contracts and limits

- Close other panels before toggling the target; preserve active-tool selection before closing other panels for the character, Kling and RH libraries.
- Chat stays outside the mutual-exclusion group. Production opens still go through `openProductionCenter`, preserving its narrow-window Chat closure rule.
- Production toolbar opens the current tab; memory toolbar opens project scope. Existing focus retention remains in the production store.
- Direct opens/closes from node actions, project loading, material actions and sidebar close buttons remain at their existing entry points. This change deliberately does not enforce a new global exclusivity policy over those callers.
- Other local panel-open states still live in the App render scope. Character visibility changes that change the layout projection still update App; if another panel already occupies space, unchanged layout snapshots do not schedule App through that subscription. Production toolbar clicks can still update App when they close another local panel or trigger existing narrow-screen behavior. No universal zero-render or FPS guarantee is claimed.

## Verification (2026-09-05)

- 110 new unit cases: all 100 source/target transitions and ten event/tool/repeated-toggle cases. Full suite: 321 files / 2,160 tests passed.
- TypeScript check and production build passed. Static output import graph: 149 JS chunks, no static cycles. Existing large-bundle and stale Browserslist warnings remain.
- `/tests/browser/sidebar-controller.html`, button **运行侧栏回归**: 6/6 groups passed under React StrictMode using the real hooks, stores, DOM layout utility and synthetic button clicks. Covers 100 transitions, wide/narrow Chat rules, same-batch toggles, internal-state render isolation, stable command references, layout offsets, DOM-before-state and unmount/remount.
- Main browser application click checks: production center open, task-record tab, switch to project memory, personal scope, return to canvas, material library lazy content, and history replacing material library. Main project dropdown also opens normally. No project was created, deleted or overwritten.
- Self-review compared App against the turn-start snapshot: edits are restricted to imports, boolean snapshots, sidebar composition/callback removal, project visibility extraction and the Chat policy comment. Node document data, generation callbacks, persistence and panel JSX bindings are unchanged.
- Browser checks do not exercise native Tauri exe/WebView2, paid generation, real project load/save, or large-canvas frame timing. The regression page uses a minimal integration shell, not the actual sidebar content; separate main-page checks cover the listed real panels only.

## Host/subscription verification (2026-09-05)

- 11 new store/geometry unit cases. Full suite: 323 files / 2,171 tests passed. TypeScript and production build passed. Static output graph: 149 chunks, no cycles. Existing large-main-bundle and stale Browserslist warnings remain; this refactor does not reduce the downloaded bundle materially.
- `/tests/browser/sidebar-hosts.html`, **运行宿主回归**: 5/5 groups passed using actual `LeftToolbar`, lazy `CharactersSidebar`, host, stores, layout hook and dock. Covers production open/close/tab commit isolation; character data rendering; create callback; delete cancel/confirm; lazy unmount; node-style direct setter; occupied-layout projection; AI-role override; orientation remount; host unmount/remount; and mutual exclusion. Deletion uses in-memory fixture characters and a controlled confirm substitute, never user data.
- Existing `/tests/browser/sidebar-controller.html` passed again (6/6), including the 100-pair mutual-exclusion matrix and wide/narrow Chat rules. Its fixture was adapted to the shared character visibility store.
- Test corrections: the production button changes its tooltip on open, so the fixture now locates both open/close labels. An initial function-call counter also counted React's same-value bailout render attempts; the acceptance counter now uses layout effects to count actual shell commits. The isolated production and occupied-layout cases pass that commit check. This does not claim React never invokes the shell function.
- Main browser page checks passed: open Characters from the actual overflow menu, show New Character dialog, cancel without creating anything, switch to bottom toolbar with the library retained, then open Production Center and observe character panel closure. No paid model request or project mutation was submitted.
- Self-review: exact App snapshot comparison confirms only visibility composition, host JSX and dock geometry changed. Character create/delete callbacks, node-action setter entry point, generation, document/persistence and memory overlay suspension are unchanged. `LeftToolbar` has no duplicate prop/store sources for the migrated state. The character close button gained an accessible label.
- Desktop test limitation: the computer-use skill initialized `@oai/sky`, but `list_apps` failed with `failed to launch codex app-server: program not found`. No Tauri native window inputs or paid generation were performed; browser results are not desktop WebView2 acceptance or a large-canvas frame-time measurement.

## Library migration verification (2026-09-05)

- `libraryPanelStore` now owns character/Kling/RH visibility, with boolean selectors for their hosts/toolbars and one occupied-space projection for layout. `charactersPanelStore` preserves its existing public API as a facade. Direct node-action setters retain their functional-update contract.
- Toolbar mutual exclusion batches library updates so observers see the final occupied layout, not an intermediate all-closed state. Nested and throwing transactions release the batch correctly. This batching does not provide rollback and does not batch unrelated document writes.
- `KlingSubjectsPanelHost` and `RhAppLibraryPanelHost` own lazy mounting. RH tab/edit state remains inside its sidebar and resets on close/unmount exactly as before. Library data stays with the existing data owner; no giant replacement props host was introduced.
- `libraryNodeActions` and `useLibraryNodeActions` remove RH fill/create and Kling send callbacks from App JSX, using stable actions that read latest committed bindings. Both original action bodies were compared against the turn-start snapshot and preserved. Explicit incompatible Kling selection still errors rather than silently changing another node; no-selection still uses the first compatible node. Three/seven-subject caps, duplicate behavior, RH workflow/app fields, MiniMax overseas override and selection mirrors are preserved.
- App: 8,386 → 8,287 lines (99 fewer). App no longer reads Kling/RH open flags or passes them through toolbar props. Document generation, persistence and viewport gesture logic were not changed.
- 27 new unit cases. Full suite: 325 files / 2,198 tests passed. TypeScript + production build passed; 149 output chunks, no static import cycles. Existing bundle-size and Browserslist warnings remain.
- `/tests/browser/library-panels.html`: **运行库面板回归**, 3/3 passed with real toolbar, lazy panel components, node factory and action hook. Covers library switching, latest selection, detail send, duplicate rejection, RH workflow/application creation, selected-node refill without duplication, preserved parameters, close/unmount and default-tab reset. The layout-only probe has zero additional commits for occupied library transitions; this excludes App's deliberate active-tool changes and is not a claim that the entire App never commits.
- Existing sidebar-controller 6/6 and sidebar-hosts 5/5 regressions passed again. Fixtures were adapted to shared visibility ownership. New fixture selectors were corrected for the existing `发送到 Kling O1 节点` label and tab item-count suffix; production behavior was not changed to satisfy selectors.
- Main browser click checks: open Kling library; open and cancel Create Subject; switch to RH and observe Kling closure; switch RH category; close RH and observe canvas help restoration. No real subjects, workflows or user projects were deleted or generated. Browser node-action fixtures use in-memory data and submit no paid requests.
- Desktop diagnosis is recorded in [DESKTOP-CONTROL.md](./DESKTOP-CONTROL.md). Native control remains unavailable after the supported reset/retry; CLI presence was verified, correcting the earlier overly broad missing-program description.

## Next bounded step

Project-panel commands and lazy view composition have now moved to [projectPanel](../projectPanel/README.md); App is 8,204 lines. Stable refresh actions remove repeated mount-effect list reads after parent commits. Full regression: 326 files / 2,236 cases, project-panel browser 5/5 and sidebar browser 6/6 passed.

Next prioritize the shared persistence save-receipt/session-publication boundary (manual/automatic/emergency saves), then material-panel orchestration. Do not replace App with another mega-host. The actual Tauri window is now observable through accessibility, but screenshot/coordinate-input failures still block native interactive acceptance; see the updated desktop diagnosis.
