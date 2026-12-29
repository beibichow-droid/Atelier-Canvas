/** ID-V2V / Relight - Fal（fal-ai/id-v2v、fal-ai/id-v2v/relight） */

export const ID_V2V_FAL_MODEL_ID = 'id-v2v-fal';
export const ID_V2V_FAL_RESTYLE_PATH = 'fal-ai/id-v2v';
export const ID_V2V_FAL_RELIGHT_PATH = 'fal-ai/id-v2v/relight';
export const ID_V2V_FAL_MODEL_NAME = 'fal-ai/id-v2v';

export const ID_V2V_RESOLUTIONS = ['480p', '720p'] as const;
export type IdV2vResolution = (typeof ID_V2V_RESOLUTIONS)[number];
export type IdV2vMode = 'restyle' | 'relight';

export const ID_V2V_DEFAULT_RELIGHT_PROMPT =
    'Relight the scene to match the reference image, preserving identity, expression, gaze, and motion.';

const NUM_FRAMES_MIN = 17;
const NUM_FRAMES_MAX = 241;
/** Wan / ID-V2V 输出帧率；81 帧 ≈ 5 秒 */
export const ID_V2V_OUTPUT_FPS = 16;
const STEPS_MIN = 2;
const STEPS_MAX = 40;
const GUIDANCE_MIN = 1;
const GUIDANCE_MAX = 10;
const VACE_MIN = 0;
const VACE_MAX = 2;

export function isIdV2vFalModel(modelId: string | undefined | null): boolean {
    return String(modelId || '').trim() === ID_V2V_FAL_MODEL_ID;
}

export function normalizeIdV2vMode(value: unknown): IdV2vMode {
    return String(value || '').trim() === 'relight' ? 'relight' : 'restyle';
}

export function idV2vApiPath(mode: IdV2vMode): string {
    return mode === 'relight' ? ID_V2V_FAL_RELIGHT_PATH : ID_V2V_FAL_RESTYLE_PATH;
}

export function clampIdV2vResolution(value: unknown): IdV2vResolution {
    return String(value || '').trim() === '480p' ? '480p' : '720p';
}

export function clampIdV2vNumFrames(value: unknown): number {
    const n = Number(value);
    if (!Number.isFinite(n)) return 81;
    return Math.min(NUM_FRAMES_MAX, Math.max(NUM_FRAMES_MIN, Math.round(n)));
}

/** 按源视频时长对齐输出长度，并收成 Wan 常用的 4n+1 */
export function idV2vNumFramesFromVideoDuration(durationSec: unknown, fps = ID_V2V_OUTPUT_FPS): number {
    const d = Number(durationSec);
    if (!Number.isFinite(d) || d <= 0) return 81;
    const raw = d * (Number.isFinite(fps) && fps > 0 ? fps : ID_V2V_OUTPUT_FPS);
    return clampIdV2vNumFrames(4 * Math.round((raw - 1) / 4) + 1);
}

export function parseIdV2vDurationSec(value: unknown): number {
    if (typeof value === 'number' && Number.isFinite(value) && value > 0) return value;
    const text = String(value || '').trim();
    if (!text || text === '-1' || text === '自适应') return 0;
    const n = parseFloat(text);
    return Number.isFinite(n) && n > 0 ? n : 0;
}

export function clampIdV2vInferenceSteps(value: unknown): number {
    const n = Number(value);
    if (!Number.isFinite(n)) return 30;
    return Math.min(STEPS_MAX, Math.max(STEPS_MIN, Math.round(n)));
}

export function clampIdV2vGuidanceScale(value: unknown): number {
    const n = Number(value);
    if (!Number.isFinite(n)) return 5;
    return Math.min(GUIDANCE_MAX, Math.max(GUIDANCE_MIN, n));
}

export function clampIdV2vVaceScale(value: unknown): number {
    const n = Number(value);
    if (!Number.isFinite(n)) return 1;
    return Math.min(VACE_MAX, Math.max(VACE_MIN, n));
}

export type IdV2vConnectedKind = 'video' | 'image' | 'none';

export type IdV2vConnectedSourceNode = {
    type?: string;
    previewType?: string;
    content?: unknown;
    videoPosterUrl?: unknown;
    videoMeta?: { duration?: number; w?: number; h?: number };
    settings?: Record<string, unknown>;
};

const VIDEO_NODE_TYPES = new Set([
    'gen-video',
    'video-input',
    'video-analyze',
    'video-timeline',
    'motion-control',
    'video-relight',
]);

