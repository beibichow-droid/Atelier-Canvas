import type { ApiConfig } from '../../config/api.types';
import type { CanvasNode, HistoryItem, MultiAngleConfig } from '../../types';
import { getAugmentedPrompt } from '../../hooks/usePromptAugmentation';
import { createNode } from '../../utils/nodeFactory';
import type { CompactGenResultEntry } from '../../utils/compactGenVersions';
import { changeStudioGenerationModel, studioGenerationMeta, type StudioGenerationDraft, type StudioGenerationMeta } from './studioGeneration';
import { studioGenerationTaskView } from './studioGenerationTask';

export const STUDIO_IMAGE_TOOLS = [
    { id: 'upscale', label: '智能超清', hint: '选择增强方式与放大倍率，提升图片清晰度。' },
    { id: 'smart', label: '智能改图', hint: '标记、涂画或添加文字，再描述你想修改的内容。' },
    { id: 'region', label: '局部重绘', hint: '框选要重绘的区域，确认后填写修改说明。' },
    { id: 'expand', label: '扩图', hint: '选择比例或拖动边框，保留原图并扩展画面。' },
    { id: 'eraser', label: '消除笔', hint: '涂抹需要消除的内容，生成后自动补全背景。' },
    { id: 'angle', label: '多角度', hint: '调整镜头方向，填入对话后选择模型并确认生成。' },
    { id: 'repair', label: '细节修复', hint: '框选有瑕疵的区域，确认后可补充修复说明。' },
] as const;
export type StudioImageTool = typeof STUDIO_IMAGE_TOOLS[number]['id'];
export type StudioImageToolRequest = { id: string; tool: StudioImageTool; sourceId: string; toolNodeId: string; sessionId: string; createdAt: number; ownedUrl?: string; closed?: boolean; onAngleConfirm?: (config: MultiAngleConfig) => void };
export type StudioImageToolOpen = { tool: StudioImageTool; node: CanvasNode; entry: CompactGenResultEntry; original: string; size: { w: number; h: number }; ownedUrl?: string; sessionId: string; onAngleConfirm?: (config: MultiAngleConfig) => void };
export const studioImageToolLabel = (tool: string) => STUDIO_IMAGE_TOOLS.find(item => item.id === tool)?.label || '图片编辑';
export const studioImageToolResultId = (historyId: string) => `studio-image-tool:${historyId}`;

export function buildStudioMultiAngleDraft(draft: StudioGenerationDraft, models: ApiConfig[], referenceId: string, config: MultiAngleConfig): StudioGenerationDraft {
    const images = models.filter(model => model.type === 'Image' && model.enabled !== false);
    const current = images.find(model => model.id === draft.model);
    const model = current?.id.startsWith('jimeng-cli-') ? current : images.find(model => model.id.startsWith('jimeng-cli-')) || current || images[0];
    const next = model ? changeStudioGenerationModel(draft, model) : { ...draft, kind: 'image' as const, model: '' };
    const label = Math.max(0, ...next.references.map(ref => ref.label)) + 1;
    const prompt = getAugmentedPrompt(`以 @${label} 为原图，生成新的视角。`, { ...config, isActive: true });
    return { ...next, count: 1, prompt: [draft.prompt.trim(), prompt].filter(Boolean).join('\n\n'),
        references: [...next.references, { nodeId: referenceId, label, port: 'default' }] };
}

/** Some shared tools replace the whole completion item rather than spreading pending history. */
export function tagStudioImageToolHistory(previous: HistoryItem[], next: HistoryItem[], tag: NonNullable<HistoryItem['studioImageTool']>) {
    const before = new Map(previous.map(item => [item.id, item]));
    return next.map(item => {
        const old = before.get(item.id);
        const retained = item.studioImageTool || old?.studioImageTool || (!old ? tag : undefined);
        return retained && retained !== item.studioImageTool ? { ...item, studioImageTool: retained } : item;
    });
}

/** Resolve the selected version, including a local original; never substitute another slot. */
export async function resolveStudioResultOriginal(node: CanvasNode, entry: CompactGenResultEntry) {
    const [{ buildCompactGenResultEntryLightboxSource }, { resolveGenNodeOriginalUrlForCropExpand }, { readLocalOriginalAssetAsUrl }] = await Promise.all([
        import('../../utils/compactGenVersions'), import('../../utils/genNodeOutputUrl'), import('../../utils/historyLocalAssetResolve'),
    ]);
    const source = buildCompactGenResultEntryLightboxSource(node, entry);
    const local = entry.assetId && !entry.globalOssUrlOnly ? await readLocalOriginalAssetAsUrl(entry.assetId) : null;
    const original = local || await resolveGenNodeOriginalUrlForCropExpand(source, entry.content || entry.originalUrl || entry.thumbnailUrl, 0);
    if (!original) throw new Error('原图暂不可用，请检查素材存储位置后重试。');
    return original;
}

