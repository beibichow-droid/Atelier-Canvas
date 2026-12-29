import type { ReactNode, Ref } from 'react';
import { DenseOverviewLabelCanvas } from './DenseOverviewLabelCanvas';

/** canvas-content sits above connection SVG (z=1) and group atmosphere (z=0). */
export const CANVAS_WORLD_CONTENT_Z_INDEX = 10;

/**
 * Commercial canvas world stack: atmosphere → wires → node content.
 * Group fills must stay siblings of the connection SVG, never inside canvas-content.
 */
export function CanvasWorldStack({
    canvasContentRef,
    groupBackground,
    connections,
    children,
}: {
    canvasContentRef: Ref<HTMLDivElement>;
    groupBackground: ReactNode;
    connections: ReactNode;
    children: ReactNode;
}) {
    return (
        <>
            <div
                data-canvas-world-layer="back"
                className="pointer-events-none absolute inset-0"
                style={{ zIndex: 0, transformOrigin: '0 0' }}
            >
                {groupBackground}
            </div>
            {/* 静态连线挂这里：屏幕尺寸 + translate，不进世界层的 scale。 */}
            <div
                id="canvas-static-connections-host"
                className="pointer-events-none absolute inset-0"
                style={{ zIndex: 1 }}
            />
            <div
                data-canvas-world-layer="front"
                className="pointer-events-none absolute inset-0"
                style={{ zIndex: CANVAS_WORLD_CONTENT_Z_INDEX, transformOrigin: '0 0' }}
            >
                {connections}
                <div
                    ref={canvasContentRef}
                    className="canvas-content"
                    style={{
                        position: 'relative',
                        zIndex: CANVAS_WORLD_CONTENT_Z_INDEX,
                        pointerEvents: 'auto',
                    }}
                >
                    {children}
                </div>
            </div>
            {/* 远景节点标题：屏幕尺寸单层 canvas，不进世界层 scale，缩放时不隐藏也不逐帧重栅格化文字。 */}
            <div
                id="canvas-dense-labels-host"
                className="pointer-events-none absolute inset-0"
                style={{ zIndex: CANVAS_WORLD_CONTENT_Z_INDEX + 1 }}
            >
                <DenseOverviewLabelCanvas />
            </div>
        </>
    );
}
