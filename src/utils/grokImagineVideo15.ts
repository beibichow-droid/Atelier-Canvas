/** Grok 1.5 Video：默认分组走 POST /v1/videos；其它密钥走 /xai/v1/videos（model=grok-imagine-video-1.5） */

export const GROK_15_VIDEO_MODEL_ID = 'grok-1.5-video';
export const GROK_15_VIDEO_API_MODEL = 'grok-imagine-video-1.5';
/**
 * 官方 edits / extensions 仅支持 grok-imagine-video（非 1.5）。
 * 用 1.5 会 400：Video extension/editing is not supported for this model.
 */
export const GROK_15_VIDEO_EDIT_EXTEND_API_MODEL = 'grok-imagine-video';

/** 扩展段时长官方 1–10s（总时长 = 原片 + 延长段） */
export const GROK_15_VIDEO_EXTEND_DURATIONS: string[] = Array.from(
    { length: 10 },
    (_, i) => `${i + 1}s`,
);

/** 与 xAI 官方 aspect_ratio 一致 */
export const GROK_15_VIDEO_RATIOS = [
    '16:9',
    '9:16',
    '4:3',
    '3:4',
    '3:2',
    '2:3',
    '1:1',
] as const;

/** 官方 duration 1–15s */
export const GROK_15_VIDEO_DURATIONS: string[] = Array.from({ length: 15 }, (_, i) => `${i + 1}s`);

export const GROK_15_VIDEO_RESOLUTIONS = ['480p', '720p', '1080p'] as const;

/**
 * 提交端点：文生 / 图生 / 参考视频 / 视频剪辑 / 视频扩展。
 * i2v 仅作提交端点，不单独出现在底栏。
 */
export type Grok15WorkflowMode = 't2v' | 'i2v' | 'r2v' | 'edit' | 'extend';

/**
 * 底栏工作流：常规生产（文/图自动）/ 参考视频 / 视频剪辑 / 视频扩展。
 * 与 Gemini / 可灵 / Happy Horse 同一套「常规生产」逻辑。
 */
export type Grok15UiMode = 't2v' | 'r2v' | 'edit' | 'extend';

/** @deprecated 兼容旧命名；等同 Grok15WorkflowMode 的生成子集 */
export type Grok15VideoMode = 't2v' | 'i2v' | 'r2v';

export const GROK_15_WORKFLOW_MODE_OPTIONS: Array<{
    value: Grok15UiMode;
    label: string;
    badge?: string;
}> = [
    { value: 't2v', label: '常规生产' },
    { value: 'r2v', label: '参考视频', badge: '新的' },
    { value: 'edit', label: '视频剪辑' },
    { value: 'extend', label: '视频扩展' },
];

/** TTS 同源预设音色（最多选 3，prompt 用 <AUDIO_0>…） */
export const GROK_15_REFERENCE_VOICES: Array<{ id: string; label: string }> = [
    { id: 'eve', label: 'Eve' },
    { id: 'ara', label: 'Ara' },
    { id: 'rex', label: 'Rex' },
    { id: 'sal', label: 'Sal' },
    { id: 'leo', label: 'Leo' },
];

export const GROK_15_SETTINGS_WORKFLOW_KEY = 'grok15WorkflowMode';
export const GROK_15_SETTINGS_VOICES_KEY = 'grok15ReferenceVoices';

export function isGrok15VideoModel(modelId: string | undefined | null): boolean {
    return String(modelId || '').trim() === GROK_15_VIDEO_MODEL_ID;
}

export function isGrok15WorkflowMode(value: unknown): value is Grok15WorkflowMode {
    return (
        value === 't2v' ||
        value === 'i2v' ||
        value === 'r2v' ||
        value === 'edit' ||
        value === 'extend'
    );
}

export function isGrok15UiWorkflowMode(value: unknown): value is Grok15UiMode {
    return value === 't2v' || value === 'r2v' || value === 'edit' || value === 'extend';
}

