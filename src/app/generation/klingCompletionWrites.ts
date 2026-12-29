import { runGenerationNodeEffect, type GenerationNodeUpdater } from './generationNodeWriteTypes';

export interface KlingCanvasCompletion {
    taskId: string;
    videoUrl: string;
    sourceNodeId?: string;
    previewNodeIds?: string[];
    previewSourceModel?: string;
    updateNode?: GenerationNodeUpdater;
}

export function klingCompletionTargetIds(
    connections: Array<{ from: string; to: string }>,
    sourceNodeId: string | undefined,
): string[] {
    const from = String(sourceNodeId || '');
    if (!from) return [];
    return [...new Set(connections.filter((edge) => edge.from === from).map((edge) => edge.to))];
}

/** 历史刷新兼容无写入身份的事件；画布回填只能使用任务创建时绑定的能力。 */
export function applyKlingCanvasCompletion(detail: KlingCanvasCompletion): void {
    const { updateNode, videoUrl, sourceNodeId, previewNodeIds, previewSourceModel } = detail;
    if (!updateNode || !videoUrl) return;
    for (const id of previewNodeIds ?? []) {
        runGenerationNodeEffect(updateNode, id, () => updateNode(id, {
            isGenerating: false, content: videoUrl, previewType: 'video',
            ...(previewSourceModel ? { settings: { previewSourceModel } } : {}),
        }, (node) => node.type === 'preview'));
    }
    if (sourceNodeId) runGenerationNodeEffect(updateNode, sourceNodeId, () => updateNode(sourceNodeId, {
        isGenerating: false, content: videoUrl, errorMsg: undefined,
        settings: { isGenerating: false, progress: 100, error: null,
            ...(previewSourceModel ? { previewSourceModel } : {}) },
    }));
}
