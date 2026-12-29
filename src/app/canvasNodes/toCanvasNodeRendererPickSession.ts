import type { CanvasNodeRendererRuntime } from '../../components/Canvas/canvasNodeRuntime';

export type CanvasNodeRendererPickSession = Pick<
    CanvasNodeRendererRuntime,
    | 'compactRefCanvasPickTargetNode'
    | 'compactRefPickInputType'
    | 'clipboardPromptReplaceTip'
    | 'finalizeCompactRefCanvasPick'
    | 'finalizeStoryboardShotCanvasPick'
    | 'dismissStoryboardShotCanvasPick'
>;

/**
 * Node-shell reference pick + clipboard prompt-replace tip.
 * Start/dismiss compact-ref stay on content interaction; pick-session cancel
 * internals and the tip setter stay in App.
 */
export function toCanvasNodeRendererPickSession(params: {
    compactRefCanvasPickTargetNode: CanvasNodeRendererPickSession['compactRefCanvasPickTargetNode'];
    compactRefPickInputType: CanvasNodeRendererPickSession['compactRefPickInputType'];
    clipboardPromptReplaceTip: CanvasNodeRendererPickSession['clipboardPromptReplaceTip'];
    finalizeCompactRefCanvasPick: CanvasNodeRendererPickSession['finalizeCompactRefCanvasPick'];
    finalizeStoryboardShotCanvasPick: CanvasNodeRendererPickSession['finalizeStoryboardShotCanvasPick'];
    dismissStoryboardShotCanvasPick: CanvasNodeRendererPickSession['dismissStoryboardShotCanvasPick'];
}): CanvasNodeRendererPickSession {
    return {
        compactRefCanvasPickTargetNode: params.compactRefCanvasPickTargetNode,
        compactRefPickInputType: params.compactRefPickInputType,
        clipboardPromptReplaceTip: params.clipboardPromptReplaceTip,
        finalizeCompactRefCanvasPick: params.finalizeCompactRefCanvasPick,
        finalizeStoryboardShotCanvasPick: params.finalizeStoryboardShotCanvasPick,
        dismissStoryboardShotCanvasPick: params.dismissStoryboardShotCanvasPick,
    };
}
