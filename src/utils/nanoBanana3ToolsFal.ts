/**
 * Nano Banana 3 工具类接口（Fal）。字段取自 Fal OpenAPI：
 * - segment：image_url 必填；objects[] / prompt / marked_image_url 至少给一个；
 *   placement original|centered（默认 original）；resolution 1K–8K（默认 2K）；thinking_level 默认 medium。
 *   输出 images[]（每个对象一张透明 PNG）。
 * - layer-decomposition：image_url 必填；num_layers 3–6（默认 4）或 layers[]（3–6 条描述，第 0 层是补全后的背景）；
 *   resolution 默认 2K；thinking_level 默认 high。输出 layers[]（0 = 背景，1..N = 透明前景）。
 */

import { fetchWithTauriProxy } from './tauriProxy';
import { pollFalUntilImages, throwIfFalTaskFailed } from './falComflyApi';
import { resolveFalSafetyTolerance } from './falNanoBananaCommon';

export const NB3_SEGMENT_API_PATH = 'google/nano-banana-3/segment';
export const NB3_LAYER_DECOMPOSITION_API_PATH = 'google/nano-banana-3/layer-decomposition';

export const NB3_TOOL_RESOLUTIONS = ['1K', '2K', '4K', '8K'] as const;
export type Nb3ToolResolution = (typeof NB3_TOOL_RESOLUTIONS)[number];

export const NB3_SEGMENT_PLACEMENTS = ['original', 'centered'] as const;
export type Nb3SegmentPlacement = (typeof NB3_SEGMENT_PLACEMENTS)[number];

export const NB3_LAYER_COUNT_MIN = 3;
export const NB3_LAYER_COUNT_MAX = 6;
export const NB3_LAYER_COUNT_DEFAULT = 4;

export function normalizeNb3ToolResolution(value: unknown, fallback: Nb3ToolResolution = '2K'): Nb3ToolResolution {
    const v = String(value ?? '').trim().toUpperCase();
    return (NB3_TOOL_RESOLUTIONS as readonly string[]).includes(v) ? (v as Nb3ToolResolution) : fallback;
}

export function normalizeNb3SegmentPlacement(value: unknown): Nb3SegmentPlacement {
    return value === 'centered' ? 'centered' : 'original';
}

export function clampNb3LayerCount(value: unknown): number {
    const n = Math.round(Number(value));
    if (!Number.isFinite(n)) return NB3_LAYER_COUNT_DEFAULT;
    return Math.min(NB3_LAYER_COUNT_MAX, Math.max(NB3_LAYER_COUNT_MIN, n));
}

/** 「人物, 包；猫」→ ['人物','包','猫']，按中英文逗号、分号、换行拆 */
export function parseNb3SegmentObjects(text: unknown): string[] {
    return String(text ?? '')
        .split(/[,，;；\n]+/)
        .map((s) => s.trim())
        .filter(Boolean)
        .slice(0, 20);
}

export function buildNb3SegmentInput(options: {
    imageUrl: string;
    objects?: string[];
    prompt?: string;
    placement?: unknown;
    resolution?: unknown;
    safetyTolerance?: unknown;
}): Record<string, unknown> {
    const objects = (options.objects || []).map((s) => s.trim()).filter(Boolean);
    const prompt = String(options.prompt || '').trim();
    const body: Record<string, unknown> = {
        image_url: options.imageUrl,
        placement: normalizeNb3SegmentPlacement(options.placement),
        resolution: normalizeNb3ToolResolution(options.resolution),
        safety_tolerance: resolveFalSafetyTolerance(options.safetyTolerance),
        // 多个对象时 Fal 建议 high
        thinking_level: objects.length > 1 ? 'high' : 'medium',
        sync_mode: false,
    };
    if (objects.length) body.objects = objects;
    // Fal：objects 与 marked_image_url 都没给时 prompt 必填，这里兜底成「主体」
    if (prompt) body.prompt = prompt;
    else if (!objects.length) body.prompt = 'Extract the main subject onto a transparent background.';
    return body;
}

