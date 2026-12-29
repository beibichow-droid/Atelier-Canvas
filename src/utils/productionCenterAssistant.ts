import type { CanvasNode } from '../types';

export type ProductionCanvasSummary = {
    nodeCount: number;
    selectedCount: number;
    imageCount: number;
    videoCount: number;
    audioCount: number;
    textCount: number;
};

export type ProductionCenterSuggestion = {
    id: string;
    title: string;
    description: string;
    prompt: string;
};

const IMAGE_NODE_TYPES = new Set<CanvasNode['type']>([
    'input-image',
    'gen-image',
    'create-character',
    'create-scene',
    'generate-character-image',
    'generate-scene-image',
    'image-compare',
    'image-tile',
    'inpaint-crop',
    'inpaint-stitch',
    'virtual-try-on',
]);

const VIDEO_NODE_TYPES = new Set<CanvasNode['type']>([
    'video-input',
    'video-timeline',
    'video-analyze',
    'shot-breakdown',
    'gen-video',
    'motion-control',
    'generate-character-video',
    'generate-scene-video',
]);

const AUDIO_NODE_TYPES = new Set<CanvasNode['type']>(['gen-music', 'gen-speech']);
const TEXT_NODE_TYPES = new Set<CanvasNode['type']>([
    'text-node',
    'novel-input',
    'character-description',
    'scene-description',
    'table-editor-node',
    'storyboard-chart-node',
    'script-parse',
]);

function uniqueSelectedNodeIds(selectedNodeIds: Iterable<string>): Set<string> {
    return new Set(Array.from(selectedNodeIds, (id) => String(id || '').trim()).filter(Boolean));
}

export function summarizeProductionCanvas(
    nodes: CanvasNode[],
    selectedNodeIds: Iterable<string>,
): ProductionCanvasSummary {
    const selected = uniqueSelectedNodeIds(selectedNodeIds);
    const nodeIds = new Set(nodes.map((node) => node.id));
    const summary: ProductionCanvasSummary = {
        nodeCount: nodes.length,
        selectedCount: Array.from(selected).filter((id) => nodeIds.has(id)).length,
        imageCount: 0,
        videoCount: 0,
        audioCount: 0,
        textCount: 0,
    };

    for (const node of nodes) {
        const previewType = node.type === 'preview' ? node.previewType : undefined;
        if (IMAGE_NODE_TYPES.has(node.type) || previewType === 'image') summary.imageCount += 1;
        if (VIDEO_NODE_TYPES.has(node.type) || previewType === 'video') summary.videoCount += 1;
        if (AUDIO_NODE_TYPES.has(node.type) || previewType === 'audio') summary.audioCount += 1;
        if (TEXT_NODE_TYPES.has(node.type)) summary.textCount += 1;
    }
    return summary;
}

export function formatProductionCanvasSummary(summary: ProductionCanvasSummary): string {
    const assets = [
        summary.imageCount > 0 ? `${summary.imageCount} 张图片` : '',
        summary.videoCount > 0 ? `${summary.videoCount} 个视频` : '',
        summary.audioCount > 0 ? `${summary.audioCount} 段音频` : '',
        summary.textCount > 0 ? `${summary.textCount} 段文字` : '',
    ].filter(Boolean);
    if (summary.nodeCount === 0) return '当前画布是空的，可以直接描述想生产的内容';
    return [
        `已理解画布中的 ${summary.nodeCount} 个节点`,
        ...assets,
        summary.selectedCount > 0 ? `已选中 ${summary.selectedCount} 个` : '',
    ].filter(Boolean).join(' · ');
}

