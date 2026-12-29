import {
    MINIMAX_H3_METASO_API_MODEL,
    isMetasoVideoModel,
    getMetasoFixedDurationModel,
    METASO_HAPPYWAN_MODEL,
    miniMaxH3MetasoDurationCap,
} from '../../config/api.constants';

export const MINIMAX_H3_METASO_MAX_IMAGE_URLS = 9;
export const MINIMAX_H3_METASO_MAX_VIDEO_URLS = 3;
export const MINIMAX_H3_METASO_MAX_AUDIO_URLS = 3;

const RATIOS = new Set(['21:9', '16:9', '4:3', '1:1', '3:4', '9:16']);

export type MiniMaxH3MetasoResolution = '768P' | '480p' | '720p' | '1080p' | '4k' | '2K';

export type MiniMaxH3MetasoContentItem =
    | { type: 'text'; text: string }
    | { type: 'image_url'; image_url: { url: string }; role: 'first_frame' | 'last_frame' | 'reference_image' }
    | { type: 'video_url'; video_url: { url: string }; role: 'reference_video' | 'base_video' }
    | { type: 'audio_url'; audio_url: { url: string }; role: 'reference_audio' };

export type MiniMaxH3MetasoPayload = {
    model: string;
    content: MiniMaxH3MetasoContentItem[];
    resolution: MiniMaxH3MetasoResolution;
    duration: number;
    ratio?: string;
    fast_mode?: boolean;
    context_ir_enabled?: boolean;
    aigc_watermark?: boolean;
    generate_tail_frame?: boolean;
    model_parameters?: { generate_audio: boolean; seed?: number; output_format: 'mp4' };
};

export type MetasoH3Settings = {
    metasoMixedReferences?: boolean;
    metasoGenerateTailFrame?: boolean;
    metasoTailFrameTaskId?: string;
    metasoFastMode?: boolean;
    metasoContextIr?: 'default' | 'on' | 'off';
    metasoRegenerationMode?: 'task' | 'video';
    metasoSourceTaskId?: string;
    metasoBaseVideo?: string;
};

export function metasoH3Mode(settings: Record<string, unknown>): string {
    if (settings.metasoRegenerationMode) return 'regeneration';
    if (settings.metasoMixedReferences) return 'mixed';
    return settings.veoFramesMode ? 'frames' : 'reference';
}

export function metasoContextIrEndpoint(baseUrl: string): string {
    // IR 与生成接口共用 API 根路径；去掉 /api 会落到官网的 HTML 404 页面。
    return `${baseUrl.replace(/\/+$/, '')}/v2/h3_context_ir`;
}

export type MiniMaxH3MetasoRequestPlan = {
    endpoint: string;
    model: string;
    duration: number;
    resolution: MiniMaxH3MetasoResolution;
    ratio?: string;
};

export function mapMiniMaxH3MetasoResolution(resolution?: string): MiniMaxH3MetasoResolution {
    const r = String(resolution || '').trim().toLowerCase();
    if (r === '480p') return '480p';
    if (r === '1080p') return '1080p';
    if (r === '2k') return '2K';
    return '768P';
}

/** 文生 Auto → 16:9；有参考素材 Auto → adaptive；首尾帧不传 ratio。 */
export function resolveMiniMaxH3MetasoRatio(
    ratio: string | undefined,
    opts: { framesMode?: boolean; hasMedia?: boolean },
): string | undefined {
    if (opts.framesMode) return undefined;
    const r = String(ratio || 'Auto').trim();
    if (RATIOS.has(r)) return r;
    return opts.hasMedia ? 'adaptive' : '16:9';
}

export function clampMiniMaxH3MetasoDuration(durationNum: number, resolution?: string): number {
    const cap = miniMaxH3MetasoDurationCap(resolution);
    const n = Number.isFinite(durationNum) ? Math.round(durationNum) : 5;
    return Math.min(cap, Math.max(4, n));
}