export function buildNb3LayerDecompositionInput(options: {
    imageUrl: string;
    numLayers?: unknown;
    prompt?: string;
    resolution?: unknown;
    safetyTolerance?: unknown;
}): Record<string, unknown> {
    const body: Record<string, unknown> = {
        image_url: options.imageUrl,
        num_layers: clampNb3LayerCount(options.numLayers),
        resolution: normalizeNb3ToolResolution(options.resolution),
        safety_tolerance: resolveFalSafetyTolerance(options.safetyTolerance),
        thinking_level: 'high',
        // 与原图同比例，避免层错位
        aspect_ratio: 'auto',
        sync_mode: false,
    };
    const prompt = String(options.prompt || '').trim();
    if (prompt) body.prompt = prompt.slice(0, 2000);
    return body;
}

/** 提交到 /fal 队列并轮询，返回图片 URL（segment 的 images[]、分层的 layers[] 都由 pickFalImageUrls 处理） */
export async function runNb3FalImageTool(options: {
    falPrefix: string;
    apiKey: string;
    modelPath: string;
    body: Record<string, unknown>;
    onProgress?: (p: number) => void;
    onTaskId?: (id: string) => void;
    signal?: AbortSignal;
}): Promise<string[]> {
    const submitUrl = `${options.falPrefix}/${options.modelPath}`;
    const resp = await fetchWithTauriProxy(submitUrl, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
            Authorization: `Bearer ${options.apiKey}`,
        },
        body: JSON.stringify(options.body),
        signal: options.signal,
    });
    let submitData: Record<string, unknown> = {};
    try {
        submitData = (await resp.json()) as Record<string, unknown>;
    } catch {
        throw new Error(`Nano Banana 3 接口返回无效 JSON (${resp.status})`);
    }
    if (!resp.ok) {
        throw new Error(String(submitData.error || submitData.detail || submitData.message || `提交失败 (${resp.status})`));
    }
    throwIfFalTaskFailed(submitData);
    const requestId = String(submitData.request_id || '');
    if (requestId) options.onTaskId?.(requestId);
    options.onProgress?.(15);
    const urls = await pollFalUntilImages({
        falPrefix: options.falPrefix,
        apiKey: options.apiKey,
        modelPath: options.modelPath,
        submitData,
        onProgress: options.onProgress,
        signal: options.signal,
    });
    if (!urls.length) throw new Error('Nano Banana 3 未返回图片');
    return urls;
}

export const NB3_DENSE_PERCEPTION_API_PATH = 'google/nano-banana-3/dense-perception';

export const NB3_DENSE_TASKS = ['metric_depth', 'surface_normals', 'instance_segmentation'] as const;
export type Nb3DenseTask = (typeof NB3_DENSE_TASKS)[number];

export const NB3_DENSE_TASK_LABELS: Record<Nb3DenseTask, string> = {
    metric_depth: '深度图',
    surface_normals: '法线图',
    instance_segmentation: '实例分割图',
};

export function normalizeNb3DenseTask(value: unknown): Nb3DenseTask {
    return (NB3_DENSE_TASKS as readonly string[]).includes(String(value))
        ? (value as Nb3DenseTask)
        : 'metric_depth';
}

/** dense-perception：输出深度 / 法线 / 实例分割图（单张 image） */
export function buildNb3DensePerceptionInput(options: {
    imageUrl: string;
    task: unknown;
    target?: string;
    prompt?: string;
    resolution?: unknown;
}): Record<string, unknown> {
    const imageUrl = String(options.imageUrl || '').trim();
    if (!imageUrl) throw new Error('缺少输入图片');
    const task = normalizeNb3DenseTask(options.task);
    const body: Record<string, unknown> = {
        image_url: imageUrl,
        task,
        resolution: normalizeNb3ToolResolution(options.resolution, '2K'),
    };
    const target = String(options.target || '').trim();
    if (task === 'instance_segmentation' && target) body.target = target.slice(0, 500);
    const prompt = String(options.prompt || '').trim();
    if (prompt) body.prompt = prompt.slice(0, 2000);
    return body;
}