const IMAGE_NODE_TYPES = new Set([
    'gen-image',
    'fal-rembg',
    'topaz-upscale',
    'jimeng-super-resolution',
    'virtual-try-on',
]);

/** 封面 / 截帧 / 普通图片，不能当 Fal video_url */
export function isIdV2vPosterOrImageUrl(url: unknown): boolean {
    const value = String(url || '').trim();
    if (!value) return false;
    const lower = value.toLowerCase();
    if (lower.startsWith('data:image')) return true;
    if (lower.startsWith('data:video')) return false;
    if (/(?:\?|&)vframe\/jpg\b/i.test(value)) return true;
    if (/(?:\?|&)x-oss-process=video\/snapshot\b/i.test(value)) return true;
    if (/\.(jpe?g|png|webp|gif|bmp|avif)(\?|$)/i.test(lower)) return true;
    if (lower.includes('/thumbnails/')) return true;
    return false;
}

export function recoverIdV2vPlayableVideoUrl(url: unknown): string {
    const value = String(url || '').trim();
    if (!value) return '';
    if (isIdV2vPlayableVideoUrl(value)) return value;
    if (!/(?:\?|&)(?:vframe\/jpg|x-oss-process=video\/snapshot)\b/i.test(value)) return '';
    try {
        const parsed = new URL(value);
        const parts = parsed.search
            .replace(/^\?/, '')
            .split('&')
            .filter((part) => part && !/^vframe\/jpg\b/i.test(part) && !/^x-oss-process=/i.test(part));
        parsed.search = parts.length ? `?${parts.join('&')}` : '';
        const recovered = `${parsed.origin}${parsed.pathname}${parsed.search}${parsed.hash}`;
        return isIdV2vPlayableVideoUrl(recovered) ? recovered : '';
    } catch {
        const base = value.split(/[?#]/, 1)[0] || '';
        return isIdV2vPlayableVideoUrl(base) ? base : '';
    }
}

export function isIdV2vPlayableVideoUrl(url: unknown): boolean {
    const value = String(url || '').trim();
    if (!value || isIdV2vPosterOrImageUrl(value)) return false;
    const lower = value.toLowerCase();
    if (lower.startsWith('data:video/')) return true;
    if (lower.startsWith('blob:') && /video|mp4|webm|mov/i.test(lower)) return true;
    if (/\.(mp4|webm|mov|m4v)(\?|$)/i.test(lower)) return true;
    if (lower.includes('force_video_display=true')) return true;
    if (lower.includes('/videos/')) return true;
    return false;
}

export function findIdV2vConnectedSource<T extends IdV2vConnectedSourceNode & { id?: string }>(
    targetNodeId: string,
    connections: Array<{ from: string; to: string }>,
    nodes: T[],
    kind: Exclude<IdV2vConnectedKind, 'none'>,
): T | undefined {
    const nodesMap = new Map(nodes.map((node) => [String(node.id || ''), node]));
    for (const connection of connections) {
        if (connection.to !== targetNodeId) continue;
        const fromNode = nodesMap.get(connection.from);
        if (fromNode && classifyIdV2vConnectedSource(fromNode) === kind) return fromNode;
    }
    return undefined;
}

export function classifyIdV2vConnectedSource(node: IdV2vConnectedSourceNode | null | undefined): IdV2vConnectedKind {
    if (!node) return 'none';
    const type = String(node.type || '');
    if (VIDEO_NODE_TYPES.has(type)) return 'video';
    if (node.previewType === 'video') return 'video';
    const mediaType = String(node.settings?.mediaType || '').trim();
    if (mediaType === 'video') return 'video';
    if (mediaType === 'audio') return 'none';
    if (isIdV2vPlayableVideoUrl(node.content)) return 'video';
    if (IMAGE_NODE_TYPES.has(type)) return 'image';
    if (type === 'preview' && node.previewType === 'image') return 'image';
    if (type === 'input-image' && mediaType !== 'video') return 'image';
    return 'none';
}

function firstString(...values: unknown[]): string {
    for (const value of values) {
        const text = String(value || '').trim();
        if (text) return text;
    }
    return '';
}

export function pickIdV2vPlayableVideoUrl(node: IdV2vConnectedSourceNode | null | undefined): string {
    if (!node || classifyIdV2vConnectedSource(node) !== 'video') return '';
    const settings = (node.settings || {}) as Record<string, unknown>;
    const generated = Array.isArray(settings.generatedImages)
        ? (settings.generatedImages as Array<{ fullUrl?: string; url?: string; type?: string }>)
        : [];
    const generatedVideo = generated.find((item) => item?.type === 'video') || generated[0];
    const candidates = [
        settings._ossRemoteUrl,
        settings.previewOssRemoteUrl,
        generatedVideo?.fullUrl,
        generatedVideo?.url,
        node.content,
    ];
    for (const candidate of candidates) {
        const playable = recoverIdV2vPlayableVideoUrl(candidate) || (isIdV2vPlayableVideoUrl(candidate) ? String(candidate).trim() : '');
        if (playable) return playable;
    }
    return '';
}

export function pickIdV2vVideoPreviewUrl(node: IdV2vConnectedSourceNode | null | undefined): string {
    if (!node || classifyIdV2vConnectedSource(node) !== 'video') return '';
    const settings = (node.settings || {}) as Record<string, unknown>;
    const poster = firstString(
        node.videoPosterUrl,
        settings.videoPosterUrl,
        settings._ossThumbnailUrl,
        isIdV2vPlayableVideoUrl(node.content) ? '' : node.content,
    );
    return poster || pickIdV2vPlayableVideoUrl(node);
}

export function pickIdV2vVideoDurationSec(node: IdV2vConnectedSourceNode | null | undefined): number {
    return parseIdV2vDurationSec(node?.videoMeta?.duration);
}

export function pickIdV2vFallbackDurationSec(node: IdV2vConnectedSourceNode | null | undefined): number {
    const settings = (node?.settings || {}) as Record<string, unknown>;
    return parseIdV2vDurationSec(settings.duration ?? settings.videoDuration);
}

export function pickIdV2vImageUrl(node: IdV2vConnectedSourceNode | null | undefined): string {
    if (!node || classifyIdV2vConnectedSource(node) !== 'image') return '';
    const content = String(node.content || '').trim();
    if (!content || isIdV2vPlayableVideoUrl(content)) return '';
    return content;
}

export function normalizeIdV2vNodeSettings(settings: Record<string, unknown>): void {
    settings.model = ID_V2V_FAL_MODEL_ID;
    settings.idV2vMode = normalizeIdV2vMode(settings.idV2vMode);
    settings.idV2vResolution = clampIdV2vResolution(settings.idV2vResolution);
    settings.idV2vNumFrames = clampIdV2vNumFrames(settings.idV2vNumFrames);
    settings.idV2vNumInferenceSteps = clampIdV2vInferenceSteps(settings.idV2vNumInferenceSteps);
    settings.idV2vGuidanceScale = clampIdV2vGuidanceScale(settings.idV2vGuidanceScale);
    settings.idV2vVaceScale = clampIdV2vVaceScale(settings.idV2vVaceScale);
    if (typeof settings.idV2vSegmentationPrompt !== 'string') {
        settings.idV2vSegmentationPrompt = 'person';
    }
}

export function buildIdV2vFalPayload(params: {
    mode?: unknown;
    prompt?: unknown;
    videoUrl: string;
    imageUrl: string;
    resolution?: unknown;
    numFrames?: unknown;
    segmentationPrompt?: unknown;
    numInferenceSteps?: unknown;
    guidanceScale?: unknown;
    vaceScale?: unknown;
    seed?: unknown;
}): Record<string, unknown> {
    const mode = normalizeIdV2vMode(params.mode);
    const video_url = String(params.videoUrl || '').trim();
    const image_url = String(params.imageUrl || '').trim();
    if (!image_url) throw new Error('请提供参考图');
    if (!video_url) throw new Error('请提供源视频');

    const prompt =
        String(params.prompt || '').trim() ||
        (mode === 'relight' ? ID_V2V_DEFAULT_RELIGHT_PROMPT : '');
    if (!prompt) throw new Error('请填写提示词');

    const payload: Record<string, unknown> = {
        prompt,
        video_url,
        image_url,
        resolution: clampIdV2vResolution(params.resolution),
        num_frames: clampIdV2vNumFrames(params.numFrames),
        num_inference_steps: clampIdV2vInferenceSteps(params.numInferenceSteps),
        guidance_scale: clampIdV2vGuidanceScale(params.guidanceScale),
        vace_scale: clampIdV2vVaceScale(params.vaceScale),
    };

    if (mode === 'restyle') {
        const segmentation = String(params.segmentationPrompt || '').trim() || 'person';
        payload.segmentation_prompt = segmentation;
    }

    const seed = Number(params.seed);
    if (Number.isInteger(seed)) payload.seed = seed;

    return payload;
}