export function planMiniMaxH3MetasoRequest(params: {
    currentModel: string;
    baseUrl: string;
    modelName?: string;
    durationNum: number;
    ratio: string;
    resolution?: string;
    framesMode?: boolean;
    hasMedia?: boolean;
}): MiniMaxH3MetasoRequestPlan | null {
    if (!isMetasoVideoModel(params.currentModel)) return null;
    const spec = getMetasoFixedDurationModel(params.currentModel);
    const happyWan = params.currentModel === METASO_HAPPYWAN_MODEL.id;
    const resolution = (spec
        ? spec.resolutions.find(value => value === params.resolution?.toLowerCase()) || '720p'
        : mapMiniMaxH3MetasoResolution(params.resolution)) as MiniMaxH3MetasoResolution;
    const base = String(params.baseUrl || '').replace(/\/+$/, '');
    return {
        endpoint: `${base}/v2/video_generation`,
        model: params.modelName || spec?.modelName || MINIMAX_H3_METASO_API_MODEL,
        duration: spec
            ? Math.min(spec.maxDuration, Math.max(spec.minDuration, Number.isFinite(params.durationNum) ? Math.round(params.durationNum) : 5))
            : clampMiniMaxH3MetasoDuration(params.durationNum, resolution),
        resolution,
        ratio: happyWan ? (RATIOS.has(params.ratio) ? params.ratio : 'adaptive')
            : spec && params.framesMode ? 'adaptive' : resolveMiniMaxH3MetasoRatio(params.ratio, params),
    };
}

export function buildMiniMaxH3MetasoPayload(params: {
    model: string;
    prompt: string;
    duration: number;
    resolution: MiniMaxH3MetasoResolution;
    ratio?: string;
    framesMode?: boolean;
    mixedReferences?: boolean;
    happyWan?: { generateAudio: boolean; watermark: boolean; generateTailFrame: boolean; seed?: number };
    fastMode?: boolean;
    contextIr?: 'default' | 'on' | 'off';
    imageUrls?: string[];
    videoUrls?: string[];
    audioUrls?: string[];
    startImage?: string;
    endImage?: string;
}): MiniMaxH3MetasoPayload {
    const content: MiniMaxH3MetasoContentItem[] = [{ type: 'text', text: params.prompt }];
    if (params.framesMode) {
        if (params.startImage) {
            content.push({ type: 'image_url', image_url: { url: params.startImage }, role: 'first_frame' });
        }
        if (params.endImage) {
            content.push({ type: 'image_url', image_url: { url: params.endImage }, role: 'last_frame' });
        }
    }
    if (!params.framesMode || (params.mixedReferences && !params.happyWan)) {
        for (const url of params.imageUrls || []) {
            content.push({ type: 'image_url', image_url: { url }, role: 'reference_image' });
        }
        for (const url of params.videoUrls || []) {
            content.push({ type: 'video_url', video_url: { url }, role: 'reference_video' });
        }
        for (const url of params.audioUrls || []) {
            content.push({ type: 'audio_url', audio_url: { url }, role: 'reference_audio' });
        }
    }
    const payload: MiniMaxH3MetasoPayload = {
        model: params.model,
        content,
        resolution: params.resolution,
        duration: params.duration,
    };
    if (params.ratio) payload.ratio = params.ratio;
    if (params.happyWan) {
        const { generateAudio, watermark, generateTailFrame, seed } = params.happyWan;
        payload.aigc_watermark = watermark;
        payload.generate_tail_frame = generateTailFrame;
        payload.model_parameters = { generate_audio: generateAudio, output_format: 'mp4' };
        if (seed != null) payload.model_parameters.seed = seed;
        return payload;
    }
    if (typeof params.fastMode === 'boolean') payload.fast_mode = params.fastMode;
    if (params.contextIr === 'on' || params.contextIr === 'off') payload.context_ir_enabled = params.contextIr === 'on';
    return payload;
}

export function buildMetasoRegenerationPayload(params: {
    model: string;
    sourceTaskId?: string;
    baseVideo?: string;
    content?: MiniMaxH3MetasoContentItem[];
}): Record<string, unknown> {
    const taskId = params.sourceTaskId?.trim();
    const video = params.baseVideo?.trim();
    if (Boolean(taskId) === Boolean(video)) throw new Error('请提供任务 ID 或源视频，两者只能选一种');
    if (taskId) return { model: params.model, source_task_id: taskId, resolution: '2K' };
    const content = params.content || [];
    if (!content.some((item) => item.type === 'text' && item.text.trim())) throw new Error('源视频再生成需要原始生成时的最终提示词');
    if (content.some((item) => item.type === 'video_url' && item.role === 'base_video')) throw new Error('只能提供一个源视频');
    return { model: params.model, content: [...content, { type: 'video_url', video_url: { url: video }, role: 'base_video' }], resolution: '2K' };
}