/** Hold Canvas-safe pixels independently of native/CDN URLs and the result card's cache. */
export async function resolveStudioImageToolSource(node: CanvasNode, entry: CompactGenResultEntry) {
    const [{ getImageDimensions }, { fetchMediaUrlAsBlobForChat }, resolved] = await Promise.all([
        import('../../utils/image'), import('../../utils/chatLocalMedia'), resolveStudioResultOriginal(node, entry),
    ]);
    const blob = await fetchMediaUrlAsBlobForChat(resolved);
    if (!blob.size) throw new Error('原图内容为空，请重新导入素材。');
    const original = URL.createObjectURL(blob);
    try {
        const size = await getImageDimensions(original);
        if (!size.w || !size.h) throw new Error('原图尺寸无法读取，请重新导入素材。');
        return { original, size, ownedUrl: original };
    } catch (error) { URL.revokeObjectURL(original); throw error; }
}

export function studioImageToolMeta(request: StudioImageToolRequest, node: CanvasNode): StudioGenerationMeta {
    return { sessionId: request.sessionId, roundId: node.id, createdAt: request.createdAt,
        prompt: `${studioImageToolLabel(request.tool)} · ${node.prompt || '原图编辑'}`,
        references: [{ nodeId: request.sourceId, label: 1, port: 'default' }] };
}

/** Only the tool's newly created image generators enter the feed and auto-submit. */
export function markStudioImageToolNodes(previous: CanvasNode[], next: CanvasNode[], request: StudioImageToolRequest) {
    const ids = new Set(previous.map(node => node.id));
    return next.map(node => ids.has(node.id) || studioGenerationMeta(node) ? node : node.type !== 'gen-image' ? {
        ...node, settings: { ...node.settings, studioImageToolAux: true },
    } : {
        ...node, settings: { ...node.settings, studioGeneration: studioImageToolMeta(request, node),
            studioImageToolRequestId: request.id, studioImageTool: request.tool, studioImageToolSourceId: request.sourceId },
    });
}

/** Share Canvas history, while retaining completed media in 言绘's own persisted graph. */
export function mergeStudioImageToolHistory(nodes: CanvasNode[], history: HistoryItem[]): CanvasNode[] {
    const index = new Map(nodes.map(node => [node.id, node]));
    let changed = false;
    for (const item of history) {
        const tool = item.studioImageTool;
        if (!tool || item.type !== 'image' || tool.dismissed) continue;
        const id = studioImageToolResultId(item.id);
        const previous = index.get(id);
        const base = previous || createNode(id, 'gen-image', 0, 0);
        const entries = studioGenerationTaskView({ ...base, content: '', settings: { generationVersions: [] } }, item).entries;
        const prompt = `${studioImageToolLabel(tool.tool)} · ${item.prompt || '原图编辑'}`;
        const meta: StudioGenerationMeta = { sessionId: tool.sessionId, roundId: id,
            createdAt: item.startTime || item.timestamp || Date.now(), prompt,
            references: [{ nodeId: tool.sourceNodeId, label: 1, port: 'default' }] };
        const error = item.status === 'failed' ? item.errorMsg || '编辑未完成，请重试。' : '';
        const generating = item.status === 'generating';
        const ratio = item.ratio || item.mjRatio;
        if (previous && previous.isGenerating === generating && previous.errorMsg === error && previous.settings?.studioImageToolProgress === item.progress &&
            previous.settings?.ratio === ratio && previous.settings?.resolution === undefined &&
            previous.prompt === prompt && JSON.stringify(previous.settings?.generationVersions) === JSON.stringify(entries)) continue;
        changed = true;
        index.set(id, { ...base, content: '', prompt, isGenerating: generating, errorMsg: error,
            settings: { ...base.settings, model: item.apiConfig?.modelId || tool.modelId, ratio, resolution: undefined,
                generationVersions: entries, studioGeneration: meta, studioImageTool: tool.tool, studioImageToolHistoryId: item.id,
                studioImageToolSourceId: tool.sourceNodeId, studioImageToolProgress: item.progress } });
    }
    return changed ? [...index.values()] : nodes;
}