/** 按参考图数量推断生成子集（无显式工作流时的兜底） */
export function resolveGrok15VideoMode(refImageCount: number): Grok15VideoMode {
    if (refImageCount >= 2) return 'r2v';
    if (refImageCount === 1) return 'i2v';
    return 't2v';
}

export function resolveGrok15WorkflowMode(
    settings: Record<string, unknown> | undefined | null,
    _refImageCount = 0,
    _hasSourceVideo = false,
): Grok15UiMode {
    const raw = settings?.[GROK_15_SETTINGS_WORKFLOW_KEY];
    if (raw === 'r2v' || raw === 'edit' || raw === 'extend') return raw;
    // 旧「图像转视频」并入常规生产；按是否带图在提交时再走 i2v / r2v
    return 't2v';
}

/**
 * 常规生产：无图 → 文生；单图 → 图生；两张及以上 → 参考生（多角色）。
 * 参考视频 / 剪辑 / 扩展原样提交。
 * 官方 i2v 只收 1 张首帧（`image: { url }`），多图必须改走 r2v 的 `reference_images`。
 */
export function resolveGrok15SubmitWorkflowMode(
    mode: Grok15WorkflowMode | Grok15UiMode,
    imageCount: number,
): Grok15WorkflowMode {
    if (mode === 'r2v' || mode === 'edit' || mode === 'extend') return mode;
    if (imageCount >= 2) return 'r2v';
    if (imageCount > 0) return 'i2v';
    return 't2v';
}

export function grok15WorkflowNeedsSourceVideo(mode: Grok15WorkflowMode): boolean {
    return mode === 'edit' || mode === 'extend';
}

/**
 * 官方 Reference-to-Video：输入是参考图（≤7）+ 可选预设音色，不是视频 URL。
 * 「参考视频」= 生成一条受参考引导的视频；源视频仅用于剪辑/扩展。
 */
export function grok15WorkflowUsesReferenceImages(mode: Grok15WorkflowMode | Grok15UiMode): boolean {
    return mode === 't2v' || mode === 'i2v' || mode === 'r2v';
}

/** 连线/素材条是否接纳视频：仅剪辑、扩展 */
export function grok15WorkflowAcceptsConnectedVideo(mode: Grok15WorkflowMode): boolean {
    return mode === 'edit' || mode === 'extend';
}

export function grok15WorkflowShowsRatio(mode: Grok15WorkflowMode): boolean {
    return mode === 't2v' || mode === 'i2v' || mode === 'r2v';
}

export function grok15WorkflowShowsResolution(mode: Grok15WorkflowMode): boolean {
    return mode === 't2v' || mode === 'i2v' || mode === 'r2v';
}

/** 剪辑继承原片时长；扩展用 duration 控制「延长段」 */
export function grok15WorkflowShowsDuration(mode: Grok15WorkflowMode): boolean {
    return mode === 't2v' || mode === 'i2v' || mode === 'r2v' || mode === 'extend';
}

export function grok15WorkflowShowsReferenceVoices(mode: Grok15WorkflowMode): boolean {
    return mode === 'r2v';
}

export function clampGrok15VideoDuration(durationSec: number): number {
    const n = Math.floor(durationSec);
    if (!Number.isFinite(n) || n < 1) return 10;
    return Math.min(15, Math.max(1, n));
}

/** 扩展：延长段 1–10s */
export function clampGrok15ExtendDuration(durationSec: number): number {
    const n = Math.floor(durationSec);
    if (!Number.isFinite(n) || n < 1) return 6;
    return Math.min(10, Math.max(1, n));
}

/**
 * 提交用 API model：
 * - t2v / i2v / r2v → grok-imagine-video-1.5
 * - edit / extend → grok-imagine-video（官方限制）
 */
