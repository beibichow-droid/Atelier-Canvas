/**
 * SpatialIndex - 空间索引（简化版 R-tree）
 * 
 * 用于快速查询视口内的节点，避免 O(n) 遍历
 * 
 * 实现策略：
 * 1. 将画布划分为网格（Grid-based spatial hashing）
 * 2. 每个节点根据其边界框注册到对应的网格单元
 * 3. 查询时只检查与视口相交的网格单元
 * 
 * 时间复杂度：
 * - 插入/更新：O(1) 平均
 * - 查询：O(k) 其中 k 是结果数量
 * - 删除：O(1)
 */

interface BoundingBox {
    x: number;
    y: number;
    width: number;
    height: number;
}

interface SpatialNode {
    id: string;
    bounds: BoundingBox;
}

// 网格单元大小（世界坐标）
const CELL_SIZE = 500;

// 计算网格坐标
function getCellKey(x: number, y: number): string {
    const cellX = Math.floor(x / CELL_SIZE);
    const cellY = Math.floor(y / CELL_SIZE);
    return `${cellX},${cellY}`;
}

// 获取边界框覆盖的所有网格单元
function getCellsForBounds(bounds: BoundingBox): string[] {
    const cells: string[] = [];
    const minCellX = Math.floor(bounds.x / CELL_SIZE);
    const minCellY = Math.floor(bounds.y / CELL_SIZE);
    const maxCellX = Math.floor((bounds.x + bounds.width) / CELL_SIZE);
    const maxCellY = Math.floor((bounds.y + bounds.height) / CELL_SIZE);
    
    for (let cx = minCellX; cx <= maxCellX; cx++) {
        for (let cy = minCellY; cy <= maxCellY; cy++) {
            cells.push(`${cx},${cy}`);
        }
    }
    
    return cells;
}

// 检查两个边界框是否相交
function boundsIntersect(a: BoundingBox, b: BoundingBox): boolean {
    return !(
        a.x + a.width < b.x ||
        a.x > b.x + b.width ||
        a.y + a.height < b.y ||
        a.y > b.y + b.height
    );
}

class SpatialIndex {
    // 网格 -> 节点ID集合
    private grid = new Map<string, Set<string>>();
    // 节点ID -> 节点数据
    private nodes = new Map<string, SpatialNode>();
    // 节点ID -> 所在的网格单元
    private nodeCells = new Map<string, string[]>();
    
    /**
     * 插入或更新节点
     */
    insert(id: string, bounds: BoundingBox): void {
        // 如果节点已存在，先移除旧的
        if (this.nodes.has(id)) {
            this.remove(id);
        }
        
        const node: SpatialNode = { id, bounds };
        this.nodes.set(id, node);
        
        // 计算覆盖的网格单元
        const cells = getCellsForBounds(bounds);
        this.nodeCells.set(id, cells);
        
        // 注册到每个网格单元
        cells.forEach(cell => {
            if (!this.grid.has(cell)) {
                this.grid.set(cell, new Set());
            }
            this.grid.get(cell)!.add(id);
        });
    }
    
    /**
     * 更新节点位置（优化版，只在网格单元变化时重新注册）
     */
    update(id: string, bounds: BoundingBox): void {
        const existingNode = this.nodes.get(id);
        if (!existingNode) {
            this.insert(id, bounds);
            return;
        }
        
        // 计算新的网格单元
        const newCells = getCellsForBounds(bounds);
        const oldCells = this.nodeCells.get(id) || [];
        
        // 检查网格单元是否变化
        const cellsChanged = newCells.length !== oldCells.length ||
            newCells.some((cell, i) => cell !== oldCells[i]);
        
        // 更新边界
        existingNode.bounds = bounds;
        
        if (cellsChanged) {
            // 从旧的网格单元移除
            oldCells.forEach(cell => {
                this.grid.get(cell)?.delete(id);
                if (this.grid.get(cell)?.size === 0) {
                    this.grid.delete(cell);
                }
            });
            
            // 添加到新的网格单元
            newCells.forEach(cell => {
                if (!this.grid.has(cell)) {
                    this.grid.set(cell, new Set());
                }
                this.grid.get(cell)!.add(id);
            });
            
            this.nodeCells.set(id, newCells);
        }
    }
    
    /**
     * 移除节点
     */
    remove(id: string): void {
        const cells = this.nodeCells.get(id);
        if (cells) {
            cells.forEach(cell => {
                this.grid.get(cell)?.delete(id);
                if (this.grid.get(cell)?.size === 0) {
                    this.grid.delete(cell);
                }
            });
        }
        
        this.nodes.delete(id);
        this.nodeCells.delete(id);
    }
    
    /**
     * 查询与给定边界框相交的所有节点
     */
    query(bounds: BoundingBox): string[] {
        const result: string[] = [];
        const checked = new Set<string>();
        
        // 获取查询区域覆盖的网格单元
        const cells = getCellsForBounds(bounds);
        
        // 检查每个网格单元中的节点
        cells.forEach(cell => {
            const nodeIds = this.grid.get(cell);
            if (nodeIds) {
                nodeIds.forEach(id => {
                    // 避免重复检查
                    if (checked.has(id)) return;
                    checked.add(id);
                    
                    // 精确检查边界框相交
                    const node = this.nodes.get(id);
                    if (node && boundsIntersect(node.bounds, bounds)) {
                        result.push(id);
                    }
                });
            }
        });
        
        return result;
    }
    
    /**
     * 查询包含给定点的所有节点
     */
    queryPoint(x: number, y: number): string[] {
        const result: string[] = [];
        const cell = getCellKey(x, y);
        const nodeIds = this.grid.get(cell);
        
        if (nodeIds) {
            nodeIds.forEach(id => {
                const node = this.nodes.get(id);
                if (node) {
                    const b = node.bounds;
                    if (x >= b.x && x <= b.x + b.width &&
                        y >= b.y && y <= b.y + b.height) {
                        result.push(id);
                    }
                }
            });
        }
        
        return result;
    }
    
    /**
     * 获取节点边界
     */
    getBounds(id: string): BoundingBox | undefined {
        return this.nodes.get(id)?.bounds;
    }
    
    /**
     * 批量插入
     */
    insertBatch(items: Array<{ id: string; bounds: BoundingBox }>): void {
        items.forEach(item => {
            this.insert(item.id, item.bounds);
        });
    }
    
    /**
     * 清空索引
     */
    clear(): void {
        this.grid.clear();
        this.nodes.clear();
        this.nodeCells.clear();
    }
    
    /**
     * 获取统计信息
     */
    getStats(): { nodes: number; cells: number; avgNodesPerCell: number } {
        let totalNodesInCells = 0;
        this.grid.forEach(set => {
            totalNodesInCells += set.size;
        });
        
        return {
            nodes: this.nodes.size,
            cells: this.grid.size,
            avgNodesPerCell: this.grid.size > 0 ? totalNodesInCells / this.grid.size : 0,
        };
    }
}

// 单例导出
export const spatialIndex = new SpatialIndex();
export default spatialIndex;

// 导出类型
export type { BoundingBox, SpatialNode };