export function buildProductionCenterSuggestions(
    summary: ProductionCanvasSummary,
): ProductionCenterSuggestion[] {
    const suggestions: ProductionCenterSuggestion[] = [];

    if (summary.selectedCount > 0) {
        suggestions.push({
            id: 'selected-best-path',
            title: '用选中素材开始',
            description: `分析已选中的 ${summary.selectedCount} 个素材，自动选择合适的生产流程`,
            prompt: `使用我当前选中的 ${summary.selectedCount} 个素材作为参考图，先看清内容和职责，再创建成品节点、把参考图连到每个成品，写入完整画面提示词后提交生成。`,
        });
    }
    if (summary.imageCount >= 2) {
        suggestions.push({
            id: 'image-series',
            title: '统一风格并出多版',
            description: '保持主体一致，生成便于对比和挑选的成品',
            prompt: `分析画布中的 ${summary.imageCount} 张图片，统一主体和视觉风格，生成 3 版可对比的成品。每个成品节点都要连上实际用到的参考图，并写完整画面提示词。`,
        });
    } else if (summary.imageCount === 1) {
        suggestions.push({
            id: 'image-variants',
            title: '扩展这张参考图',
            description: '基于现有参考图生成三种方向',
            prompt: '以画布中的参考图为核心，先提炼主体与风格，再生成 3 个差异明确的视觉方案。创建成品后把参考图连上，再写入完整画面提示词并提交。',
        });
    }
    if (summary.textCount > 0 && summary.imageCount > 0) {
        suggestions.push({
            id: 'copy-key-visual',
            title: '文案配套主视觉',
            description: '结合画布文案与图片，产出完整视觉方案',
            prompt: '结合画布中的文案和参考图，生成一套匹配内容重点的主视觉。成品节点必须连上参考图，提示词只写最终画面。',
        });
    } else if (summary.textCount > 0) {
        suggestions.push({
            id: 'copy-to-visual',
            title: '把文案变成画面',
            description: '提炼信息层级并生成配套视觉',
            prompt: '分析画布中的文字内容，提炼核心信息和视觉方向，生成一套可直接继续制作的画面方案。',
        });
    }
    if (summary.videoCount > 0) {
        suggestions.push({
            id: 'video-storyboard',
            title: '整理视频与分镜',
            description: '分析现有视频，生成镜头拆解和下一步素材',
            prompt: '分析画布中的视频素材，整理关键镜头和节奏，生成可继续制作的分镜与补充素材方案。',
        });
    }

    const fallbacks: ProductionCenterSuggestion[] = [
        {
            id: 'poster-set',
            title: '生成一组主视觉',
            description: '从目标出发建立参考、方案和成品区',
            prompt: '帮我生成一组主视觉方案。先看清画布参考，再创建成品节点、连上参考图、写入画面提示词并提交。',
        },
        {
            id: 'character-sheet',
            title: '制作角色设定',
            description: '生成角色方向、设定图与可复用素材',
            prompt: '帮我制作一套角色设定。先明确角色方向，再生成设定图；若画布已有参考图，先连线再提交生成。',
        },
        {
            id: 'social-sizes',
            title: '制作多尺寸物料',
            description: '从一个视觉方向扩展成多画幅版本',
            prompt: '帮我制作一套多尺寸社交媒体物料，保持主体和风格一致。每个尺寸的成品都要连上参考图后再生成。',
        },
    ];

    for (const fallback of fallbacks) {
        if (suggestions.length >= 3) break;
        suggestions.push(fallback);
    }
    return suggestions.slice(0, 3);
}

export function buildProductionAgentBrief(
    goal: string,
    summary: ProductionCanvasSummary,
): string {
    const cleanGoal = String(goal || '').replace(/\s+/g, ' ').trim();
    if (!cleanGoal) return '';
    const scope = summary.selectedCount > 0
        ? `优先使用当前选中的 ${summary.selectedCount} 个素材作为参考图；除非任务确实需要，再读取画布里的其他相关内容。`
        : summary.nodeCount > 0
            ? '先读取当前画布已有参考图（不要求节点名叫「参考图N」），尽量复用已有内容。'
            : '当前画布没有素材，请从目标出发建立清晰的生产结构。';
    const connectRule = summary.imageCount > 0
        ? '每个新 gen-image 都要按「创建 → connect_nodes/connect_multi_refs 连上实际用到的参考图 → 写入最终画面提示词 → run_generation」执行；禁止只建节点不连线就提交，也禁止把执行计划写进 payload.prompt。'
        : '先给出简短计划，再直接完成可以安全执行的步骤。';
    return `${cleanGoal}\n\n执行方式：${scope} ${connectRule} 只有关键选择或高风险操作才询问我。`;
}
