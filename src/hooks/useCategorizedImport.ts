/**
 * 分类导入 Hook
 * 支持从分类导出的 JSON 导入节点和图片
 */

import { useCallback } from 'react';
import type { CanvasNode, Connection } from '../types';

interface UseCategorizedImportParams {
    setNodes: React.Dispatch<React.SetStateAction<CanvasNode[]>>;
    setConnections: React.Dispatch<React.SetStateAction<Connection[]>>;
}

export const useCategorizedImport = ({
    setNodes,
    setConnections,
}: UseCategorizedImportParams) => {
    /**
     * 从分类导出的 JSON 导入节点和连接
     */
    const importCategorizedJSON = useCallback(
        async (file: File) => {
            try {
                const text = await file.text();
                const data = JSON.parse(text);

                // 验证数据格式
                if (!data._metadata || !data.categories) {
                    throw new Error('无效的分类导出文件格式');
                }

                const allNodes: CanvasNode[] = [];
                const allConnections: Connection[] = [];

                // 从所有分类中提取节点和连接
                Object.entries(data.categories).forEach(([category, categoryData]: [string, any]) => {
                    if (categoryData.nodes && Array.isArray(categoryData.nodes)) {
                        allNodes.push(...categoryData.nodes);
                    }
                    if (categoryData.connections && Array.isArray(categoryData.connections)) {
                        allConnections.push(...categoryData.connections);
                    }
                });

                // 去重（防止重复导入）
                const nodeMap = new Map<string, CanvasNode>();
                allNodes.forEach(node => {
                    if (!nodeMap.has(node.id)) {
                        nodeMap.set(node.id, node);
                    }
                });

                const connectionSet = new Set<string>();
                const uniqueConnections: Connection[] = [];
                allConnections.forEach(conn => {
                    const key = `${conn.from}-${conn.to}-${conn.inputType || 'default'}`;
                    if (!connectionSet.has(key)) {
                        connectionSet.add(key);
                        uniqueConnections.push(conn);
                    }
                });

                // 更新状态
                setNodes(Array.from(nodeMap.values()));
                setConnections(uniqueConnections);

                console.log('[useCategorizedImport] 导入成功:', {
                    nodes: nodeMap.size,
                    connections: uniqueConnections.length,
                    categories: data._metadata.categories,
                });

                return {
                    success: true,
                    nodeCount: nodeMap.size,
                    connectionCount: uniqueConnections.length,
                    categories: data._metadata.categories,
                };
            } catch (error) {
                console.error('[useCategorizedImport] 导入失败:', error);
                throw error;
            }
        },
        [setNodes, setConnections]
    );

    /**
     * 从文件选择器导入
     */
    const importFromFile = useCallback(async () => {
        try {
            // 创建文件输入元素
            const input = document.createElement('input');
            input.type = 'file';
            input.accept = '.json';

            input.onchange = async (e: any) => {
                const file = e.target.files?.[0];
                if (!file) return;

                try {
                    const result = await importCategorizedJSON(file);
                    console.log('[useCategorizedImport] 导入完成:', result);
                } catch (error) {
                    console.error('[useCategorizedImport] 导入失败:', error);
                    throw error;
                }
            };

            input.click();
        } catch (error) {
            console.error('[useCategorizedImport] 文件选择失败:', error);
            throw error;
        }
    }, [importCategorizedJSON]);

    /**
     * 从 Tauri 文件选择器导入
     */
    const importFromTauriFile = useCallback(
        async (filePath: string) => {
            try {
                const { readTextFile } = await import('@tauri-apps/plugin-fs');
                const text = await readTextFile(filePath);
                const data = JSON.parse(text);

                // 验证数据格式
                if (!data._metadata || !data.categories) {
                    throw new Error('无效的分类导出文件格式');
                }

                const allNodes: CanvasNode[] = [];
                const allConnections: Connection[] = [];

                // 从所有分类中提取节点和连接
                Object.entries(data.categories).forEach(([category, categoryData]: [string, any]) => {
                    if (categoryData.nodes && Array.isArray(categoryData.nodes)) {
                        allNodes.push(...categoryData.nodes);
                    }
                    if (categoryData.connections && Array.isArray(categoryData.connections)) {
                        allConnections.push(...categoryData.connections);
                    }
                });

                // 去重
                const nodeMap = new Map<string, CanvasNode>();
                allNodes.forEach(node => {
                    if (!nodeMap.has(node.id)) {
                        nodeMap.set(node.id, node);
                    }
                });

                const connectionSet = new Set<string>();
                const uniqueConnections: Connection[] = [];
                allConnections.forEach(conn => {
                    const key = `${conn.from}-${conn.to}-${conn.inputType || 'default'}`;
                    if (!connectionSet.has(key)) {
                        connectionSet.add(key);
                        uniqueConnections.push(conn);
                    }
                });

                // 更新状态
                setNodes(Array.from(nodeMap.values()));
                setConnections(uniqueConnections);

                console.log('[useCategorizedImport] Tauri 导入成功:', {
                    nodes: nodeMap.size,
                    connections: uniqueConnections.length,
                });

                return {
                    success: true,
                    nodeCount: nodeMap.size,
                    connectionCount: uniqueConnections.length,
                };
            } catch (error) {
                console.error('[useCategorizedImport] Tauri 导入失败:', error);
                throw error;
            }
        },
        [setNodes, setConnections]
    );

    return {
        importCategorizedJSON,
        importFromFile,
        importFromTauriFile,
    };
};
