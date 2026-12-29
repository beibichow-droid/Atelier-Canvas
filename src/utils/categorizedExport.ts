/**
 * 分类导出工具 - 类似 ComfyUI 的分类保存功能
 * 支持按节点类型、时间戳等方式自动分类导出
 */

import type { CanvasNode, Connection, NodeGroup } from '../types';
import { getNodeTypeName } from './nodeFactory';

export type ExportCategoryMode = 'by-type' | 'by-time' | 'by-group' | 'flat';

export interface CategoryExportOptions {
    mode: ExportCategoryMode;
    includeAssets?: boolean;
    groupByDate?: boolean; // 按日期分组（仅在 by-time 模式下有效）
}

export interface CategoryExportResult {
    structure: Record<string, {
        nodes: CanvasNode[];
        connections: Connection[];
        nodeIds: string[];
    }>;
    metadata: {
        mode: ExportCategoryMode;
        totalNodes: number;
        totalConnections: number;
        categories: string[];
        timestamp: string;
    };
}

/**
 * 获取节点的分类键
 */
function getNodeCategory(node: CanvasNode, mode: ExportCategoryMode): string {
    switch (mode) {
        case 'by-type':
            return getNodeTypeName(node.type);
        
        case 'by-time':
            // 使用节点创建时间或当前时间
            const timestamp = new Date().toISOString();
            return timestamp.split('T')[0]; // YYYY-MM-DD
        
        case 'by-group':
            // 这个会在外部处理
            return 'default';
        
        case 'flat':
        default:
            return 'all';
    }
}

/**
 * 按指定方式分类导出节点和连接
 */
export function categorizeExport(
    nodes: CanvasNode[],
    connections: Connection[],
    groups: NodeGroup[],
    options: CategoryExportOptions
): CategoryExportResult {
    const structure: Record<string, {
        nodes: CanvasNode[];
        connections: Connection[];
        nodeIds: string[];
    }> = {};

    const categories = new Set<string>();

    // 处理按分组导出
    if (options.mode === 'by-group' && groups.length > 0) {
        // 为每个分组创建一个类别
        groups.forEach(group => {
            const groupNodes = nodes.filter(n => group.nodeIds.includes(n.id));
            const groupConnections = connections.filter(conn =>
                group.nodeIds.includes(conn.from) && group.nodeIds.includes(conn.to)
            );

            structure[group.name] = {
                nodes: groupNodes,
                connections: groupConnections,
                nodeIds: group.nodeIds,
            };

            categories.add(group.name);
        });

        // 处理未分组的节点
        const groupedNodeIds = new Set(groups.flatMap(g => g.nodeIds));
        const ungroupedNodes = nodes.filter(n => !groupedNodeIds.has(n.id));

        if (ungroupedNodes.length > 0) {
            const ungroupedConnections = connections.filter(conn =>
                !groupedNodeIds.has(conn.from) && !groupedNodeIds.has(conn.to)
            );

            structure['未分组'] = {
                nodes: ungroupedNodes,
                connections: ungroupedConnections,
                nodeIds: ungroupedNodes.map(n => n.id),
            };

            categories.add('未分组');
        }
    } else {
        // 处理其他分类方式
        nodes.forEach(node => {
            const category = getNodeCategory(node, options.mode);
            categories.add(category);

            if (!structure[category]) {
                structure[category] = {
                    nodes: [],
                    connections: [],
                    nodeIds: [],
                };
            }

            structure[category].nodes.push(node);
            structure[category].nodeIds.push(node.id);
        });

        // 为每个类别分配相关的连接
        categories.forEach(category => {
            const categoryNodeIds = new Set(structure[category].nodeIds);
            structure[category].connections = connections.filter(conn =>
                categoryNodeIds.has(conn.from) && categoryNodeIds.has(conn.to)
            );
        });
    }

    return {
        structure,
        metadata: {
            mode: options.mode,
            totalNodes: nodes.length,
            totalConnections: connections.length,
            categories: Array.from(categories).sort(),
            timestamp: new Date().toISOString(),
        },
    };
}

/**
 * 生成分类导出的文件夹结构描述
 */
export function generateCategoryStructure(result: CategoryExportResult): string {
    const lines: string[] = [];
    lines.push(`📦 分类导出结构 (${result.metadata.mode})`);
    lines.push(`生成时间: ${result.metadata.timestamp}`);
    lines.push(`总节点数: ${result.metadata.totalNodes}`);
    lines.push(`总连接数: ${result.metadata.totalConnections}`);
    lines.push('');
    lines.push('📁 文件夹结构:');

    result.metadata.categories.forEach(category => {
        const data = result.structure[category];
        lines.push(`├── ${category}/`);
        lines.push(`│   ├── nodes.json (${data.nodes.length} 个节点)`);
        lines.push(`│   ├── connections.json (${data.connections.length} 个连接)`);
        lines.push(`│   └── metadata.json`);
    });

    lines.push('');
    lines.push('📊 分类详情:');
    result.metadata.categories.forEach(category => {
        const data = result.structure[category];
        lines.push(`  • ${category}: ${data.nodes.length} 个节点, ${data.connections.length} 个连接`);
    });

    return lines.join('\n');
}

/**
 * 为分类导出生成 JSON 数据
 */
export function generateCategoryExportJSON(result: CategoryExportResult): Record<string, unknown> {
    const output: Record<string, unknown> = {};

    result.metadata.categories.forEach(category => {
        const data = result.structure[category];
        output[category] = {
            nodes: data.nodes,
            connections: data.connections,
            metadata: {
                nodeCount: data.nodes.length,
                connectionCount: data.connections.length,
                nodeTypes: [...new Set(data.nodes.map(n => n.type))],
            },
        };
    });

    return {
        _metadata: result.metadata,
        categories: output,
    };
}

/**
 * 获取推荐的导出模式
 */
export function getRecommendedExportMode(nodes: CanvasNode[], groups: NodeGroup[]): ExportCategoryMode {
    // 如果有分组，优先推荐按分组导出
    if (groups.length > 0) {
        return 'by-group';
    }

    // 统计节点类型数量
    const typeCount = new Map<string, number>();
    nodes.forEach(node => {
        const type = getNodeTypeName(node.type);
        typeCount.set(type, (typeCount.get(type) || 0) + 1);
    });

    // 如果节点类型多于 3 种，推荐按类型分类
    if (typeCount.size > 3) {
        return 'by-type';
    }

    // 默认按类型分类
    return 'by-type';
}
