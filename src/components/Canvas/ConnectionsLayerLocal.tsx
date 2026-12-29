/**
 * ConnectionsLayerLocal - 使用本地坐标的连接线层
 * 
 * 与原版ConnectionsLayer的区别：
 * - 使用画布本地坐标而非屏幕坐标
 * - 放置在变换容器内，随节点一起变换
 * - 拖动画布时不触发重渲染（view.x/y变化不影响）
 */

import React, { memo, useMemo } from 'react';
import type { CanvasNode, Connection } from '../../types';
import {
    buildConnectionPathD,
    buildNodeIncomingConnectionCounts,
    buildNodeOutgoingConnectionCounts,
    buildNodeOutgoingDistinctTargetCounts,
} from '../../utils/connectionPathConfig';

interface ConnectionsLayerLocalProps {
    connections: Connection[];
    nodes: CanvasNode[];
    view: { zoom: number };  // 只需要zoom用于视口剔除
    viewportWidth: number;
    viewportHeight: number;
    viewOffset: { x: number; y: number };  // 用于视口剔除计算
    selectedNodeId: string | null;
    selectedNodeIds: Set<string>;
    isDark: boolean;
    onDeleteConnection: (connectionId: string) => void;
}

interface ConnectionData {
    conn: Connection;
    startX: number;
    startY: number;
    endX: number;
    endY: number;
    pathD: string;
    midX: number;
    midY: number;
    isRelatedToSelected: boolean;
}

// 单条连接线组件
const ConnectionLine = memo<{
    data: ConnectionData;
    isDark: boolean;
    onDelete: () => void;
}>(({ data, isDark, onDelete }) => {
    const { pathD, isRelatedToSelected } = data;
    const gradientId = `flow-gradient-local-${data.conn.id}`;
    
    return (
        <g 
            className="connection-group"
            style={{ 
                opacity: isRelatedToSelected ? 1 : 0.5,
                transition: 'opacity 0.15s ease'
            }}
        >
            {/* 渐变定义 */}
            <defs>
                <linearGradient id={gradientId} x1="0%" y1="0%" x2="100%" y2="0%">
                    {/* 连接线渐变：暗色模式下改为白色，亮色模式下为深灰色 */}
                    <stop offset="0%" stopColor={isDark ? '#ffffff' : '#0f172a'} stopOpacity="0.3" />
                    <stop offset="50%" stopColor={isDark ? '#ffffff' : '#0f172a'} stopOpacity="0.9" />
                    <stop offset="100%" stopColor={isDark ? '#ffffff' : '#0f172a'} stopOpacity="0.3" />
                </linearGradient>
            </defs>
            
            {/* 主连接线 */}
            <path
                d={pathD}
                stroke={`url(#${gradientId})`}
                strokeWidth={3.5}
                fill="none"
                style={{ pointerEvents: 'stroke', cursor: 'pointer' }}
                onDoubleClick={(e) => {
                    e.stopPropagation();
                    e.preventDefault();
                    onDelete();
                }}
                onContextMenu={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    onDelete();
                }}
            />
        </g>
    );
}, (prev, next) => {
    if (prev.data.conn.id !== next.data.conn.id) return false;
    if (prev.data.pathD !== next.data.pathD) return false;
    if (prev.data.isRelatedToSelected !== next.data.isRelatedToSelected) return false;
    if (prev.isDark !== next.isDark) return false;
    return true;
});

