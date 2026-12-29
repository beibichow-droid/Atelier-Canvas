import type { CanvasNodeRendererRuntime } from '../../components/Canvas/canvasNodeRuntime';
import type { CanvasNodeContentServices } from '../../components/nodes/CanvasNodeContentServices';

export type CanvasNodeRendererCallbacks = Pick<
    CanvasNodeRendererRuntime,
    'getNodeCallbacks' | 'nodeDirtyVersionMap' | 'updateNodeSettings'
>;

export type CanvasNodeRendererHostSession = Pick<
    CanvasNodeRendererRuntime,
    | 'canvasProjectBootActive'
    | 'jsSuspendLevel'
    | 'nodeRenderStage'
    | 'multiConnectingSourceIds'
    | 'multiConnectingTargetIds'
    | 'showNodeDeleteButton'
    | 'showCanvasGenerationTimer'
    | 'enableConnectWireTilt'
    | 'enableConnectWireMarquee'
>;

/**
 * Node-shell callbacks + dirty versions. Graph index, pick, focus-dial,
 * and gesture stay on their own bags. Generation `generate` stays in content.
 */
export function toCanvasNodeRendererCallbacks(
    params: CanvasNodeRendererCallbacks,
): CanvasNodeRendererCallbacks {
    return params;
}

/**
 * Boot / JS-suspend / render-stage / live batch-wire / chrome flags.
 * Camera pan stays on the shell-gesture bag as isCanvasPanningActive.
 */
export function toCanvasNodeRendererHostSession(
    params: CanvasNodeRendererHostSession,
): CanvasNodeRendererHostSession {
    return params;
}

/**
 * Node runtime content slot: seven domains, not a flattened NodeContent bag.
 * Flatten happens only inside the NodeContent group boundary.
 */
export function toCanvasNodeRendererContentServices(
    params: CanvasNodeContentServices,
): CanvasNodeContentServices {
    return params;
}
