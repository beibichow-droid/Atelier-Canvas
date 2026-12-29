/**
 * 节点布局整理工具
 * 用于自动整理选中节点的位置
 */

import type { CanvasNode, Connection } from '../types';

interface LayoutOptions {
    spacing?: number; // 节点之间的间距
    columns?: number; // 每行的列数
    direction?: 'horizontal' | 'vertical'; // 排列方向
}

/**
 * 自动整理选中节点的布局
 * 按照网格方式排列节点
 */
export function autoLayoutNodes(
    nodes: CanvasNode[],
    selectedNodeIds: Set<string>,
    options: LayoutOptions = {}
): CanvasNode[] {
    const {
        spacing = 100, // 节点间距
        columns = 3,
        direction = 'horizontal'
    } = options;

    // 获取选中的节点
    const selectedNodes = nodes.filter(node => selectedNodeIds.has(node.id));

    if (selectedNodes.length === 0) {
        return nodes;
    }

    // 计算起始位置（使用选中节点的平均位置作为参考）
    const avgX = selectedNodes.reduce((sum, node) => sum + node.x, 0) / selectedNodes.length;
    const avgY = selectedNodes.reduce((sum, node) => sum + node.y, 0) / selectedNodes.length;

    // 计算每个节点的大小（使用更合理的估计值）
    const nodeWidth = 320;  // 节点宽度估计
    const nodeHeight = 280; // 节点高度估计（增加以避免重叠）

    // 按照网格方式重新排列节点
    const updatedNodes = nodes.map(node => {
        if (!selectedNodeIds.has(node.id)) {
            return node;
        }

        const index = selectedNodes.indexOf(node);
        let newX: number;
        let newY: number;

        if (direction === 'horizontal') {
            // 水平排列：从左到右，然后换行
            const row = Math.floor(index / columns);
            const col = index % columns;
            newX = avgX - (columns * (nodeWidth + spacing)) / 2 + col * (nodeWidth + spacing);
            newY = avgY - (Math.ceil(selectedNodes.length / columns) * (nodeHeight + spacing)) / 2 + row * (nodeHeight + spacing);
        } else {
            // 垂直排列：从上到下，然后换列
            const col = Math.floor(index / columns);
            const row = index % columns;
            newX = avgX - (Math.ceil(selectedNodes.length / columns) * (nodeWidth + spacing)) / 2 + col * (nodeWidth + spacing);
            newY = avgY - (columns * (nodeHeight + spacing)) / 2 + row * (nodeHeight + spacing);
        }

        return {
            ...node,
            x: Math.round(newX),
            y: Math.round(newY)
        };
    });

    return updatedNodes;
}

/**
 * 自动对齐选中节点
 * 按照树形结构排列节点，支持多个独立的工作流
 * 【修复】使用固定的保守尺寸估计，确保不重叠
 */