export function resolveGrok15SubmitApiModel(mode: Grok15WorkflowMode): string {
    if (mode === 'edit' || mode === 'extend') return GROK_15_VIDEO_EDIT_EXTEND_API_MODEL;
    return GROK_15_VIDEO_API_MODEL;
}

export function resolveGrok15VideoAspectRatio(ratio: unknown): string {
    const raw = String(ratio ?? '').trim();
    if (!raw || raw === 'Auto' || raw.toLowerCase() === 'auto') return '16:9';
    if ((GROK_15_VIDEO_RATIOS as readonly string[]).includes(raw)) return raw;
    return '16:9';
}

export function resolveGrok15VideoResolution(
    resolution: unknown,
    mode: Grok15WorkflowMode | Grok15VideoMode,
): '480p' | '720p' | '1080p' {
    const raw = String(resolution ?? '').trim().toLowerCase();
    let out: '480p' | '720p' | '1080p' = '720p';
    if (raw.includes('480')) out = '480p';
    else if (raw.includes('1080')) out = '1080p';
    else if (raw.includes('720')) out = '720p';
    // 官方：reference-to-video 最高 720p；剪辑输出也 capped 720p（且不发送 resolution）
    if ((mode === 'r2v' || mode === 'edit') && out === '1080p') return '720p';
    return out;
}

/**
 * 画布引用 → 官方 prompt 标签 <IMAGE_N>
 * 兼容：@img1（旧）、@1 / @图片1（pill 底层 token）
 */
export function convertGrokPromptToOfficialImageTags(prompt: string): string {
    return String(prompt || '')
        .replace(/@img(\d+)/gi, '<IMAGE_$1>')
        .replace(/@图片(\d+)/g, '<IMAGE_$1>')
        .replace(/@(\d+)/g, '<IMAGE_$1>');
}

/** 画布 pill token → 旧版 Grok /v2 的 @imgN */
export function convertGrokPromptToImgTags(prompt: string): string {
    return String(prompt || '')
        .replace(/@img(\d+)/gi, '@img$1')
        .replace(/@图片(\d+)/g, '@img$1')
        .replace(/@(\d+)/g, '@img$1');
}

export function normalizeGrok15ReferenceVoices(value: unknown): string[] {
    if (!Array.isArray(value)) return [];
    const allowed = new Set(GROK_15_REFERENCE_VOICES.map((v) => v.id));
    const out: string[] = [];
    for (const item of value) {
        const id = String(item || '')
            .trim()
            .toLowerCase();
        if (!id || !allowed.has(id) || out.includes(id)) continue;
        out.push(id);
        if (out.length >= 3) break;
    }
    return out;
}

export function grok15VideoGenerationsPath(baseUrl: string): string {
    return `${String(baseUrl || '').replace(/\/+$/, '')}/xai/v1/videos/generations`;
}

export function grok15VideoEditsPath(baseUrl: string): string {
    return `${String(baseUrl || '').replace(/\/+$/, '')}/xai/v1/videos/edits`;
}

export function grok15VideoExtensionsPath(baseUrl: string): string {
    return `${String(baseUrl || '').replace(/\/+$/, '')}/xai/v1/videos/extensions`;
}

/** 默认分组密钥：OpenAI 兼容 POST /v1/videos */
export function grok15VideoOpenAiCompatPath(baseUrl: string): string {
    return `${String(baseUrl || '').replace(/\/+$/, '')}/v1/videos`;
}

/** 已解析的渠道分组：仅 `default` 走 /v1/videos */
export function grok15UsesOpenAiCompatPath(resolvedGroup: string | undefined | null): boolean {
    return String(resolvedGroup || '').trim().toLowerCase() === 'default';
}

export function grok15IsOpenAiCompatUrl(url: string | undefined | null): boolean {
    const u = String(url || '');
    return u.includes('/v1/videos') && !u.includes('/xai/');
}

