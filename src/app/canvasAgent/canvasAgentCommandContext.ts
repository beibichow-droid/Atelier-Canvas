import { resolveCanvasAgentNode, type CanvasAgentActionOptions } from './canvasAgentActionRuntime';
import { createCanvasAgentMutationRuntime } from './canvasAgentMutationRuntime';
import type { CanvasAgentControllerBindings } from './canvasAgentControllerBindings';
import { isCanvasViewInteracting, deferCanvasReactUpdateUntilIdle } from '../../utils/canvasDragState';

/** One action's document adapter; every lookup reads current refs. */
export function createCanvasAgentCommandContext(bindings: CanvasAgentControllerBindings, options?: CanvasAgentActionOptions) {
    const { document, viewport } = bindings;
    const resolveNode = (id: string) => resolveCanvasAgentNode(id, document.nodesRef.current);
    const mutations = createCanvasAgentMutationRuntime({
        ...document, resolveNode, deferFlush: options?.deferFlush, background: bindings.background,
        isInteracting: bindings.background ? () => false : isCanvasViewInteracting, deferUntilIdle: deferCanvasReactUpdateUntilIdle,
    });
    const getCanvasSize = () => {
        const rect = viewport.canvasRef.current?.getBoundingClientRect();
        return rect ? { width: rect.width, height: rect.height } : null;
    };
    const getViewportCenter = () => {
        const size = getCanvasSize();
        const view = viewport.viewRef.current;
        const zoom = view.zoom > 0 ? view.zoom : 1;
        return {
            x: size ? (size.width / 2 - view.x) / zoom : 200,
            y: size ? (size.height / 2 - view.y) / zoom : 200,
        };
    };
    return {
        mutations: {
            ...mutations,
            commitNodes: (update: Parameters<typeof mutations.commitNodes>[0]) => {
                options?.assertCurrent?.();
                return mutations.commitNodes(update);
            },
            commitConnections: (update: Parameters<typeof mutations.commitConnections>[0]) => {
                options?.assertCurrent?.();
                return mutations.commitConnections(update);
            },
        },
        resolveNode, getCanvasSize, getViewportCenter,
    };
}
