/**
 * 打组氛围底色：挂在连线层之下、节点壳之上的兄弟层，不拦截点击。
 *
 * 必须与连线 SVG 同属 canvas-world、且 z-index 低于连线（SVG z=1）。
 * 若放进 canvas-content（z=10），氛围底会盖住组内连线。
 */

import React, { memo, useMemo } from 'react';
import type { NodeGroup, CanvasNode } from '../../types';
import { getGroupFrameBounds } from '../../utils/groupHelpers';
import {
    groupFrameFillColor,
    groupFrameBorderColor,
    groupFrameHoverBorderColor,
    groupFrameSelectedBorderColor,
} from '../../utils/selectionFrameStyles';
import { useHoveredGroupId } from '../../utils/hoveredGroupStore';
import './CanvasNodeSelectionFrame.css';

export interface GroupFrameBackgroundLayerProps {
    groups: NodeGroup[];
    nodes: CanvasNode[];
    isDark?: boolean;
    /** 点击组内空白选中后，边框使用与选中节点相同的描边 */
    selectedGroupId?: string | null;
}

const GroupFrameBackgroundLayerComponent: React.FC<GroupFrameBackgroundLayerProps> = ({
    groups,
    nodes,
    isDark = false,
    selectedGroupId = null,
}) => {
    const hoveredGroupId = useHoveredGroupId();
    const items = useMemo(() => {
        return groups
            .filter((g) => !g.collapsed)
            .map((group) => {
                const isSelected = selectedGroupId === group.id;
                const isHovered = hoveredGroupId === group.id;
                const border = isSelected
                    ? groupFrameSelectedBorderColor(group.color, isDark)
                    : isHovered
                      ? groupFrameHoverBorderColor(group.color, isDark)
                      : groupFrameBorderColor(group.color, isDark);
                return {
                    id: group.id,
                    bounds: getGroupFrameBounds(group, nodes),
                    fill: groupFrameFillColor(group.color, isDark),
                    border,
                    isSelected,
                };
            });
    }, [groups, nodes, isDark, selectedGroupId, hoveredGroupId]);

    if (items.length === 0) return null;

    return (
        <div
            className="absolute inset-0 pointer-events-none"
            style={{ zIndex: 0, left: 0, top: 0, width: '100%', height: '100%' }}
        >
            {items.map((item) => (
                <div
                    key={item.id}
                    className={`absolute rounded-2xl pointer-events-none${
                        item.isSelected ? ' group-frame-selected' : ''
                    }`}
                    data-group-frame-bg={item.id}
                    data-group-selected={item.isSelected ? 'true' : undefined}
                    style={{
                        left: item.bounds.x,
                        top: item.bounds.y,
                        width: item.bounds.width,
                        height: item.bounds.height,
                        backgroundColor: item.fill,
                        border: `${item.isSelected ? 2 : 1}px solid ${item.border}`,
                        boxSizing: 'border-box',
                    }}
                />
            ))}
        </div>
    );
};

export const GroupFrameBackgroundLayer = memo(GroupFrameBackgroundLayerComponent);
