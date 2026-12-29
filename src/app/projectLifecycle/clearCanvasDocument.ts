import type { GenerationDocumentSession } from '../generation/generationDocumentSession';
import type { computeProjectAutosaveSignature } from '../../hooks/useProjectManagerAutosave';
import type { Dispatch, SetStateAction } from 'react';
import type { ViewState } from '../../types';
import { canvasViewCenteredOnWorld } from '../../utils/canvasRenderScale';
import { parkStudioCanvasGeneration } from '../generation/canvasGenerationBackground';

export type CanvasDocumentCollections = Parameters<typeof computeProjectAutosaveSignature>[0];
export type CanvasDocumentPorts = { [K in keyof CanvasDocumentCollections]: {
    ref: { current: CanvasDocumentCollections[K] };
    set: Dispatch<SetStateAction<CanvasDocumentCollections[K]>>;
} };
export interface ClearCanvasOptions { toastMessage?: string | null; focusNameEdit?: boolean; preserveDisplayResources?: boolean }
export interface ClearCanvasRuntime {
    document: GenerationDocumentSession;
    projectIdRef: { current: string | null };
    collections: CanvasDocumentPorts;
    viewport: { width: number; height: number };
    clearProjectIdentity(): void;
    discardPending(): void;
    detachGeneration(nodeIds: string[]): void;
    clearProduction(projectId: string | null): void;
    releaseResources(preserveDisplayResources?: boolean): void;
    commitView(view: ViewState): void;
    resetInteraction(): void;
    resetName(focus: boolean): void;
    focusName(): void;
    markClean(): void;
    notify(message: string): void;
    schedule(callback: () => void, delay: number): number;
    cancel(timer: number): void;
}
export function createClearCanvasDocument(read: () => ClearCanvasRuntime) {
    let focusTimer: { id: number; cancel(id: number): void } | null = null;
    const cancelFocus = () => { if (focusTimer) focusTimer.cancel(focusTimer.id); focusTimer = null; };
    return {
        clear(options?: ClearCanvasOptions) {
            const r = read();
            parkStudioCanvasGeneration(r.collections.nodes.ref.current);
            const previousProject = r.projectIdRef.current;
            const previousIds = r.collections.nodes.ref.current.map((node) => node.id).filter(Boolean);
            cancelFocus();
            r.projectIdRef.current = null;
            r.document.replace(null, true); // Even null → null is a new, initially non-writable document.
            r.clearProjectIdentity(); r.discardPending(); r.clearProduction(previousProject);
            r.releaseResources(options?.preserveDisplayResources); r.detachGeneration(previousIds);
            // Refs first, then React publication: clean-baseline and imperative readers see the same empty document.
            const empty: CanvasDocumentCollections = { nodes: [], connections: [], groups: [], canvasTextBoxes: [], canvasDoodleStrokes: [] };
            for (const key of Object.keys(empty) as Array<keyof CanvasDocumentCollections>) r.collections[key].ref.current = [];
            r.collections.nodes.set(empty.nodes); r.collections.connections.set(empty.connections);
            r.collections.groups.set(empty.groups); r.collections.canvasTextBoxes.set(empty.canvasTextBoxes);
            r.collections.canvasDoodleStrokes.set(empty.canvasDoodleStrokes);
            r.commitView(canvasViewCenteredOnWorld(0, 0, 1, r.viewport));
            r.resetInteraction(); r.resetName(!!options?.focusNameEdit); r.markClean();
            r.document.commit(null, false);
            if (options?.focusNameEdit) {
                const lease = r.document.lease();
                focusTimer = { id: r.schedule(() => {
                    focusTimer = null;
                    if (lease.isCurrent()) r.focusName();
                }, 150), cancel: r.cancel };
            }
            if (options?.toastMessage !== null) r.notify(options?.toastMessage ?? '画布已清空');
        },
        dispose: cancelFocus,
    };
}
