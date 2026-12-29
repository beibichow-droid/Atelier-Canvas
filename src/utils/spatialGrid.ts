/**
 * 【深度工程优化】空间网格索引
 * 
 * 将连接线按屏幕空间划分为网格，优化Canvas模式下的命中测试
 */

interface GridCell {
    connectionIds: Set<string>;
}

interface ConnectionBounds {
    connectionId: string;
    minX: number;
    minY: number;
    maxX: number;
    maxY: number;
}

class SpatialGrid {
    private grid: Map<string, GridCell> = new Map();
    private cellSize: number = 100; // 网格大小（像素）
    private view: { x: number; y: number; zoom: number } = { x: 0, y: 0, zoom: 1 };
    
    /**
     * 根据坐标获取网格键
     */
    private getCellKey(x: number, y: number): string {
        const gridX = Math.floor(x / this.cellSize);
        const gridY = Math.floor(y / this.cellSize);
        return `${gridX},${gridY}`;
    }
    
    /**
     * 获取连接线覆盖的所有网格键
     */
    private getCellKeysForConnection(bounds: ConnectionBounds): string[] {
        const keys: string[] = [];
        const minGridX = Math.floor(bounds.minX / this.cellSize);
        const maxGridX = Math.floor(bounds.maxX / this.cellSize);
        const minGridY = Math.floor(bounds.minY / this.cellSize);
        const maxGridY = Math.floor(bounds.maxY / this.cellSize);
        
        for (let x = minGridX; x <= maxGridX; x++) {
            for (let y = minGridY; y <= maxGridY; y++) {
                keys.push(`${x},${y}`);
            }
        }
        
        return keys;
    }
    
    /**
     * 更新视图（用于动态调整网格大小）
     */
    updateView(view: { x: number; y: number; zoom: number }): void {
        this.view = view;
        // 【优化】根据缩放级别动态调整网格大小
        // 缩放越大，网格越小（更精确）
        // 缩放越小，网格越大（覆盖更多区域）
        this.cellSize = Math.max(50, Math.min(200, 100 / view.zoom));
    }
    
    /**
     * 添加连接线到网格
     */
    addConnection(bounds: ConnectionBounds): void {
        const keys = this.getCellKeysForConnection(bounds);
        
        keys.forEach(key => {
            if (!this.grid.has(key)) {
                this.grid.set(key, { connectionIds: new Set() });
            }
            
            const cell = this.grid.get(key)!;
            cell.connectionIds.add(bounds.connectionId);
        });
    }
    
    /**
     * 从网格中移除连接线
     */
    removeConnection(connectionId: string): void {
        this.grid.forEach(cell => {
            cell.connectionIds.delete(connectionId);
        });
    }
    
    /**
     * 清空网格
     */
    clear(): void {
        this.grid.clear();
    }
    
    /**
     * 查询指定坐标附近的连接线
     */
    query(x: number, y: number, radius: number = 20): Set<string> {
        const result = new Set<string>();
        const minX = x - radius;
        const maxX = x + radius;
        const minY = y - radius;
        const maxY = y + radius;
        
        const minGridX = Math.floor(minX / this.cellSize);
        const maxGridX = Math.floor(maxX / this.cellSize);
        const minGridY = Math.floor(minY / this.cellSize);
        const maxGridY = Math.floor(maxY / this.cellSize);
        
        for (let gridX = minGridX; gridX <= maxGridX; gridX++) {
            for (let gridY = minGridY; gridY <= maxGridY; gridY++) {
                const key = `${gridX},${gridY}`;
                const cell = this.grid.get(key);
                
                if (cell) {
                    cell.connectionIds.forEach(id => result.add(id));
                }
            }
        }
        
        return result;
    }
    
    /**
     * 获取统计信息
     */
    getStats(): {
        totalCells: number;
        totalConnections: number;
        avgConnectionsPerCell: number;
        cellSize: number;
    } {
        let totalConnections = 0;
        const connectionSet = new Set<string>();
        
        this.grid.forEach(cell => {
            cell.connectionIds.forEach(id => {
                connectionSet.add(id);
                totalConnections++;
            });
        });
        
        return {
            totalCells: this.grid.size,
            totalConnections: connectionSet.size,
            avgConnectionsPerCell: this.grid.size > 0 ? totalConnections / this.grid.size : 0,
            cellSize: this.cellSize,
        };
    }
}

export const spatialGrid = new SpatialGrid();
export default spatialGrid;
