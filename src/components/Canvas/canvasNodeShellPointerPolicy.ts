import {
    isGenMusicPreviewOverlay,
    isGenSpeechPreviewOverlay,
    isNodeShellAudioStripInteractiveHit,
    isNodeShellVideoTimelineInteractiveHit,
    isNodeShellAudioStripWaveformHit,
    isNodeShellCompactGenPreviewHit,
    isNodeShellCompactPreviewControlHit,
    isNodeShellConnectorHit,
    isNodeShellCropSelectHit,
    isNodeShellEditImageMoveHit,
    isNodeShellEditableFieldHit,
    isNodeShellFocusEditChromeHit,
    isNodeShellFormOrContentEditableHit,
    isNodeShellGlobalPerspectiveViewerHit,
    isNodeShellImageReorderThumbHit,
    isNodeShellMarkerLayerHit,
    isNodeShellNativeFormControlHit,
    isNodeShellNodeNameLabelHit,
    isNodeShellPortalDropdownOrRangeHit,
    isNodeShellPortalSplitModalHit,
    isNodeShellTableEditorChromeHit,
    isNodeShellTableResizeHandleHit,
    isNodeShellTouchForwardChromeHit,
    isTextNodePassiveTextarea,
    shouldSkipFocusEditTargetPrompt,
} from './canvasNodeWrapperHitTest';

export const TOUCH_MOUSE_FORWARD_ECHO_MS = 80;
export const TOUCH_FORWARD_DEFERRED_HOST_SELECTOR =
    '[data-text-node-drag-overlay], [data-compact-gen-preview]';

export function isNodeShellDragBlockedNow(params: {
    disableNodeDrag: boolean;
    cropSelectModeActive: boolean;
    markerModeActive: boolean;
    root: HTMLElement | null;
}): boolean {
    if (params.disableNodeDrag) return true;
    if (!params.root) return params.cropSelectModeActive || params.markerModeActive;
    const liveCropMode =
        params.cropSelectModeActive && !!params.root.querySelector('[data-crop-select-mode="true"]');
    const liveMarkerMode =
        params.markerModeActive && !!params.root.querySelector('[data-marker-mode="true"]');
    return liveCropMode || liveMarkerMode;
}

export function shouldForwardTouchPointerToNodeMouseDown(
    pointerType: string,
    button: number,
    target: HTMLElement,
): boolean {
    if (pointerType !== 'touch' && pointerType !== 'pen') return false;
    if (button !== 0) return false;
    return !isNodeShellTouchForwardChromeHit(target);
}

export function shouldIgnoreTrustedMouseEchoAfterTouch(
    isTrusted: boolean,
    elapsedMs: number,
    echoMs = TOUCH_MOUSE_FORWARD_ECHO_MS,
): boolean {
    return isTrusted && elapsedMs < echoMs;
}

export type NodeShellCaptureIntent =
    | { type: 'ignore' }
    | { type: 'agent-blank'; textarea: HTMLTextAreaElement }
    | { type: 'long-press' };

export function resolveNodeShellMouseDownCaptureIntent(params: {
    button: number;
    nodeDragBlocked: boolean;
    target: HTMLElement;
    nodeType: string;
    shiftKey: boolean;
    agentBlankTextarea: HTMLTextAreaElement | null;
}): NodeShellCaptureIntent {
    if (params.button !== 0 || params.nodeDragBlocked) return { type: 'ignore' };
    if (params.target.closest('[data-node-text-editing="1"]')) return { type: 'ignore' };
    if (isTextNodePassiveTextarea(params.target, params.nodeType)) return { type: 'ignore' };
    if (params.agentBlankTextarea && !params.shiftKey) {
        return { type: 'agent-blank', textarea: params.agentBlankTextarea };
    }
    if (isNodeShellPortalDropdownOrRangeHit(params.target)) return { type: 'ignore' };
    if (!isNodeShellEditableFieldHit(params.target)) return { type: 'ignore' };
    return { type: 'long-press' };
}

export type NodeShellMouseDownIntent =
    | { type: 'echo' }
    | { type: 'pass' }
    | { type: 'stop' }
    | { type: 'drag' }
    | { type: 'focus-edit-open-prompt' }
    | { type: 'focus-edit-deferred'; mode: 'source' | 'target'; wasNewSource: boolean }
    | { type: 'storyboard-pick'; action: 'cancel' | 'pick' }
    | { type: 'reference-pick'; shouldCancel: boolean }
    | { type: 'deferred-audio-wave' }
    | { type: 'deferred-text-overlay' }
    | { type: 'deferred-compact-preview' };

export type NodeShellMouseDownPolicy = {
    isTrusted: boolean;
    echoElapsedMs: number;
    button: number;
    ctrlKey: boolean;
    metaKey: boolean;
    target: HTMLElement;
    nodeId: string;
    nodeType: string;
    nodeDragBlocked: boolean;
    focusEditTargetGenNodeId?: string | null;
    isFocusEditTargetGenNode: boolean;
    isCompactImageWidget: boolean;
    focusEditActiveSourceNodeId?: string | null;
    isValidFocusEditSource: boolean;
    storyboardCanvasPickBoardId?: string | null;
    compactRefCanvasPickTargetId?: string | null;
    compactRefCanvasPickEligible: boolean;
    isAudioStripNode: boolean;
    isGenSpeechAudioStrip: boolean;
    isGenMusicAudioStrip: boolean;
    globalCanvasDoodleBrushOrEraser: boolean;
};

