import type { CanvasNode } from '../types';

const CUSTOM_AGENT_MEDIA_SOURCE_TYPES = new Set([
    'input-image',
    'video-input',
    'preview',
    'canvas-node',
    'rh-app',
    'gen-image',
    'gen-video',
]);

type AgentDropSourceNode = Pick<CanvasNode, 'type' | 'settings'> | null | undefined;

export function isCustomAgentMediaSource(sourceNode: AgentDropSourceNode): boolean {
    if (!sourceNode) return false;
    const mediaType = sourceNode.settings?.mediaType as string | undefined;
    const hasGeneratedImages =
        Array.isArray(sourceNode.settings?.generatedImages) &&
        (sourceNode.settings.generatedImages as unknown[]).length > 0;

    return (
        CUSTOM_AGENT_MEDIA_SOURCE_TYPES.has(sourceNode.type) ||
        mediaType === 'image' ||
        mediaType === 'video' ||
        mediaType === 'audio' ||
        hasGeneratedImages
    );
}

/**
 * Agent 整体作为投放目标时的默认语义：
 * 媒体进入引用区；文字、Agent 输出及其他非媒体内容进入用户需求。
 * 显式命中元提示词/用户需求行时，非媒体仍保留用户选择。
 */
export function resolveCustomAgentDropInputType(
    sourceNode: AgentDropSourceNode,
    requestedInputType?: string | null,
): string {
    if (isCustomAgentMediaSource(sourceNode)) return 'default';
    if (!requestedInputType || requestedInputType === 'default') return 'agent_user_input';
    return requestedInputType;
}
