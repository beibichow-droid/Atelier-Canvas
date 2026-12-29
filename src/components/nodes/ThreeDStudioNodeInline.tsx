import React, { useCallback, useState } from 'react';
import type { CanvasNode } from '../../types';
import { StudioCoverSurface } from '../../features/threeD/ThreeDNodeSurface';
import { makeStudioEntry, openThreeDOverlay } from '../../features/threeD/threeDOverlayStore';
import { isThreedMeta, readThreeDSettings } from '../../features/threeD/threeDModel';

interface ThreeDStudioNodeInlineProps {
    node: CanvasNode;
    isDark: boolean;
    viewZoom?: number;
}

export function ThreeDStudioNodeInline({ node, viewZoom = 1 }: ThreeDStudioNodeInlineProps) {
    const [entering, setEntering] = useState(false);
    const threeD = readThreeDSettings(node.settings);
    const snapshot = threeD.sourceSnapshot || threeD.meta;

    const enterStudio = useCallback(() => {
        if (!snapshot || !isThreedMeta(snapshot)) return;
        setEntering(true);
        openThreeDOverlay(
            makeStudioEntry({
                studioNodeId: node.id,
                sourceNodeId: threeD.sourceNodeId || node.id,
                sourceKind: threeD.sourceKind || 'world-scene',
                sourceSnapshot: snapshot,
                title: node.nodeName || snapshot.display_name || '3D Studio',
            }),
        );
        window.setTimeout(() => setEntering(false), 400);
    }, [node.id, node.nodeName, snapshot, threeD.sourceKind, threeD.sourceNodeId]);

    return (
        <div className="h-full w-full overflow-hidden rounded-2xl bg-[#0D0D0D]">
            <StudioCoverSurface entering={entering} onEnterStudio={snapshot ? enterStudio : undefined} zoom={viewZoom} />
        </div>
    );
}