// 主组件
const ConnectionsLayerLocalComponent: React.FC<ConnectionsLayerLocalProps> = ({
    connections,
    nodes,
    view,
    viewportWidth,
    viewportHeight,
    viewOffset,
    selectedNodeId,
    selectedNodeIds,
    isDark,
    onDeleteConnection
}) => {
    // 极小缩放优化：缩放小于0.15时，简化连接线渲染
    const isTinyZoom = view.zoom <= 0.15;
    
    // 创建节点Map用于快速查找
    const nodesMap = useMemo(() => {
        const map = new Map<string, CanvasNode>();
        nodes.forEach(node => map.set(node.id, node));
        return map;
    }, [nodes]);
    
    // 极小缩放时，使用简化的直线渲染
    if (isTinyZoom) {
        return (
            <svg
                className="connections-layer-local"
                style={{
                    position: 'absolute',
                    top: 0,
                    left: 0,
                    width: '100%',
                    height: '100%',
                    pointerEvents: 'none',
                    overflow: 'visible',
                }}
            >
                {connections.map(conn => {
                    const fromNode = nodesMap.get(conn.from);
                    const toNode = nodesMap.get(conn.to);
                    if (!fromNode || !toNode) return null;
                    
                    const startX = fromNode.x + fromNode.width;
                    const startY = fromNode.y + fromNode.height / 2;
                    const endX = toNode.x;
                    const endY = toNode.y + toNode.height / 2;
                    
                    return (
                        <line
                            key={conn.id}
                            x1={startX}
                            y1={startY}
                            x2={endX}
                            y2={endY}
                            // 极小缩放下的简化直线，同样使用白色/深灰色
                            stroke={isDark ? '#ffffff' : '#0f172a'}
                            strokeWidth={1}
                            opacity={0.3}
                        />
                    );
                })}
            </svg>
        );
    }
    
    // 计算所有连接线数据（使用本地坐标）
    const incomingCountByNodeId = useMemo(
        () => buildNodeIncomingConnectionCounts(connections),
        [connections],
    );
    const distinctOutgoingTargetsByNodeId = useMemo(
        () => buildNodeOutgoingDistinctTargetCounts(connections),
        [connections],
    );
    const outgoingCountByNodeId = useMemo(
        () => buildNodeOutgoingConnectionCounts(connections),
        [connections],
    );

    const connectionDataList = useMemo(() => {
        const result: ConnectionData[] = [];
        
        for (const conn of connections) {
            const fromNode = nodesMap.get(conn.from);
            const toNode = nodesMap.get(conn.to);
            if (!fromNode || !toNode) continue;
            
            // 使用本地坐标（不乘以zoom，不加offset）
            // 连接点的实际中心位置：
            // - 输出连接点：right: -0.45rem, width: 0.9rem，中心在节点右边缘
            // - 输入连接点：left: -0.25rem, width: 0.5rem，中心在节点左边缘
            // 连接点的中心位置就是节点边缘，不需要额外偏移
            
            // 起点：源节点右边缘中心（世界坐标）
            const startX = fromNode.x + fromNode.width;
            const startY = fromNode.y + fromNode.height / 2;
            // 终点：目标节点左边缘中心（世界坐标）
            const endX = toNode.x;
            const endY = toNode.y + toNode.height / 2;
            
            // 视口剔除（转换为屏幕坐标检查）
            const screenStartX = startX * view.zoom + viewOffset.x;
            const screenStartY = startY * view.zoom + viewOffset.y;
            const screenEndX = endX * view.zoom + viewOffset.x;
            const screenEndY = endY * view.zoom + viewOffset.y;
            
            const buffer = 100;
            const minX = Math.min(screenStartX, screenEndX);
            const maxX = Math.max(screenStartX, screenEndX);
            const minY = Math.min(screenStartY, screenEndY);
            const maxY = Math.max(screenStartY, screenEndY);
            
            const isVisible = !(
                maxX < -buffer ||
                minX > viewportWidth + buffer ||
                maxY < -buffer ||
                minY > viewportHeight + buffer
            );
            
            if (!isVisible) continue;

            const targetIncomingCount = incomingCountByNodeId.get(conn.to) ?? 1;
            const sourceOutgoingCount = outgoingCountByNodeId.get(conn.from) ?? 1;
            const sourceDistinctOutgoingTargets = distinctOutgoingTargetsByNodeId.get(conn.from) ?? 1;
            const pathD = buildConnectionPathD(startX, startY, endX, endY, {
                targetIncomingCount,
                sourceOutgoingCount,
                sourceDistinctOutgoingTargets,
                fromNodeId: conn.from,
                toNodeId: conn.to,
            });
            
            // 中点
            const midX = (startX + endX) / 2;
            const midY = (startY + endY) / 2;
            
            // 是否与选中节点相关
            const isRelatedToSelected = selectedNodeId === conn.from || 
                                       selectedNodeId === conn.to ||
                                       selectedNodeIds.has(conn.from) || 
                                       selectedNodeIds.has(conn.to);
            
            result.push({
                conn,
                startX,
                startY,
                endX,
                endY,
                pathD,
                midX,
                midY,
                isRelatedToSelected,
            });
        }
        
        // 将选中的连接放到最后渲染
        result.sort((a, b) => {
            if (a.isRelatedToSelected && !b.isRelatedToSelected) return 1;
            if (!a.isRelatedToSelected && b.isRelatedToSelected) return -1;
            return 0;
        });
        
        return result;
    }, [connections, nodesMap, incomingCountByNodeId, outgoingCountByNodeId, distinctOutgoingTargetsByNodeId, view.zoom, viewportWidth, viewportHeight, viewOffset.x, viewOffset.y, selectedNodeId, selectedNodeIds]);
    
    return (
        <>
            {connectionDataList.map(data => (
                <ConnectionLine
                    key={data.conn.id}
                    data={data}
                    isDark={isDark}
                    onDelete={() => onDeleteConnection(data.conn.id)}
                />
            ))}
        </>
    );
};

// 自定义比较函数 - 忽略viewOffset变化（视口剔除可以稍微延迟）
const arePropsEqual = (prev: ConnectionsLayerLocalProps, next: ConnectionsLayerLocalProps): boolean => {
    if (prev.connections !== next.connections) return false;
    if (prev.nodes !== next.nodes) return false;
    // 只比较zoom，忽略viewOffset（拖动时不重渲染）
    if (prev.view.zoom !== next.view.zoom) return false;
    if (prev.viewportWidth !== next.viewportWidth || prev.viewportHeight !== next.viewportHeight) return false;
    if (prev.selectedNodeId !== next.selectedNodeId) return false;
    if (prev.selectedNodeIds !== next.selectedNodeIds) return false;
    if (prev.isDark !== next.isDark) return false;
    return true;
};

export const ConnectionsLayerLocal = memo(ConnectionsLayerLocalComponent, arePropsEqual);

export default ConnectionsLayerLocal;