export function resolveNodeShellMouseDownIntent(
    p: NodeShellMouseDownPolicy,
): NodeShellMouseDownIntent {
    if (shouldIgnoreTrustedMouseEchoAfterTouch(p.isTrusted, p.echoElapsedMs)) {
        return { type: 'echo' };
    }
    const target = p.target;
    if (isNodeShellPortalSplitModalHit(target)) return { type: 'stop' };

    if (p.focusEditTargetGenNodeId) {
        if (isNodeShellFocusEditChromeHit(target)) return { type: 'pass' };
        if (p.isFocusEditTargetGenNode) {
            if (p.isCompactImageWidget && isNodeShellCompactGenPreviewHit(target)) {
                if (isNodeShellCompactPreviewControlHit(target)) return { type: 'stop' };
                return p.nodeDragBlocked
                    ? { type: 'focus-edit-open-prompt' }
                    : { type: 'focus-edit-deferred', mode: 'target', wasNewSource: false };
            }
            if (shouldSkipFocusEditTargetPrompt(target)) return { type: 'pass' };
            return p.nodeDragBlocked
                ? { type: 'focus-edit-open-prompt' }
                : { type: 'focus-edit-deferred', mode: 'target', wasNewSource: false };
        }
        if (p.isValidFocusEditSource) {
            return {
                type: 'focus-edit-deferred',
                mode: 'source',
                wasNewSource: p.focusEditActiveSourceNodeId !== p.nodeId,
            };
        }
    }

    if (p.storyboardCanvasPickBoardId) {
        if (isNodeShellFormOrContentEditableHit(target)) return { type: 'pass' };
        return {
            type: 'storyboard-pick',
            action: p.nodeId === p.storyboardCanvasPickBoardId ? 'cancel' : 'pick',
        };
    }

    if (p.compactRefCanvasPickTargetId) {
        if (p.button !== 0) return { type: 'pass' };
        if (isNodeShellFormOrContentEditableHit(target)) return { type: 'pass' };
        if (p.nodeId === p.compactRefCanvasPickTargetId) return { type: 'stop' };
        if (!p.compactRefCanvasPickEligible) return { type: 'pass' };
        return { type: 'reference-pick', shouldCancel: false };
    }

    const isPassiveTextNodeBody = isTextNodePassiveTextarea(target, p.nodeType);
    if (!isPassiveTextNodeBody && isNodeShellNativeFormControlHit(target)) return { type: 'stop' };
    if (isNodeShellGlobalPerspectiveViewerHit(target)) return { type: 'stop' };
    if (isNodeShellCropSelectHit(target)) return { type: 'stop' };
    if (isNodeShellMarkerLayerHit(target)) return { type: 'stop' };
    if (isNodeShellImageReorderThumbHit(target)) return { type: 'pass' };
    if (isNodeShellAudioStripInteractiveHit(target)) return { type: 'stop' };
    if (isNodeShellVideoTimelineInteractiveHit(target)) return { type: 'stop' };
    if (p.isAudioStripNode && isNodeShellAudioStripWaveformHit(target)) return { type: 'stop' };
    if (isGenSpeechPreviewOverlay(target, p.nodeType) && !p.isGenSpeechAudioStrip) {
        return { type: 'deferred-audio-wave' };
    }
    if (isGenMusicPreviewOverlay(target, p.nodeType) && !p.isGenMusicAudioStrip) {
        return { type: 'deferred-audio-wave' };
    }
    if (p.nodeType === 'text-node' && target.closest('[data-text-node-drag-overlay]')) {
        return { type: 'deferred-text-overlay' };
    }
    if (isNodeShellTableResizeHandleHit(target)) return { type: 'pass' };
    if (isNodeShellTableEditorChromeHit(target)) return { type: 'pass' };
    if (isNodeShellEditImageMoveHit(target)) return { type: 'stop' };
    if (isNodeShellNodeNameLabelHit(target)) {
        if (p.globalCanvasDoodleBrushOrEraser) return { type: 'pass' };
        if (!(p.ctrlKey || p.metaKey)) return { type: 'stop' };
    }
    if (
        (p.isCompactImageWidget || p.nodeType === 'gen-3d' || p.nodeType === 'world-3d') &&
        isNodeShellCompactGenPreviewHit(target) &&
        !(p.ctrlKey || p.metaKey)
    ) {
        if (p.isFocusEditTargetGenNode) return { type: 'pass' };
        if (isNodeShellCompactPreviewControlHit(target)) return { type: 'stop' };
        if (p.nodeDragBlocked) return { type: 'pass' };
        return { type: 'deferred-compact-preview' };
    }
    if (isNodeShellConnectorHit(target)) return { type: 'pass' };
    if (p.nodeDragBlocked) return { type: 'pass' };
    return { type: 'drag' };
}