export function autoAlignNodes(
    nodes: CanvasNode[],
    selectedNodeIds: Set<string>,
    connections: Connection[]
): CanvasNode[] {
    const selectedNodes = nodes.filter(node => selectedNodeIds.has(node.id));

    if (selectedNodes.length === 0) {
        return nodes;
    }

    // 构建节点之间的连接关系（仅限于选中的节点）
    const nodeConnections = new Map<string, string[]>();
    const inDegree = new Map<string, number>();
    
    selectedNodes.forEach(node => {
        nodeConnections.set(node.id, []);
        inDegree.set(node.id, 0);
    });

    connections.forEach(conn => {
        if (selectedNodeIds.has(conn.from) && selectedNodeIds.has(conn.to)) {
            const targets = nodeConnections.get(conn.from) || [];
            targets.push(conn.to);
            nodeConnections.set(conn.from, targets);
            inDegree.set(conn.to, (inDegree.get(conn.to) || 0) + 1);
        }
    });

    // 【新增】找到所有独立的工作流（连通分量）
    const workflows: Set<string>[] = [];
    const visited = new Set<string>();

    function findWorkflow(startNodeId: string): Set<string> {
        const workflow = new Set<string>();
        const queue = [startNodeId];
        
        while (queue.length > 0) {
            const nodeId = queue.shift()!;
            if (workflow.has(nodeId)) continue;
            
            workflow.add(nodeId);
            
            // 向前查找（出度）
            const targets = nodeConnections.get(nodeId) || [];
            targets.forEach(targetId => {
                if (!workflow.has(targetId)) {
                    queue.push(targetId);
                }
            });
            
            // 向后查找（入度）
            connections.forEach(conn => {
                if (selectedNodeIds.has(conn.from) && selectedNodeIds.has(conn.to)) {
                    if (conn.to === nodeId && !workflow.has(conn.from)) {
                        queue.push(conn.from);
                    }
                }
            });
        }
        
        return workflow;
    }

    // 找到所有独立的工作流
    selectedNodes.forEach(node => {
        if (!visited.has(node.id)) {
            const workflow = findWorkflow(node.id);
            workflows.push(workflow);
            workflow.forEach(id => visited.add(id));
        }
    });

    console.log(`[autoAlignNodes] 检测到 ${workflows.length} 个独立工作流`);

    // 计算起始位置
    const avgX = selectedNodes.reduce((sum, node) => sum + node.x, 0) / selectedNodes.length;
    const avgY = selectedNodes.reduce((sum, node) => sum + node.y, 0) / selectedNodes.length;

    // 【优化】使用更合理的尺寸和间距，确保节点之间有足够空隙
    // 根据实际观察，节点通常在280-320px宽，150-200px高
    const nodeWidth = 380;      // 节点宽度
    const nodeHeight = 280;     // 节点高度（增加以避免重叠）
    const horizontalSpacing = 60;   // 同一层节点间的水平间距
    const verticalSpacing = 100;    // 层级间的额外间距（增加以避免重叠）

    // 为每个工作流分配层级
    const levels = new Map<string, number>();
    
    workflows.forEach((workflow, workflowIndex) => {
        const workflowNodes = Array.from(workflow);
        const workflowInDegree = new Map<string, number>();
        
        workflowNodes.forEach(nodeId => {
            workflowInDegree.set(nodeId, 0);
        });

        connections.forEach(conn => {
            if (workflow.has(conn.from) && workflow.has(conn.to)) {
                workflowInDegree.set(conn.to, (workflowInDegree.get(conn.to) || 0) + 1);
            }
        });

        // 从根节点开始分配层级
        const assignLevel = (nodeId: string, level: number) => {
            if (levels.has(nodeId)) {
                return;
            }
            levels.set(nodeId, level);

            const targets = nodeConnections.get(nodeId) || [];
            targets.forEach(targetId => {
                if (workflow.has(targetId)) {
                    assignLevel(targetId, level + 1);
                }
            });
        };

        workflowNodes.forEach(nodeId => {
            if (workflowInDegree.get(nodeId) === 0) {
                assignLevel(nodeId, 0);
            }
        });

        // 为未分配的节点分配层级
        workflowNodes.forEach(nodeId => {
            if (!levels.has(nodeId)) {
                assignLevel(nodeId, 0);
            }
        });
    });

    // 计算每层的节点数和位置
    const levelCounts = new Map<number, number>();
    const levelNodeIds = new Map<number, string[]>();  // 【新增】记录每层的节点ID顺序
    
    levels.forEach((level, nodeId) => {
        levelCounts.set(level, (levelCounts.get(level) || 0) + 1);
        if (!levelNodeIds.has(level)) {
            levelNodeIds.set(level, []);
        }
        levelNodeIds.get(level)!.push(nodeId);
    });

    // 【修复】计算每层的总宽度，确保节点不重叠
    const levelWidths = new Map<number, number>();
    levelCounts.forEach((count, level) => {
        // 总宽度 = 节点宽度 * 数量 + 间距 * (数量-1)
        const totalWidth = count * nodeWidth + Math.max(0, count - 1) * horizontalSpacing;
        levelWidths.set(level, totalWidth);
    });

    // 【修复】计算最大层级，用于确定基准Y位置
    const maxLevel = Math.max(...Array.from(levels.values()), 0);
    
    // 【修复】调整基准Y位置，使所有层级都能正确分布
    // 计算总高度需求：(nodeHeight + verticalSpacing) * maxLevel + nodeHeight
    const totalHeightNeeded = (nodeHeight + verticalSpacing) * maxLevel + nodeHeight;
    const baselineY = avgY - totalHeightNeeded / 2;

    // 【新增】为每层的节点预先计算位置索引
    const nodePositionIndex = new Map<string, number>();
    levelNodeIds.forEach((nodeIds, level) => {
        nodeIds.forEach((nodeId, index) => {
            nodePositionIndex.set(nodeId, index);
        });
    });

    // 更新节点位置
    const updatedNodes = nodes.map(node => {
        if (!selectedNodeIds.has(node.id)) {
            return node;
        }

        const level = levels.get(node.id) || 0;
        const count = levelCounts.get(level) || 1;
        const position = nodePositionIndex.get(node.id) || 0;  // 【修复】使用预先计算的位置
        const levelWidth = levelWidths.get(level) || 0;

        // 【修复】计算节点的左上角坐标
        // 1. 计算该层的起始X（使其居中）
        const levelStartX = avgX - levelWidth / 2;
        
        // 2. 计算该节点在该层的X坐标（左上角）
        const nodeLeftX = levelStartX + position * (nodeWidth + horizontalSpacing);
        
        // 3. 【修复】计算Y坐标，确保层级间有足够间距
        const newY = baselineY + level * (nodeHeight + verticalSpacing);

        console.log(`[autoAlignNodes] 节点 ${node.id.substring(0, 8)}: 层=${level}, 位置=${position}/${count}, X=${Math.round(nodeLeftX)}, Y=${Math.round(newY)}`);

        return {
            ...node,
            x: Math.round(nodeLeftX),
            y: Math.round(newY)
        };
    });

    return updatedNodes;
}
