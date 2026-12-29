# Project panel command boundary

## Ownership

- `projectPanelActions` owns panel command routing, success/error feedback, local-change refresh ordering and save-completion clean checks. It neither stores canvas nodes nor implements persistence, generation or project replacement.
- `useProjectPanelActions` supplies latest **committed** ports through stable actions. The OSS marker service remains a deferred import. No browser host method is detached from its receiver.
- `ProjectPanelHost` is a 34-line view adapter, not a new mega-controller. It only maps local/cloud read models and commands into the existing lazy `ProjectPanel`. The component keeps its local input, selection and settings expansion state, and still unmounts on close.
- App retains project manager / OSS ownership for their other consumers. `useProjectPanelVisibility` still performs immediate DOM displacement; `useCanvasPanelLayout` still owns geometry. Open commands reuse `useProjectOpenActions`, including its request ordering, interaction reset and double-frame clean timing.

## Intentional behavior changes

- App previously passed an inline `onRefreshList`. ProjectPanel's `[isOpen, onRefreshList]` effect therefore reread the list after unrelated App commits. The new stable entry point removes that trigger; overlapping refresh calls are coalesced, including StrictMode's effect replay. A later explicit refresh still forces a fresh read. Refresh errors are handled rather than escaping the unawaited mount effect.
- Save-as and delete commands now return an explicit success result. On failure the panel retains the entered name or selected row for retry; legacy `Promise<void>` callers remain compatible. Insert/upload/download still consume their own errors.
- Panel saves reject a not-ready/replaced session before dispatch. After an asynchronous save they mark clean only if the original document lease and content signature remain current. A null save result is not success. A save-as that has already committed a new project identity is conservatively left to normal autosave baseline handling; it does not clean a different session.
- Download/local-delete retain mutation → local refresh → optional cloud refresh ordering. The optional cloud refresh checks the latest fetched state, including a cloud tab first fetched while the operation was pending. Local deletion never invokes cloud deletion. Download alone never opens a project.

## Verification — 2026-09-05

- App: **8,287 → 8,204 lines**, 83 fewer. Current file: 372,867 bytes. Snapshot comparison confirmed the App changes are limited to imports, reusable signature reading, panel command bindings and replacement of its old JSX/callback block. `git diff --check` still reports an unrelated whitespace-only blank line already present in the turn-start snapshot; it was preserved rather than editing unrelated work.
- **38 new unit cases**, full suite **326 files / 2,236 tests passed**. Tests cover every save mode, unnamed canvas, latest ports, refresh coalescing/retry, document loading/replacement/disposal, edits during save, null/error completion, local/cloud routing, exact operation order and failure exits.
- Production TypeScript check and Vite build passed. An additional TypeScript program including the new unit file and browser fixture also passed (0 diagnostics). During self-review the browser seed was corrected to the actual `ProjectMeta` / OSS types; production interfaces were not relaxed for test data.
- Output import graph: **149 JS chunks, no static cycles**. Main JS is approximately 3.644 MB. Existing mixed static/dynamic import, large-chunk and stale Browserslist warnings remain. This boundary reduces redundant work; it is not a material bundle-size reduction or an FPS claim.
- `/tests/browser/project-panel.html`, **运行项目面板回归**: **5/5 groups passed**, repeated after final fixture changes. Real lazy ProjectPanel + action hook + project-open controller under StrictMode; controlled storage/cloud ports, no real project files or model requests. Covers one coalesced initial refresh, eight parent commits without another list read, latest save name/mode, save-as failure retaining typed input and successful retry, insert/upload callbacks, both delete failure/success UI states, local/cloud open sequencing, double-frame clean, close/unmount and selection reset.
- `/tests/browser/sidebar-controller.html`: **6/6 passed again**, including 100 mutual-exclusion transitions, immediate project DOM displacement, 360/256/16px layout and the narrow-screen Chat exception.
- Main browser application: actual overflow-menu project entry, lazy project panel, storage-unavailable save gating, backup-settings expansion without enabling it, close and restored canvas help all verified. A development hot reload invalidated a stored UI element; the page was reobserved and the open/close check completed with fresh targets.
- Desktop: target Tauri debug `app.exe` was discovered and its actual window accessibility content read. Screenshot failed with `SetIsBorderRequired ... 0x80004002`; indexed mouse input failed with `coordinate input geometry is unavailable`; keyboard Tab produced no verified control focus change. **No native button/generation acceptance is claimed.** See [desktop diagnosis](../sidebar/DESKTOP-CONTROL.md). No user projects were deleted, overwritten or uploaded.

## Next bounded step

**Update:** the save-receipt/session boundary below is now implemented. App is 8,174 lines; full suite 327 files / 2,262 cases, save-timing browser 7/7 and panel browser 5/5 passed. The receipt-aware App no longer uses panel/emergency legacy clean callbacks. See [SAVE-RECEIPTS.md](../projectLifecycle/SAVE-RECEIPTS.md) for ownership, verification limits and the next material-library / snapshot-service extraction. The following paragraph records the risk that motivated this step.

Prioritize a **persistence save receipt / session publication boundary** in `useProjectManager`, shared by manual, automatic and emergency saves. The current save implementation still publishes `currentProjectId`, name and snapshot after asynchronous disk work without the open controller's request guard; opening another project during that work is a code-review risk, not an end-to-end race reproduced in this round. The new panel clean guard protects its clean callback only, not these manager writes. Test delayed save versus open/clear, save-as identity adoption and content edits against the saved snapshot before moving that lifecycle composition out of App.

Then extract material-panel orchestration and continue moving domain ownership out of App. Keep document, transient viewport/gesture state, generation tasks and UI panels separate. Do not claim fewer App lines alone eliminates whole-tree commits; measure commit scope and large-canvas frame time when native input/capture is usable.

### Studio shell integration

The project library retains its cover-card layout. ProjectPanelHost publishes the existing upload command and availability into StudioProjectPanelContext; the card menu calls that command. The shell does not mount the old management panel. Manual uploads require configured hosting; they do not require automatic project backup to be enabled. Legacy standalone panel behavior remains intact.
