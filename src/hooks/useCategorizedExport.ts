/**
 * 分类导出 Hook
 * 集成分类导出功能到项目保存流程
 */

import { useCallback } from 'react';
import type { CanvasNode, Connection, NodeGroup } from '../types';
import {
    categorizeExport,
    generateCategoryStructure,
    generateCategoryExportJSON,
    getRecommendedExportMode,
    type ExportCategoryMode,
    type CategoryExportOptions,
} from '../utils/categorizedExport';

interface UseCategorizedExportParams {
    nodes: CanvasNode[];
    connections: Connection[];
    groups: NodeGroup[];
    canvasTextBoxes?: any[];
    canvasDoodleStrokes?: any[];
    history?: any[];
    chatSessions?: any[];
    characterLibrary?: any[];
    view?: any;
    projectName?: string;
    viewportSize?: { width: number; height: number };
}

export const useCategorizedExport = ({
    nodes,
    connections,
    groups,
    canvasTextBoxes = [],
    canvasDoodleStrokes = [],
    history = [],
    chatSessions = [],
    characterLibrary = [],
    view = { x: 0, y: 0, zoom: 1 },
    projectName = '未命名项目',
    viewportSize,
}: UseCategorizedExportParams) => {
    /**
     * 执行分类导出
     */
    const performCategorizedExport = useCallback(
        (mode: ExportCategoryMode = 'by-type') => {
            const options: CategoryExportOptions = {
                mode,
                includeAssets: true,
            };

            const result = categorizeExport(nodes, connections, groups, options);
            return result;
        },
        [nodes, connections, groups]
    );

    /**
     * 获取分类导出的结构描述
     */
    const getCategoryStructure = useCallback(
        (mode: ExportCategoryMode = 'by-type') => {
            const result = performCategorizedExport(mode);
            return generateCategoryStructure(result);
        },
        [performCategorizedExport]
    );

    /**
     * 获取分类导出的 JSON 数据
     */
    const getCategoryExportJSON = useCallback(
        (mode: ExportCategoryMode = 'by-type') => {
            const result = performCategorizedExport(mode);
            return generateCategoryExportJSON(result);
        },
        [performCategorizedExport]
    );

    /**
     * 获取推荐的导出模式
     */
    const getRecommendedMode = useCallback(() => {
        return getRecommendedExportMode(nodes, groups);
    }, [nodes, groups]);

    /**
     * 导出为分类的 JSON 文件（用于下载）
     * 【修改】现在使用与项目保存相同的格式，并序列化所有 Blob URL
     */
    const exportCategorizedJSON = useCallback(
        async (mode: ExportCategoryMode = 'by-type', filename?: string) => {
            try {
                // 导入序列化工具
                const { serializeProjectData } = await import('../utils/blobSerialization');
                
                // 序列化所有数据，将 Blob URL 转换为 Base64
                const { data: serializedNodes } = await serializeProjectData(nodes);
                const { data: serializedConnections } = await serializeProjectData(connections);
                const { data: serializedGroups } = await serializeProjectData(groups);
                const { data: serializedHistory } = await serializeProjectData(history);
                const { data: serializedChatSessions } = await serializeProjectData(chatSessions);
                const { data: serializedCharacterLibrary } = await serializeProjectData(characterLibrary);
                
                // 使用项目保存格式而不是分类格式
                const timestamp = new Date().toISOString().split('T')[0];
                const defaultFilename = filename || `${projectName}_${timestamp}.json`;
                const finalFilename = defaultFilename;

                // 创建与 handleSaveProject 相同格式的数据
                const projectData = {
                    version: 'V.3.5.1',
                    projectName,
                    nodes: serializedNodes,
                    connections: serializedConnections,
                    groups: serializedGroups,
                    canvasTextBoxes,
                    canvasDoodleStrokes,
                    view: {
                        ...view,
                        viewportSize: viewportSize || { width: window.innerWidth, height: window.innerHeight }
                    },
                    chatSessions: serializedChatSessions,
                    characterLibrary: serializedCharacterLibrary,
                    history: serializedHistory,
                    timestamp: new Date().toISOString()
                };

                const { sanitizeSensitiveData } = await import('../utils/helpers');
                const sanitizedData = sanitizeSensitiveData(projectData);
                const blob = new Blob([JSON.stringify(sanitizedData, null, 2)], {
                    type: 'application/json',
                });
                const url = URL.createObjectURL(blob);
                const a = document.createElement('a');
                a.href = url;
                a.download = finalFilename;
                document.body.appendChild(a);
                a.click();
                document.body.removeChild(a);
                URL.revokeObjectURL(url);

                console.log('[useCategorizedExport] JSON导出完成:', {
                    filename: finalFilename,
                    nodes: serializedNodes.length,
                    connections: serializedConnections.length,
                    history: serializedHistory.length,
                });
            } catch (error) {
                console.error('[useCategorizedExport] JSON导出失败:', error);
                throw error;
            }
        },
        [nodes, connections, groups, canvasTextBoxes, canvasDoodleStrokes, history, chatSessions, characterLibrary, view, projectName, viewportSize]
    );

    /**
     * 导出为分类的目录结构（Tauri 环境）
     * 返回需要创建的目录和文件信息
     */
    const getCategorizedExportStructure = useCallback(
        (mode: ExportCategoryMode = 'by-type') => {
            const result = performCategorizedExport(mode);
            const structure: Record<
                string,
                {
                    'nodes.json': string;
                    'connections.json': string;
                    'metadata.json': string;
                }
            > = {};

            result.metadata.categories.forEach(category => {
                const data = result.structure[category];
                
                // 安全序列化，避免大数据导致 RangeError
                let nodesJson: string;
                try {
                    nodesJson = JSON.stringify(data.nodes, null, 2);
                } catch (err) {
                    if (err instanceof RangeError && err.message.includes('Invalid string length')) {
                        console.warn(`分类 ${category} 数据过大，使用紧凑格式`);
                        nodesJson = JSON.stringify(data.nodes);
                    } else {
                        throw err;
                    }
                }
                
                structure[category] = {
                    'nodes.json': nodesJson,
                    'connections.json': JSON.stringify(data.connections, null, 2),
                    'metadata.json': JSON.stringify(
                        {
                            category,
                            nodeCount: data.nodes.length,
                            connectionCount: data.connections.length,
                            nodeTypes: [...new Set(data.nodes.map(n => n.type))],
                            createdAt: new Date().toISOString(),
                        },
                        null,
                        2
                    ),
                };
            });

            return {
                structure,
                metadata: result.metadata,
            };
        },
        [performCategorizedExport]
    );

    return {
        performCategorizedExport,
        getCategoryStructure,
        getCategoryExportJSON,
        getRecommendedMode,
        exportCategorizedJSON,
        getCategorizedExportStructure,
    };
};