export function readMetasoContextIrPoll(body: Record<string, unknown>): { status: string; prompt: string; error: string } {
    const task = (body.task && typeof body.task === 'object' ? body.task : body) as Record<string, unknown>;
    const content = task.content as { prompt?: unknown } | undefined;
    const status = String(task.status || '').toLowerCase();
    const prompt = typeof content?.prompt === 'string' ? content.prompt : '';
    const error = typeof task.error === 'string' ? task.error : String((task.error as { message?: string })?.message || 'Context IR 处理失败');
    if (METASO_SUCCESS.has(status)) return { status: prompt.trim() ? 'succeeded' : 'failed', prompt, error: prompt.trim() ? '' : 'Context IR 返回为空，原提示词已保留' };
    return { status: METASO_FAILED.has(status) ? 'failed' : status || 'running', prompt, error };
}

const METASO_SUCCESS = new Set(['success', 'succeeded', 'completed', 'done']);
const METASO_FAILED = new Set(['failed', 'fail', 'cancelled', 'canceled', 'expired', 'error']);

export function readMiniMaxH3MetasoCreateError(result: Record<string, unknown>): string | null {
    const base = result.base_resp;
    if (!base || typeof base !== 'object') return null;
    const code = (base as { status_code?: number }).status_code;
    if (typeof code === 'number' && code !== 0) {
        return String((base as { status_msg?: string }).status_msg || 'MiniMax H3 创建任务失败');
    }
    return null;
}

/** 秘塔上传响应 → content 里可用的引用。file_id 优先于 download_url。 */
export function readMiniMaxH3MetasoUploadRef(body: Record<string, unknown>): string | null {
    const base = body.base_resp;
    if (base && typeof base === 'object') {
        const code = (base as { status_code?: number }).status_code;
        if (typeof code === 'number' && code !== 0) return null;
    }
    const file = body.file && typeof body.file === 'object' ? body.file as Record<string, unknown> : body;
    const fileId = file.file_id ?? body.file_id;
    if (fileId != null && String(fileId).trim()) return `mm_file://${String(fileId).trim()}`;
    const download = file.download_url ?? body.download_url;
    if (typeof download === 'string' && /^https?:\/\//i.test(download.trim())) return download.trim();
    return null;
}

export function readMiniMaxH3MetasoTaskId(result: Record<string, unknown>): string {
    const data = result.data && typeof result.data === 'object' ? result.data as Record<string, unknown> : null;
    const id = result.task_id ?? data?.task_id;
    return id == null || id === '' ? '' : String(id);
}

/** 把 `{ task: { status, content.url, error } }` 摊平，交给现有轮询状态机。 */
export function flattenMiniMaxH3MetasoPoll(body: Record<string, unknown>): Record<string, unknown> {
    const createError = readMiniMaxH3MetasoCreateError(body);
    if (createError) return { ...body, status: 'FAILED', error: createError };
    const task = body.task;
    if (!task || typeof task !== 'object') return body;
    const record = task as Record<string, unknown>;
    const status = String(record.status || '').trim().toLowerCase();
    const content = record.content && typeof record.content === 'object'
        ? record.content as Record<string, unknown>
        : {};
    const err = typeof record.error === 'string'
        ? record.error
        : record.error && typeof record.error === 'object'
          ? String((record.error as { message?: string }).message || '')
          : '';
    const url = typeof content.url === 'string' ? content.url : '';
    if (METASO_FAILED.has(status)) return { ...body, status: 'FAILED', error: err || status };
    if (METASO_SUCCESS.has(status)) {
        return url
            ? { ...body, status: 'SUCCESS', url }
            : { ...body, status: 'FAILED', error: err || '任务完成但没有视频地址' };
    }
    if (url) return { ...body, status: 'SUCCESS', url };
    return { ...body, status: 'processing' };
}
