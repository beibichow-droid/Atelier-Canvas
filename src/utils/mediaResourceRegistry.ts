/**
 * 全局媒体资源注册表
 * 
 * 用于跟踪和管理所有节点的媒体资源（blob URL、Image对象、Video元素、ImageBitmap）
 * 确保节点卸载时彻底释放所有资源，防止内存泄漏
 */

interface MediaResource {
    type: 'blob-url' | 'image' | 'video' | 'imagebitmap';
    resource: string | HTMLImageElement | HTMLVideoElement | ImageBitmap;
    nodeId: string;
    createdAt: number;
}

class MediaResourceRegistry {
    private resources = new Map<string, MediaResource[]>();
    private globalResources = new Map<string, MediaResource>();
    // 【深度优化】引用计数：跟踪每个资源被多少个节点引用
    private referenceCounts = new Map<string, number>();
    // 【深度优化】资源到节点的映射（用于查找引用者）
    private resourceToNodes = new Map<string, Set<string>>();
    
    /**
     * 注册节点的媒体资源（带引用计数）
     */
    register(nodeId: string, type: MediaResource['type'], resource: MediaResource['resource']): string {
        const resourceId = `${nodeId}_${type}_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
        
        if (!this.resources.has(nodeId)) {
            this.resources.set(nodeId, []);
        }
        
        const mediaResource: MediaResource = {
            type,
            resource,
            nodeId,
            createdAt: Date.now()
        };
        
        this.resources.get(nodeId)!.push(mediaResource);
        this.globalResources.set(resourceId, mediaResource);
        
        // 【深度优化】更新引用计数
        const resourceKey = typeof resource === 'string' ? resource : `${type}_${resourceId}`;
        const currentCount = this.referenceCounts.get(resourceKey) || 0;
        this.referenceCounts.set(resourceKey, currentCount + 1);
        
        if (!this.resourceToNodes.has(resourceKey)) {
            this.resourceToNodes.set(resourceKey, new Set());
        }
        this.resourceToNodes.get(resourceKey)!.add(nodeId);
        
        return resourceId;
    }
    
    /**
     * 【深度优化】检查资源是否被其他节点引用
     */
    isResourceReferenced(resource: string | HTMLImageElement | HTMLVideoElement | ImageBitmap, excludeNodeId?: string): boolean {
        const resourceKey = typeof resource === 'string' ? resource : `resource_${Date.now()}`;
        const referencingNodes = this.resourceToNodes.get(resourceKey);
        
        if (!referencingNodes || referencingNodes.size === 0) {
            return false;
        }
        
        if (excludeNodeId) {
            // 排除指定节点后，检查是否还有其他引用者
            const otherNodes = Array.from(referencingNodes).filter(id => id !== excludeNodeId);
            return otherNodes.length > 0;
        }
        
        return referencingNodes.size > 0;
    }
    
    /**
     * 【深度优化】获取资源的引用计数
     */
    getReferenceCount(resource: string | HTMLImageElement | HTMLVideoElement | ImageBitmap): number {
        const resourceKey = typeof resource === 'string' ? resource : `resource_${Date.now()}`;
        return this.referenceCounts.get(resourceKey) || 0;
    }
    
    /**
     * 注册blob URL
     */
    registerBlobUrl(nodeId: string, url: string): string {
        return this.register(nodeId, 'blob-url', url);
    }
    
    /**
     * 注册Image对象
     */
    registerImage(nodeId: string, image: HTMLImageElement): string {
        return this.register(nodeId, 'image', image);
    }
    
    /**
     * 注册Video元素
     */
    registerVideo(nodeId: string, video: HTMLVideoElement): string {
        return this.register(nodeId, 'video', video);
    }
    
    /**
     * 注册ImageBitmap
     */
    registerImageBitmap(nodeId: string, bitmap: ImageBitmap): string {
        return this.register(nodeId, 'imagebitmap', bitmap);
    }
    
    /**
     * 【深度优化】释放节点的所有媒体资源（检查引用计数）
     */
    releaseNode(nodeId: string, forceRelease: boolean = false): void {
        const nodeResources = this.resources.get(nodeId);
        if (!nodeResources || nodeResources.length === 0) {
            return;
        }
        
        let releasedCount = 0;
        let skippedCount = 0;
        
        nodeResources.forEach(resource => {
            try {
                const resourceKey = typeof resource.resource === 'string' ? resource.resource : `resource_${Date.now()}`;
                
                // 【深度优化】检查引用计数：如果资源被其他节点引用且不强制释放，则跳过
                if (!forceRelease && this.isResourceReferenced(resource.resource, nodeId)) {
                    skippedCount++;
                    // 更新引用计数
                    const currentCount = this.referenceCounts.get(resourceKey) || 0;
                    if (currentCount > 0) {
                        this.referenceCounts.set(resourceKey, currentCount - 1);
                    }
                    const referencingNodes = this.resourceToNodes.get(resourceKey);
                    if (referencingNodes) {
                        referencingNodes.delete(nodeId);
                    }
                    return;
                }
                
                switch (resource.type) {
                    case 'blob-url':
                        if (typeof resource.resource === 'string' && resource.resource.startsWith('blob:')) {
                            URL.revokeObjectURL(resource.resource);
                            releasedCount++;
                        }
                        break;
                    
                    case 'image':
                        if (resource.resource instanceof HTMLImageElement) {
                            // 清理Image对象：移除src以释放内存
                            resource.resource.src = '';
                            resource.resource.onload = null;
                            resource.resource.onerror = null;
                            releasedCount++;
                        }
                        break;
                    
                    case 'video':
                        if (resource.resource instanceof HTMLVideoElement) {
                            // 清理Video元素：暂停、移除src、清理事件监听器
                            resource.resource.pause();
                            resource.resource.src = '';
                            resource.resource.srcObject = null;
                            resource.resource.load(); // 重置video元素
                            // 移除所有事件监听器
                            const newVideo = resource.resource.cloneNode(false) as HTMLVideoElement;
                            resource.resource.parentNode?.replaceChild(newVideo, resource.resource);
                            releasedCount++;
                        }
                        break;
                    
                    case 'imagebitmap':
                        if (resource.resource instanceof ImageBitmap) {
                            resource.resource.close();
                            releasedCount++;
                        }
                        break;
                }
            } catch (error) {
                console.warn(`[MediaResourceRegistry] Failed to release resource for node ${nodeId}:`, error);
            }
        });
        
        // 从全局资源映射中移除
        this.globalResources.forEach((resource, id) => {
            if (resource.nodeId === nodeId) {
                this.globalResources.delete(id);
            }
        });
        
        // 清除节点资源列表
        this.resources.delete(nodeId);
        
        // 【深度优化】清理引用计数
        this.resourceToNodes.forEach((nodes, resourceKey) => {
            nodes.delete(nodeId);
            if (nodes.size === 0) {
                this.resourceToNodes.delete(resourceKey);
                this.referenceCounts.delete(resourceKey);
            }
        });
        
        if (releasedCount > 0 || skippedCount > 0) {
            console.log(`[MediaResourceRegistry] Released ${releasedCount} resources, skipped ${skippedCount} (referenced) for node ${nodeId}`);
        }
    }
    
    /**
     * 释放所有资源
     */
    releaseAll(): void {
        const nodeIds = Array.from(this.resources.keys());
        nodeIds.forEach(nodeId => this.releaseNode(nodeId));
        this.resources.clear();
        this.globalResources.clear();
    }
    
    /**
     * 获取节点的资源数量
     */
    getNodeResourceCount(nodeId: string): number {
        return this.resources.get(nodeId)?.length || 0;
    }
    
    /**
     * 获取统计信息
     */
    getStats(): {
        totalNodes: number;
        totalResources: number;
        resourcesByType: Record<string, number>;
    } {
        const stats = {
            totalNodes: this.resources.size,
            totalResources: 0,
            resourcesByType: {
                'blob-url': 0,
                'image': 0,
                'video': 0,
                'imagebitmap': 0
            }
        };
        
        this.resources.forEach(resources => {
            stats.totalResources += resources.length;
            resources.forEach(resource => {
                stats.resourcesByType[resource.type]++;
            });
        });
        
        return stats;
    }
}

// 单例导出
export const mediaResourceRegistry = new MediaResourceRegistry();
export default mediaResourceRegistry;
