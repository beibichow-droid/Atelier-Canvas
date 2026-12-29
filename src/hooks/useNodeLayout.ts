/**
 * 节点布局整理钩子
 */

import { useCallback } from 'react';
import { autoLayoutNodes, autoAlignNodes } from '../utils/nodeLayout';
import type { CanvasNode, Connection } from '../types';

interface UseNodeLayoutParams {
    nodes: CanvasNode[];
    connections: Connection[];
    selectedNodeIds: Set<string>;
    setNodes: React.Dispatch<React.SetStateAction<CanvasNode[]>>;
}

export const useNodeLayout = ({
    nodes,
    connections,
    selectedNodeIds,
    setNodes,
}: UseNodeLayoutParams) => {
    /**
     * 自动整理选中节点（网格布局）
     */
    const autoLayout = useCallback(() => {
        if (selectedNodeIds.size === 0) {
            console.warn('[useNodeLayout] 没有选中任何节点');
            return;
        }

        const layoutedNodes = autoLayoutNodes(nodes, selectedNodeIds, {
            spacing: 100, // 节点间距
            columns: 3,
            direction: 'horizontal'
        });

        setNodes(layoutedNodes);
        console.log(`[useNodeLayout] 已整理 ${selectedNodeIds.size} 个节点`);
    }, [nodes, selectedNodeIds, setNodes]);

    /**
     * 自动对齐选中节点（树形布局）
     */
    const autoAlign = useCallback(() => {
        if (selectedNodeIds.size === 0) {
            console.warn('[useNodeLayout] 没有选中任何节点');
            return;
        }

        const alignedNodes = autoAlignNodes(nodes, selectedNodeIds, connections);

        setNodes(alignedNodes);
        console.log(`[useNodeLayout] 已对齐 ${selectedNodeIds.size} 个节点`);
    }, [nodes, selectedNodeIds, connections, setNodes]);

    /**
     * 【新增】智能自动整理
     * 根据选中节点的连接情况，自动选择最合适的布局方式
     */
    const smartAutoLayout = useCallback(() => {
        if (selectedNodeIds.size === 0) {
            console.warn('[useNodeLayout] 没有选中任何节点');
            return;
        }

        // 统计选中节点之间的连接数
        let connectionCount = 0;
        connections.forEach(conn => {
            if (selectedNodeIds.has(conn.from) && selectedNodeIds.has(conn.to)) {
                connectionCount++;
            }
        });

        // 计算连接密度
        const maxPossibleConnections = selectedNodeIds.size * (selectedNodeIds.size - 1);
        const connectionDensity = maxPossibleConnections > 0 ? connectionCount / maxPossibleConnections : 0;

        console.log(`[useNodeLayout] 连接数: ${connectionCount}, 连接密度: ${(connectionDensity * 100).toFixed(2)}%`);

        // 【智能决策】
        // 如果连接密度 > 20% 或者有明显的树形结构，使用树形布局
        // 否则使用网格布局
        if (connectionDensity > 0.2 || connectionCount > selectedNodeIds.size * 0.5) {
            console.log('[useNodeLayout] 检测到工作流结构，使用树形布局');
            autoAlign();
        } else {
            console.log('[useNodeLayout] 使用网格布局');
            autoLayout();
        }
    }, [nodes, selectedNodeIds, connections, setNodes, autoLayout, autoAlign]);

    return {
        autoLayout,
        autoAlign,
        smartAutoLayout,
    };
};
