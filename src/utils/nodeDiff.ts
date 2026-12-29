/**
 * 【深度优化】节点差异计算工具
 * 
 * 用于Web Worker增量更新：只传递自上次计算以来发生变化的节点
 */

interface NodeSnapshot {
    id: string;
    x: number;
    y: number;
    width: number;
    height: number;
    type: string;
    isGenerating?: boolean;
}

interface NodeDiff {
    added: NodeSnapshot[];
    updated: NodeSnapshot[];
    removed: string[];
    unchanged: string[];
}

class NodeDiffCalculator {
    private lastSnapshot = new Map<string, NodeSnapshot>();
    
    /**
     * 计算节点差异
     */
    calculateDiff(currentNodes: NodeSnapshot[]): NodeDiff {
        const currentMap = new Map<string, NodeSnapshot>();
        currentNodes.forEach(node => currentMap.set(node.id, node));
        
        const added: NodeSnapshot[] = [];
        const updated: NodeSnapshot[] = [];
        const removed: string[] = [];
        const unchanged: string[] = [];
        
        // 检查新增和更新的节点
        currentMap.forEach((current, id) => {
            const last = this.lastSnapshot.get(id);
            if (!last) {
                added.push(current);
            } else if (this.hasChanged(last, current)) {
                updated.push(current);
            } else {
                unchanged.push(id);
            }
        });
        
        // 检查删除的节点
        this.lastSnapshot.forEach((_, id) => {
            if (!currentMap.has(id)) {
                removed.push(id);
            }
        });
        
        // 更新快照
        this.lastSnapshot = currentMap;
        
        return { added, updated, removed, unchanged };
    }
    
    /**
     * 检查节点是否发生变化
     */
    private hasChanged(last: NodeSnapshot, current: NodeSnapshot): boolean {
        return last.x !== current.x ||
               last.y !== current.y ||
               last.width !== current.width ||
               last.height !== current.height ||
               last.type !== current.type ||
               last.isGenerating !== current.isGenerating;
    }
    
    /**
     * 重置快照（用于全量更新）
     */
    reset(): void {
        this.lastSnapshot.clear();
    }
    
    /**
     * 获取当前快照大小
     */
    getSnapshotSize(): number {
        return this.lastSnapshot.size;
    }
}

export const nodeDiffCalculator = new NodeDiffCalculator();
export default nodeDiffCalculator;
