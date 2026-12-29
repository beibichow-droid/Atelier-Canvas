/**
 * 【深度优化】缩略图智能预加载器
 * 
 * 根据画布拖动方向/速度，提前加载即将进入视口节点的缩略图元数据
 */

import { thumbnailStore } from './thumbnailStore';

interface PreloadConfig {
    /** 预加载方向（基于拖动方向） */
    direction: 'left' | 'right' | 'up' | 'down' | null;
    /** 拖动速度（像素/秒） */
    velocity: number;
    /** 当前视口中心（世界坐标） */
    viewportCenter: { x: number; y: number };
    /** 节点列表 */
    nodes: Array<{ id: string; x: number; y: number; width: number; height: number; content?: string }>;
    /** 视口尺寸（世界坐标） */
    viewportSize: { width: number; height: number };
}

class ThumbnailPreloader {
    private preloadQueue: Set<string> = new Set();
    private preloading = false;
    private readonly PRELOAD_DISTANCE = 2000; // 预加载距离（世界坐标，约2倍视口宽度）
    private readonly MAX_PRELOAD_BATCH = 10; // 每批最多预加载10个
    
    /**
     * 根据拖动方向预测即将进入视口的节点
     */
    predictUpcomingNodes(config: PreloadConfig): string[] {
        const { direction, velocity, viewportCenter, nodes, viewportSize } = config;
        
        if (!direction || velocity < 50) {
            return []; // 速度太慢，不预加载
        }
        
        const upcomingNodes: string[] = [];
        const { x: centerX, y: centerY } = viewportCenter;
        
        // 根据方向计算预加载区域
        let preloadBounds: { left: number; right: number; top: number; bottom: number };
        
        switch (direction) {
            case 'right':
                preloadBounds = {
                    left: centerX + viewportSize.width / 2,
                    right: centerX + viewportSize.width / 2 + this.PRELOAD_DISTANCE,
                    top: centerY - viewportSize.height,
                    bottom: centerY + viewportSize.height,
                };
                break;
            case 'left':
                preloadBounds = {
                    left: centerX - viewportSize.width / 2 - this.PRELOAD_DISTANCE,
                    right: centerX - viewportSize.width / 2,
                    top: centerY - viewportSize.height,
                    bottom: centerY + viewportSize.height,
                };
                break;
            case 'down':
                preloadBounds = {
                    left: centerX - viewportSize.width,
                    right: centerX + viewportSize.width,
                    top: centerY + viewportSize.height / 2,
                    bottom: centerY + viewportSize.height / 2 + this.PRELOAD_DISTANCE,
                };
                break;
            case 'up':
                preloadBounds = {
                    left: centerX - viewportSize.width,
                    right: centerX + viewportSize.width,
                    top: centerY - viewportSize.height / 2 - this.PRELOAD_DISTANCE,
                    bottom: centerY - viewportSize.height / 2,
                };
                break;
            default:
                return [];
        }
        
        // 查找预加载区域内的节点
        nodes.forEach(node => {
            const nodeRight = node.x + node.width;
            const nodeBottom = node.y + node.height;
            
            if (nodeRight >= preloadBounds.left &&
                node.x <= preloadBounds.right &&
                nodeBottom >= preloadBounds.top &&
                node.y <= preloadBounds.bottom &&
                node.content) {
                // 检查是否是图片节点（content_ref或data:image）
                if (node.content.startsWith('data:image') || node.content.startsWith('content_ref:')) {
                    upcomingNodes.push(node.id);
                }
            }
        });
        
        return upcomingNodes;
    }
    
    /**
     * 预加载节点的缩略图元数据
     */
    async preloadThumbnails(nodeIds: string[]): Promise<void> {
        if (this.preloading || nodeIds.length === 0) {
            return;
        }
        
        this.preloading = true;
        
        try {
            // 过滤掉已经在队列中的节点
            const toPreload = nodeIds
                .filter(id => !this.preloadQueue.has(id))
                .slice(0, this.MAX_PRELOAD_BATCH);
            
            toPreload.forEach(id => this.preloadQueue.add(id));
            
            // 批量预加载（只加载元数据，不加载完整图片）
            await Promise.all(
                toPreload.map(async (nodeId) => {
                    try {
                        // 尝试加载256px缩略图（最小尺寸，最快）
                        await thumbnailStore.getBestMatchThumbnail(nodeId, 256);
                    } catch (error) {
                        console.warn(`[ThumbnailPreloader] Failed to preload ${nodeId}:`, error);
                    } finally {
                        this.preloadQueue.delete(nodeId);
                    }
                })
            );
        } finally {
            this.preloading = false;
        }
    }
    
    /**
     * 清除预加载队列
     */
    clear(): void {
        this.preloadQueue.clear();
    }
}

export const thumbnailPreloader = new ThumbnailPreloader();
export default thumbnailPreloader;
