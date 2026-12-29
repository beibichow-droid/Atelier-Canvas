/**
 * 自动下载管理器
 * 负责自动下载生成的资源到本地文件系统
 */

import type { CanvasNode } from '../types';

interface FileMapping {
    nodeId: string;
    url: string;
    filePath: string;
    type: 'image' | 'video' | 'audio';
    lastModified: number;
    localBlobUrl?: string; // 本地文件的blob URL
    _localFilePath?: string; // 本地文件路径（相对于根目录）
}

class AutoDownloadManager {
    private directoryHandle: FileSystemDirectoryHandle | null = null;
    private fileMappings: Map<string, FileMapping> = new Map();
    private downloadingNodes: Set<string> = new Set();
    private blobUrlCache: Map<string, string> = new Map(); // 缓存 blob URL

    /**
     * 设置自动保存目录句柄
     */
    setDirectoryHandle(handle: FileSystemDirectoryHandle | null) {
        this.directoryHandle = handle;
        console.log('[AutoDownloadManager] Directory handle set:', handle?.name || 'null');
    }

    /**
     * 获取文件映射
     */
    getFileMapping(nodeId: string): FileMapping | undefined {
        return this.fileMappings.get(nodeId);
    }

    /**
     * 检测资源类型
     */
    private detectAssetType(url: string, nodeType: string): 'image' | 'video' | 'audio' {
        // 优先根据节点类型判断
        if (nodeType === 'gen-video' || nodeType === 'video-input') {
            return 'video';
        }
        if (nodeType === 'gen-music') {
            return 'audio';
        }
        if (nodeType === 'gen-image' || nodeType === 'input-image') {
            return 'image';
        }

        // 根据 URL 特征判断
        const lowerUrl = url.toLowerCase();
        if (lowerUrl.includes('.mp4') || lowerUrl.includes('.webm') || lowerUrl.includes('.mov') || lowerUrl.includes('video')) {
            return 'video';
        }
        if (lowerUrl.includes('.mp3') || lowerUrl.includes('.wav') || lowerUrl.includes('.ogg') || lowerUrl.includes('audio')) {
            return 'audio';
        }

        return 'image';
    }

    /**
     * 从 URL 提取文件扩展名
     */
    private extractExtension(url: string, type: 'image' | 'video' | 'audio'): string {
        try {
            const urlObj = new URL(url);
            const pathname = urlObj.pathname;
            const match = pathname.match(/\.([a-zA-Z0-9]+)$/);
            if (match) {
                return match[1].toLowerCase();
            }
        } catch (e) {
            // URL 解析失败
        }

        // 默认扩展名
        if (type === 'video') return 'mp4';
        if (type === 'audio') return 'mp3';
        return 'png';
    }

