import React, { memo } from 'react';
import './CanvasNodeSelectionFrame.css';

interface CanvasNodeSelectionFrameProps {
    nodeType: string;
}

const MEDIA_ALIGNED_SELECTION_TYPES = new Set([
    'input-image',
    'gen-image',
    'gen-video',
    'jimeng-super-resolution',
]);

/**
 * qiaodomayi-style media selection chrome.
 *
 * It is always mounted for supported media nodes so pointer-down can reveal it
 * synchronously before a large canvas React tree finishes committing.
 */
function CanvasNodeSelectionFrameComponent({ nodeType }: CanvasNodeSelectionFrameProps) {
    const mediaAligned = MEDIA_ALIGNED_SELECTION_TYPES.has(nodeType);

    return (
        <div
            className="canvas-node-selection-frame"
            data-node-selection-frame
            data-media-aligned={mediaAligned ? 'true' : 'false'}
            aria-hidden
        />
    );
}

export const CanvasNodeSelectionFrame = memo(CanvasNodeSelectionFrameComponent);
