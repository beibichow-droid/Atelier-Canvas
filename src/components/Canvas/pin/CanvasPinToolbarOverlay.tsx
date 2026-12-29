import React, { useRef } from 'react';
import type { CanvasNode } from '../../../types';
import { isPinnableNode, parseColorPins, PIN_TOOLBAR_NODE_TYPES } from '../../../utils/canvasColorPins';
import { canvasCapsuleToolbarClass } from '../../../utils/selectionFrameStyles';
import { useApplyCanvasLockedUiScale } from '../../../hooks/useApplyCanvasLockedUiScale';
import { CanvasPinTrigger } from './CanvasPinTrigger';

/** Fallback Pin control for selected nodes that do not already have a capsule toolbar. */
export function CanvasPinToolbarOverlay({
    node,
    isSelected,
    isDark,
}: {
    node: CanvasNode;
    isSelected: boolean;
    isDark: boolean;
}) {
    const zoomCompRef = useRef<HTMLDivElement | null>(null);
    const show =
        isSelected &&
        node.type !== 'custom-agent' &&
        node.type !== 'storyboard-node' &&
        node.type !== 'storyboard-chart-node' &&
        node.type !== 'table-editor-node' &&
        isPinnableNode(node) &&
        !PIN_TOOLBAR_NODE_TYPES.has(node.type);
    useApplyCanvasLockedUiScale(zoomCompRef, '50% 100%', show);
    if (!show) return null;
    return (
        <div
            className="pointer-events-auto absolute left-1/2 bottom-full z-[120] -translate-x-1/2"
            data-canvas-pin-ui="overlay"
            style={{ marginBottom: 12 }}
            onClick={(event) => event.stopPropagation()}
            onPointerDown={(event) => event.stopPropagation()}
            onMouseDown={(event) => event.stopPropagation()}
        >
            <div ref={zoomCompRef} style={{ transition: 'none', willChange: 'transform' }}>
                <div data-canvas-pin-toolbar="" className={`flex items-center overflow-visible ${canvasCapsuleToolbarClass(isDark)}`}>
                    <CanvasPinTrigger
                        nodeIds={[node.id]}
                        pins={parseColorPins(node)}
                        isDark={isDark}
                    />
                </div>
            </div>
        </div>
    );
}