    /**
     * 生成文件名
     */
    private generateFileName(node: CanvasNode, url: string, type: 'image' | 'video' | 'audio'): string {
        const ext = this.extractExtension(url, type);
        const nodeId = node.id.substring(0, 8);
        
        // 使用节点名称，如果为空则使用节点类型
        let baseName = node.nodeName?.trim() || node.type.replace(/-/g, '_');
        
        // 清理文件名中的非法字符（Mac和Windows通用）
        // Mac: 不允许 : 和 /
        // Windows: 不允许 < > : " / \ | ? *
        baseName = baseName
            .replace(/[<>:"/\\|?*\x00-\x1f]/g, '')  // 移除非法字符
            .replace(/\s+/g, '_')  // 空格转下划线
            .replace(/_+/g, '_')  // 多个下划线合并
            .replace(/^_|_$/g, '');  // 移除首尾下划线
        
        return `${baseName}_${nodeId}.${ext}`;
    }

    /**
     * 从本地文件创建 blob URL
     */
    async createBlobUrlFromFile(filePath: string, type: 'image' | 'video' | 'audio'): Promise<string | null> {
        if (!this.directoryHandle) {
            return null;
        }

        try {
            const [folderName, fileName] = filePath.split('/');
            const folderHandle = await this.directoryHandle.getDirectoryHandle(folderName);
            const fileHandle = await folderHandle.getFileHandle(fileName);
            const file = await fileHandle.getFile();
            const blobUrl = URL.createObjectURL(file);
            
            // 缓存 blob URL
            this.blobUrlCache.set(filePath, blobUrl);
            
            return blobUrl;
        } catch (error) {
            console.error('[AutoDownloadManager] Failed to create blob URL from file:', filePath, error);
            return null;
        }
    }

    /**
     * 统一更新节点和历史记录的 URL
     */
    updateNodeAndHistoryUrl(
        nodeId: string,
        originalUrl: string,
        localBlobUrl: string,
        localFilePath: string
    ) {
        console.log('[AutoDownloadManager] Triggering updateNodeUrl event:', {
            nodeId,
            originalUrl: originalUrl.substring(0, 50),
            localBlobUrl: localBlobUrl.substring(0, 50),
            localFilePath
        });
        
        // 触发自定义事件，通知 App.tsx 更新节点和历史记录
        window.dispatchEvent(new CustomEvent('updateNodeUrl', {
            detail: { nodeId, originalUrl, localBlobUrl, localFilePath }
        }));
    }

    /**
     * 加载时更新文件映射
     */
    updateFileMappingOnLoad(
        nodeId: string,
        blobUrl: string,
        filePath: string,
        type: 'image' | 'video' | 'audio'
    ) {
        this.fileMappings.set(nodeId, {
            nodeId,
            url: '', // 原始 URL 未知
            filePath,
            type,
            lastModified: Date.now(),
            localBlobUrl: blobUrl,
            _localFilePath: filePath
        });
    }

    /**
     * 下载资源到本地
     */
    async downloadAsset(node: CanvasNode, url: string, type: 'image' | 'video' | 'audio'): Promise<void> {
        if (!this.directoryHandle) {
            console.warn('[AutoDownloadManager] No directory handle');
            return;
        }

        // 检查是否正在下载
        if (this.downloadingNodes.has(node.id)) {
            console.log('[AutoDownloadManager] Already downloading:', node.id);
            return;
        }

        // 检查是否已下载（URL 未变化）
        const existing = this.fileMappings.get(node.id);
        if (existing && existing.url === url) {
            console.log('[AutoDownloadManager] Already downloaded:', node.id);
            return;
        }

        this.downloadingNodes.add(node.id);

        try {
            const fileName = this.generateFileName(node, url, type);
            const folderName = type === 'image' ? 'images' : type === 'video' ? 'videos' : 'audios';
            const filePath = `${folderName}/${fileName}`;

            console.log('[AutoDownloadManager] Downloading:', { nodeId: node.id, url, filePath });

            // 获取文件夹句柄
            const folderHandle = await this.directoryHandle.getDirectoryHandle(folderName, { create: true });

            // 检查文件是否已存在
            try {
                await folderHandle.getFileHandle(fileName);
                console.log('[AutoDownloadManager] File already exists, skipping:', fileName);
                
                // 创建 blob URL 并更新节点
                const blobUrl = await this.createBlobUrlFromFile(filePath, type);
                if (blobUrl) {
                    this.updateNodeAndHistoryUrl(node.id, url, blobUrl, filePath);
                }
                
                // 更新映射
                this.fileMappings.set(node.id, {
                    nodeId: node.id,
                    url,
                    filePath,
                    type,
                    lastModified: Date.now(),
                    localBlobUrl: blobUrl || undefined,
                    _localFilePath: filePath
                });
                return;
            } catch (e) {
                // 文件不存在，继续下载
            }

            // 下载文件
            const response = await fetch(url);
            if (!response.ok) {
                throw new Error(`HTTP ${response.status}`);
            }

            const blob = await response.blob();
            const fileHandle = await folderHandle.getFileHandle(fileName, { create: true });
            const writable = await fileHandle.createWritable();
            await writable.write(blob);
            await writable.close();

            console.log('[AutoDownloadManager] ✅ Downloaded:', filePath);

            // 创建 blob URL 并更新节点
            const blobUrl = URL.createObjectURL(blob);
            this.blobUrlCache.set(filePath, blobUrl);
            this.updateNodeAndHistoryUrl(node.id, url, blobUrl, filePath);

            // 保存映射
            this.fileMappings.set(node.id, {
                nodeId: node.id,
                url,
                filePath,
                type,
                lastModified: Date.now(),
                localBlobUrl: blobUrl,
                _localFilePath: filePath
            });
        } catch (error) {
            console.error('[AutoDownloadManager] Download failed:', error);
        } finally {
            this.downloadingNodes.delete(node.id);
        }
    }

    /**
     * 重命名文件
     */
    async renameFile(
        oldFilePath: string,
        newFileName: string,
        type: 'image' | 'video' | 'audio'
    ): Promise<string | null> {
        if (!this.directoryHandle) {
            return null;
        }

        try {
            const [folderName, oldFileName] = oldFilePath.split('/');
            const folderHandle = await this.directoryHandle.getDirectoryHandle(folderName);

            // 读取旧文件
            const oldFileHandle = await folderHandle.getFileHandle(oldFileName);
            const file = await oldFileHandle.getFile();
            const blob = await file.arrayBuffer();

            // 创建新文件
            const newFileHandle = await folderHandle.getFileHandle(newFileName, { create: true });
            const writable = await newFileHandle.createWritable();
            await writable.write(blob);
            await writable.close();

            // 删除旧文件
            await folderHandle.removeEntry(oldFileName);

            const newFilePath = `${folderName}/${newFileName}`;
            console.log('[AutoDownloadManager] ✅ Renamed:', oldFilePath, '->', newFilePath);

            // 创建新的 blob URL
            const newFile = await newFileHandle.getFile();
            const blobUrl = URL.createObjectURL(newFile);
            this.blobUrlCache.set(newFilePath, blobUrl);

            return newFilePath;
        } catch (error) {
            console.error('[AutoDownloadManager] Rename failed:', error);
            return null;
        }
    }

    /**
     * 处理节点更新
     */
    async handleNodeUpdate(node: CanvasNode, previousNode?: CanvasNode): Promise<void> {
        if (!this.directoryHandle) {
            return;
        }

        // 检查 URL 变化
        const currentUrl = node.content;
        const previousUrl = previousNode?.content;

        if (currentUrl && typeof currentUrl === 'string' && 
            (currentUrl.startsWith('http://') || currentUrl.startsWith('https://')) &&
            currentUrl !== previousUrl) {
            // URL 变化，触发下载
            const type = this.detectAssetType(currentUrl, node.type);
            await this.downloadAsset(node, currentUrl, type);
        }

        // 检查节点名称变化
        if (previousNode && node.nodeName !== previousNode.nodeName) {
            const mapping = this.fileMappings.get(node.id);
            if (mapping) {
                const type = mapping.type;
                const url = mapping.url;
                const newFileName = this.generateFileName(node, url, type);
                const newFilePath = await this.renameFile(mapping.filePath, newFileName, type);

                if (newFilePath) {
                    // 更新映射
                    const blobUrl = this.blobUrlCache.get(newFilePath);
                    this.fileMappings.set(node.id, {
                        ...mapping,
                        filePath: newFilePath,
                        localBlobUrl: blobUrl,
                        _localFilePath: newFilePath,
                        lastModified: Date.now()
                    });

                    // 更新节点 URL
                    if (blobUrl) {
                        this.updateNodeAndHistoryUrl(node.id, url, blobUrl, newFilePath);
                    }
                }
            }
        }
    }

    /**
     * 批量处理节点更新
     */
    async handleNodesUpdate(nodes: CanvasNode[], previousNodes: CanvasNode[]): Promise<void> {
        if (!this.directoryHandle) {
            return;
        }

        const previousNodesMap = new Map(previousNodes.map(n => [n.id, n]));
        const batchSize = 5;

        for (let i = 0; i < nodes.length; i += batchSize) {
            const batch = nodes.slice(i, i + batchSize);
            await Promise.allSettled(
                batch.map(node => {
                    const previousNode = previousNodesMap.get(node.id);
                    return this.handleNodeUpdate(node, previousNode);
                })
            );
        }
    }

    /**
     * 清除节点映射
     */
    clearNodeMapping(nodeId: string) {
        const mapping = this.fileMappings.get(nodeId);
        if (mapping?.localBlobUrl) {
            URL.revokeObjectURL(mapping.localBlobUrl);
        }
        this.fileMappings.delete(nodeId);
    }

    /** 供堆内存深度探测 */
    getMemoryProbe(): { fileMappings: number; blobUrlCache: number; downloadingNodes: number } {
        return {
            fileMappings: this.fileMappings.size,
            blobUrlCache: this.blobUrlCache.size,
            downloadingNodes: this.downloadingNodes.size,
        };
    }

    /** 内存回收：撤销 blob URL 并清空映射缓存（保留 fileMappings 元数据） */
    clearBlobUrlCache(): void {
        this.blobUrlCache.forEach((url) => {
            try {
                if (url.startsWith('blob:')) URL.revokeObjectURL(url);
            } catch {
                /* ignore */
            }
        });
        this.blobUrlCache.clear();
        this.fileMappings.forEach((mapping) => {
            if (mapping.localBlobUrl?.startsWith('blob:')) {
                try {
                    URL.revokeObjectURL(mapping.localBlobUrl);
                } catch {
                    /* ignore */
                }
                mapping.localBlobUrl = undefined;
            }
        });
    }
}

export const autoDownloadManager = new AutoDownloadManager();