function unwrapMediaUrl(value: unknown): string {
    if (typeof value === 'string' && value.trim()) return value.trim();
    if (value && typeof value === 'object' && !Array.isArray(value)) {
        const url = (value as { url?: unknown }).url;
        if (typeof url === 'string' && url.trim()) return url.trim();
    }
    return '';
}

/**
 * Comfly 默认分组「openai视频格式」：POST /v1/videos JSON
 * 网关 DisallowUnknownFields：不要 duration / size；时长用 seconds，比例仍用 aspect_ratio。
 */
export function applyGrok15OpenAiCompatPayload(
    payload: Record<string, unknown>,
): Record<string, unknown> {
    const image = unwrapMediaUrl(payload.image);
    const video = unwrapMediaUrl(payload.video);
    const refs = Array.isArray(payload.reference_images)
        ? payload.reference_images.map(unwrapMediaUrl).filter(Boolean)
        : [];
    const durationRaw = payload.seconds ?? payload.duration;
    const secondsNum = typeof durationRaw === 'number'
        ? durationRaw
        : parseInt(String(durationRaw || ''), 10);
    const next: Record<string, unknown> = {
        model: payload.model,
        prompt: payload.prompt,
    };
    if (Number.isFinite(secondsNum) && secondsNum > 0) {
        next.seconds = String(Math.floor(secondsNum));
    }
    const aspect = String(payload.aspect_ratio || '').trim();
    if (aspect) next.aspect_ratio = aspect;
    const resolution = String(payload.resolution || '').trim();
    if (resolution) next.resolution = resolution;
    if (image) next.image = image;
    else if (refs.length === 1) next.image = refs[0];
    if (refs.length > 1) next.reference_images = refs;
    if (video) next.video = video;
    return next;
}

export function grok15VideoSubmitPath(
    baseUrl: string,
    mode: Grok15WorkflowMode,
    options?: { openAiCompat?: boolean },
): string {
    if (options?.openAiCompat) return grok15VideoOpenAiCompatPath(baseUrl);
    if (mode === 'edit') return grok15VideoEditsPath(baseUrl);
    if (mode === 'extend') return grok15VideoExtensionsPath(baseUrl);
    return grok15VideoGenerationsPath(baseUrl);
}

export function grok15VideoPollPath(
    baseUrl: string,
    requestId: string,
    options?: { openAiCompat?: boolean },
): string {
    if (options?.openAiCompat) {
        return `${grok15VideoOpenAiCompatPath(baseUrl)}/${encodeURIComponent(requestId)}`;
    }
    return `${String(baseUrl || '').replace(/\/+$/, '')}/xai/v1/videos/${encodeURIComponent(requestId)}`;
}

/** 第三方 /xai 文档要求 debug_accept_unset_ratio_model；OpenAI /v1/videos 不带 */
export function grok15VideoRequestHeaders(
    apiKey: string,
    options?: { openAiCompat?: boolean },
): Record<string, string> {
    const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
    };
    if (!options?.openAiCompat) {
        headers.debug_accept_unset_ratio_model = 'true';
    }
    return headers;
}

export function applyGrok15WorkflowModeChange(
    settings: Record<string, unknown>,
    mode: Grok15WorkflowMode,
): Record<string, unknown> {
    const uiMode: Grok15UiMode = mode === 'i2v' ? 't2v' : mode;
    const next: Record<string, unknown> = {
        ...settings,
        [GROK_15_SETTINGS_WORKFLOW_KEY]: uiMode,
    };
    if (uiMode === 'r2v') {
        const res = String(next.resolution || '').toLowerCase();
        if (res.includes('1080')) next.resolution = '720p';
    }
    if (uiMode !== 'r2v') {
        // 非参考模式不携带音色，避免误发
        if (GROK_15_SETTINGS_VOICES_KEY in next) {
            delete next[GROK_15_SETTINGS_VOICES_KEY];
        }
    }
    return next;
}
