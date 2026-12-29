/**
 * Comfly /fal 前缀：将官方 queue.fal.run / fal.run 替换为 {baseUrl}/fal
 */
import { localizeGenerationVendorErrorMessage } from './apiGenerationErrorMessage';
import { contentStore } from './contentStore';
import { isRemoteHttpUrl, isTauriAssetProtocolUrl } from './canvasStorageMode';
import { fetchWithTauriProxy } from './tauriProxy';
import {
    getStablePollDelay,
    readGenerationPollJson,
    runGenerationPollRequestOrDemote,
    type GenerationPollLane,
} from './pollRequestGate';
import { generationPollScheduler } from './pollScheduler';
import { awaitCanvasViewportGestureIdle } from './canvasDragState';
import { KLING_45_FAL } from './kling45Fal';
import { isGeminiOmniFlashSoonQueueUrl } from './geminiOmniFlashSoonQueue';
import { isSoonStudioFalGateway, isSoonStudioFalRequestUrl } from './soonStudioFal';
import { soonAccountApiOrigin } from './platformApi';

async function waitForFalPoll(taskKey: string, attempt: number, signal?: AbortSignal): Promise<void> {
    const hiddenMultiplier =
        typeof document !== 'undefined' && document.visibilityState === 'hidden' ? 4 : 1;
    await generationPollScheduler.wait(getStablePollDelay(
        Math.min(2000 * hiddenMultiplier, 30_000),
        taskKey,
        attempt,
    ), signal);
}

async function fetchFalResponse(
    url: string,
    apiKey: string,
    lane: { current: GenerationPollLane },
    signal?: AbortSignal,
): Promise<Response | null> {
    signal?.throwIfAborted();
    // The shared generation gate owns the pre-request canvas-idle barrier.
    const response = await runGenerationPollRequestOrDemote(lane, querySignal => fetchWithTauriProxy(url, {
        headers: { Authorization: `Bearer ${apiKey}` },
        signal: signal ? AbortSignal.any([signal, querySignal]) : querySignal,
    }));
    signal?.throwIfAborted();
    if (response && isSoonStudioFalRequestUrl(url) && [400, 401, 403, 404, 410, 422].includes(response.status)) {
        const error = await readFalJson(response).catch(() => ({}));
        throw new Error(`Soon Fal HTTP ${response.status} · ${parseFalErrorMessage(error)}`);
    }
    // SoonStudio：response_url 返回 202 表示结果仍未就绪，COMPLETED 本身不算成功。
    if (response?.status === 202 && (isSoonStudioFalRequestUrl(url) || isGeminiOmniFlashSoonQueueUrl(url))) return null;
    return response;
}

/** SoonStudio 必须用返回的 response_url 取结果，不能只看 status 包。 */
function acceptFalStatusPayload(falPrefix: string, responseUrl: string): boolean {
    return !(responseUrl && isSoonStudioFalGateway(falPrefix));
}

async function readFalJson(response: Response): Promise<Record<string, unknown>> {
    return readGenerationPollJson(response);
}

export const FAL_GLOBAL_BASE_URL_KEY = 'qiaodoumayi_global_base_url';
export const DEFAULT_FAL_BASE_URL = 'https://ai.comfly.org';

export function normalizeBaseUrl(url: string): string {
    const trimmed = String(url || '').trim().replace(/\/+$/, '');
    return trimmed || DEFAULT_FAL_BASE_URL;
}

export function getFalPrefix(baseUrl: string): string {
    const cleaned = normalizeBaseUrl(baseUrl);
    if (isSoonStudioFalGateway(cleaned)) return `${soonAccountApiOrigin(cleaned)}/fal`;
    if (cleaned.endsWith('/fal')) return cleaned;
    return `${cleaned}/fal`;
}

export function replaceQueuePrefix(url: string, falPrefix: string): string {
    return String(url || '')
        .replace(/^https?:\/\/queue\.fal\.run/i, falPrefix)
        .replace(/^https?:\/\/fal\.run/i, falPrefix);
}

export function normalizeFalRequestUrl(rawUrl: string | undefined, falPrefix: string): string {
    const value = String(rawUrl || '').trim();
    if (!value) return '';
    // Soon can return HTTP task URLs from an HTTPS submission.
    if (/^http:\/\//i.test(value) && isSoonStudioFalRequestUrl(value)) return value.replace(/^http:/i, 'https:');
    if (/^https?:\/\//i.test(value)) return replaceQueuePrefix(value, falPrefix);
    if (value.startsWith('/')) return `${falPrefix}${value}`;
    return `${falPrefix}/${value}`;
}

export function pickFalVideoId(obj: Record<string, unknown> | null | undefined): string {
    if (!obj || typeof obj !== 'object') return '';
    const direct = String((obj as { video_id?: string }).video_id || '');
    if (direct) return direct;
    const nested =
        obj.output && typeof obj.output === 'object'
            ? pickFalVideoId(obj.output as Record<string, unknown>)
            : obj.data && typeof obj.data === 'object' && !Array.isArray(obj.data)
              ? pickFalVideoId(obj.data as Record<string, unknown>)
              : '';
    return nested;
}

export function pickFalVideoUrl(obj: Record<string, unknown> | null | undefined): string {
    if (!obj || typeof obj !== 'object') return '';
    const video = obj.video as { url?: string } | string | undefined;
    if (typeof video === 'string' && /^https?:\/\//i.test(video)) return video;
    if (video && typeof video === 'object' && video.url) return String(video.url);
    for (const key of ['output', 'data', 'result'] as const) {
        const nested = obj[key];
        if (nested && typeof nested === 'object' && !Array.isArray(nested)) {
            const found = pickFalVideoUrl(nested as Record<string, unknown>);
            if (found) return found;
        }
        if (Array.isArray(nested)) {
            for (const item of nested) {
                if (!item || typeof item !== 'object') continue;
                const found = pickFalVideoUrl(item as Record<string, unknown>);
                if (found) return found;
                const url = String((item as { url?: string }).url || '');
                if (/^https?:\/\//i.test(url)) return url;
            }
        }
    }
    const videos = obj.videos;
    if (Array.isArray(videos)) {
        for (const item of videos) {
            if (!item || typeof item !== 'object') continue;
            const url = String((item as { url?: string }).url || '');
            if (/^https?:\/\//i.test(url)) return url;
        }
    }
    const direct = String(
        (obj as { video_url?: string }).video_url ||
            (obj as { url?: string }).url ||
            (typeof obj.output === 'string' ? obj.output : '') ||
            '',
    );
    return direct.startsWith('http') ? direct : '';
}

export function pickFalAudioUrl(obj: Record<string, unknown> | null | undefined): string {
    if (!obj || typeof obj !== 'object') return '';
    const audio = obj.audio as { url?: string } | undefined;
    if (audio?.url) return String(audio.url);
    if (Array.isArray(obj.stems)) {
        for (const stem of obj.stems) {
            if (stem && typeof stem === 'object') {
                const stemUrl = (stem as { audio?: { url?: unknown }; url?: unknown }).audio?.url
                    ?? (stem as { url?: unknown }).url;
                if (typeof stemUrl === 'string' && /^https?:\/\//i.test(stemUrl.trim())) {
                    return stemUrl.trim();
                }
            }
        }
    }
    const nested =
        obj.output && typeof obj.output === 'object'
            ? pickFalAudioUrl(obj.output as Record<string, unknown>)
            : obj.data && typeof obj.data === 'object' && !Array.isArray(obj.data)
              ? pickFalAudioUrl(obj.data as Record<string, unknown>)
              : obj.response && typeof obj.response === 'object' && !Array.isArray(obj.response)
                ? pickFalAudioUrl(obj.response as Record<string, unknown>)
                : '';
    if (nested) return nested;
    const direct = String((obj as { audio_url?: string }).audio_url || '');
    return direct.startsWith('http') ? direct : '';
}

export function pickFalAudioText(obj: Record<string, unknown> | null | undefined): string {
    if (!obj || typeof obj !== 'object') return '';
    if (typeof obj.text === 'string' && obj.text.trim()) return obj.text;
    const nested =
        obj.output && typeof obj.output === 'object'
            ? pickFalAudioText(obj.output as Record<string, unknown>)
            : obj.data && typeof obj.data === 'object' && !Array.isArray(obj.data)
              ? pickFalAudioText(obj.data as Record<string, unknown>)
              : '';
    return nested;
}

export function pickFalAudioDuration(obj: Record<string, unknown> | null | undefined): number | undefined {
    if (!obj || typeof obj !== 'object') return undefined;
    const n = Number((obj as { duration?: unknown }).duration);
    if (Number.isFinite(n) && n > 0) return n;
    const ms = Number((obj as { duration_ms?: unknown }).duration_ms);
    if (Number.isFinite(ms) && ms > 0) return ms / 1000;
    const nested =
        obj.output && typeof obj.output === 'object'
            ? pickFalAudioDuration(obj.output as Record<string, unknown>)
            : obj.data && typeof obj.data === 'object' && !Array.isArray(obj.data)
              ? pickFalAudioDuration(obj.data as Record<string, unknown>)
              : undefined;
    return nested;
}

export function pickFalCustomVoiceId(obj: Record<string, unknown> | null | undefined): string {
    if (!obj || typeof obj !== 'object') return '';
    const id = String((obj as { custom_voice_id?: unknown; customVoiceId?: unknown }).custom_voice_id
        || (obj as { customVoiceId?: unknown }).customVoiceId
        || '').trim();
    if (id) return id;
    const nested =
        obj.output && typeof obj.output === 'object'
            ? pickFalCustomVoiceId(obj.output as Record<string, unknown>)
            : obj.data && typeof obj.data === 'object' && !Array.isArray(obj.data)
              ? pickFalCustomVoiceId(obj.data as Record<string, unknown>)
              : '';
    return nested;
}

function pickLayerImageUrls(obj: Record<string, unknown>): string[] {
    if (!Array.isArray(obj.layers)) return [];
    return (obj.layers as Array<{ url?: string; image?: { url?: string } }>)
        .map((layer) => String(layer?.image?.url || layer?.url || '').trim())
        .filter(Boolean);
}

export function pickFalImageUrls(obj: Record<string, unknown> | null | undefined): string[] {
    if (!obj || typeof obj !== 'object') return [];
    const fromLayers = pickLayerImageUrls(obj);
    const fromImages = Array.isArray(obj.images)
        ? (obj.images as Array<{ url?: string }>).map((i) => String(i?.url || '')).filter(Boolean)
        : [];
    // layerize 可能只在 layers[] 里给齐全部透明层；images[] 有时只有底图
    if (fromLayers.length > fromImages.length) return fromLayers;
    if (fromImages.length > 0) return fromImages;
    if (fromLayers.length > 0) return fromLayers;
    const nested =
        obj.output && typeof obj.output === 'object'
            ? pickFalImageUrls(obj.output as Record<string, unknown>)
            : obj.data && typeof obj.data === 'object' && !Array.isArray(obj.data)
              ? pickFalImageUrls(obj.data as Record<string, unknown>)
              : [];
    if (nested.length > 0) return nested;
    const single = String(
        (obj.image as { url?: string } | undefined)?.url ||
            // svg-layering：画布显示 PNG 预览图（svg 文件另作附件下载）
            (obj.preview_image as { url?: string } | undefined)?.url ||
            (obj as { url?: string }).url ||
            '',
    );
    return single ? [single] : [];
}

/** svg-layering 的可下载 SVG 文件地址（svg.url），无则空串 */
export function pickFalSvgUrl(obj: Record<string, unknown> | null | undefined): string {
    if (!obj || typeof obj !== 'object') return '';
    const direct = String((obj.svg as { url?: string } | undefined)?.url || '');
    if (direct) return direct;
    const inner =
        obj.output && typeof obj.output === 'object'
            ? pickFalSvgUrl(obj.output as Record<string, unknown>)
            : obj.data && typeof obj.data === 'object' && !Array.isArray(obj.data)
              ? pickFalSvgUrl(obj.data as Record<string, unknown>)
              : '';
    return inner;
}

function readFalStatus(data: Record<string, unknown>): string {
    const nested =
        data.data && typeof data.data === 'object' && !Array.isArray(data.data)
            ? (data.data as Record<string, unknown>)
            : null;
    return String(data.status || data.state || nested?.status || nested?.state || '').toUpperCase();
}

export function isFalFailedStatus(status: string): boolean {
    const s = status.toUpperCase();
    return s === 'FAILED' || s === 'FAILURE' || s === 'ERROR' || s === 'CANCELED' || s === 'CANCELLED';
}

function asErrorRecord(value: unknown): Record<string, unknown> | null {
    return value && typeof value === 'object' && !Array.isArray(value)
        ? (value as Record<string, unknown>)
        : null;
}

function clipFalErrorText(msg: string): string {
    return msg.length > 300 ? `${msg.slice(0, 300)}…` : msg;
}

function isGenericFalFailureText(msg: string): boolean {
    const t = msg.replace(/\s+/g, '');
    return (
        !t ||
        t === 'Fal任务失败' ||
        t === 'FAILURE' ||
        t === 'FAILED' ||
        t === 'ERROR' ||
        t === '[objectObject]'
    );
}

function mapFalImageSizeError(msg: string): string | null {
    if (!msg.includes('image_size')) return null;
    return '尺寸参数无效：请检查比例与 1K/2K/4K 组合，或改用 AUTO。勿使用 "3840x2160" 这类字符串。';
}

function isWeakFalHttpStatusText(msg: string): boolean {
    return /unexpected status code:\s*\d+/i.test(msg);
}

function formatFastApiLoc(loc: unknown): string {
    if (!Array.isArray(loc)) return '';
    return loc
        .filter((part) => typeof part === 'string' && part !== 'body')
        .join('.');
}

function readFalErrorText(value: unknown, depth = 0): string {
    if (depth > 6 || value == null || value === false) return '';
    if (typeof value === 'number' || typeof value === 'boolean') return String(value);
    if (typeof value === 'string') {
        const trimmed = value.trim();
        if (!trimmed) return '';
        if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
            try {
                return readFalErrorText(JSON.parse(trimmed), depth + 1);
            } catch {
                return trimmed;
            }
        }
        return trimmed;
    }
    if (Array.isArray(value)) {
        return value
            .map((item) => readFalErrorText(item, depth + 1))
            .filter((item) => item && !isGenericFalFailureText(item))
            .join('；');
    }
    const rec = asErrorRecord(value);
    if (!rec) return '';
    const loc = formatFastApiLoc(rec.loc);
    const preferred = [
        rec.msg,
        rec.message,
        rec.detail,
        rec.exception_message,
        rec.exception,
        rec.reason,
        rec.description,
        rec.body,
        rec.error,
        rec.fail_reason,
    ];
    for (const item of preferred) {
        const msg = readFalErrorText(item, depth + 1);
        if (!msg || isGenericFalFailureText(msg)) continue;
        return loc && !msg.startsWith(loc) ? `${loc}: ${msg}` : msg;
    }
    return loc;
}

function readFalLogMessage(value: unknown): string {
    if (!Array.isArray(value)) return '';
    for (let i = value.length - 1; i >= 0; i -= 1) {
        const item = value[i];
        if (typeof item === 'string' && item.trim()) return item.trim();
        const rec = asErrorRecord(item);
        const msg = String(rec?.message || rec?.msg || '').trim();
        if (msg) return msg;
    }
    return '';
}

/** 解析 Comfly fal-task 的 fail_reason / failure_details 为可读中文提示 */
export function parseFalErrorMessage(data: Record<string, unknown>): string {
    return localizeGenerationVendorErrorMessage(extractFalErrorMessage(data));
}

function extractFalErrorMessage(data: Record<string, unknown>): string {
    const nested = asErrorRecord(data.data);
    const bags = nested ? [data, nested] : [data];
    const candidates: unknown[] = [];
    for (const bag of bags) {
        candidates.push(
            bag.fail_reason,
            bag.failure_details,
            bag.error,
            bag.detail,
            bag.exception,
            bag.exception_message,
            bag.payload,
            bag.msg,
            bag.message,
        );
    }

    for (const candidate of candidates) {
        const msg = readFalErrorText(candidate);
        const sizeMapped = mapFalImageSizeError(msg);
        if (sizeMapped) return sizeMapped;
        if (isWeakFalHttpStatusText(msg)) {
            continue;
        }
        if (msg && !isGenericFalFailureText(msg)) return clipFalErrorText(msg);
    }

    for (const bag of bags) {
        const logMsg = readFalLogMessage(bag.logs);
        if (logMsg && !isGenericFalFailureText(logMsg) && !isWeakFalHttpStatusText(logMsg)) {
            return clipFalErrorText(logMsg);
        }
    }

    for (const bag of bags) {
        for (const key of ['detail', 'error', 'payload', 'fail_reason'] as const) {
            const rec = asErrorRecord(bag[key]);
            if (!rec) continue;
            try {
                const json = JSON.stringify(rec);
                if (json && json !== '{}') return clipFalErrorText(json);
            } catch {
                /* ignore */
            }
        }
    }

    const requestId = String(
        data.request_id || data.requestId || nested?.request_id || nested?.requestId || '',
    ).trim();
    return requestId ? `Fal 任务失败（${requestId}）` : 'Fal 任务失败';
}

export function throwIfFalTaskFailed(data: Record<string, unknown>): void {
    const status = readFalStatus(data);
    if (isFalFailedStatus(status)) {
        const msg = parseFalErrorMessage(data);
        console.error('[Fal] 任务失败', msg, data);
        throw new Error(msg);
    }
}

async function fetchFalResultJson(
    responseUrl: string,
    apiKey: string,
    lane: { current: GenerationPollLane },
    signal?: AbortSignal,
): Promise<Record<string, unknown> | null> {
    if (!responseUrl) return null;
    const resultResp = await fetchFalResponse(responseUrl, apiKey, lane, signal);
    if (!resultResp) return null;
    try {
        return await readFalJson(resultResp);
    } catch {
        return null;
    }
}

/** status=FAILURE 时错误细节通常在 response_url，不在 status 包本身 */
async function throwIfFalPollFailed(
    pollData: Record<string, unknown>,
    responseUrl: string,
    apiKey: string,
    lane: { current: GenerationPollLane },
    signal?: AbortSignal,
): Promise<void> {
    if (!isFalFailedStatus(readFalStatus(pollData))) return;
    const resultData = await fetchFalResultJson(responseUrl, apiKey, lane, signal);
    const merged = resultData ? { ...pollData, ...resultData } : pollData;
    const msg = parseFalErrorMessage(merged);
    console.error('[Fal] 任务失败', msg, merged);
    throw new Error(msg);
}

export type PollFalImagesOptions = {
    falPrefix: string;
    apiKey: string;
    modelPath: string;
    submitData: Record<string, unknown>;
    timeoutMs?: number;
    signal?: AbortSignal;
    onProgress?: (progress: number) => void;
    onRemoteTaskId?: (requestId: string) => void;
    /** 拿到最终结果载荷时回调（如 svg-layering 的 svg.url 需要从中取） */
    onResult?: (data: Record<string, unknown>) => void;
};

/**
 * 按 Topaz 高清放大同款流程：提交后轮询 queue/status，直到 images[].url 可用
 * 对齐 Comfly：IN_QUEUE | IN_PROGRESS | COMPLETED | FAILURE
 */
export async function pollFalUntilImages(options: PollFalImagesOptions): Promise<string[]> {
    const {
        falPrefix,
        apiKey,
        modelPath,
        submitData,
        timeoutMs = 20 * 60 * 1000,
        onProgress,
        signal,
    } = options;

    signal?.throwIfAborted();
    throwIfFalTaskFailed(submitData);

    let urls = pickFalImageUrls(submitData);
    let lastResultData: Record<string, unknown> = submitData;
    if (urls.length > 0) {
        options.onResult?.(submitData);
        return urls;
    }

    const nestedSubmit =
        submitData.data && typeof submitData.data === 'object' && !Array.isArray(submitData.data)
            ? (submitData.data as Record<string, unknown>)
            : submitData;

    const requestId = String(
        submitData.request_id ||
            submitData.requestId ||
            nestedSubmit.request_id ||
            nestedSubmit.requestId ||
            '',
    );
    let responseUrl = normalizeFalRequestUrl(
        String(submitData.response_url || nestedSubmit.response_url || ''),
        falPrefix,
    );
    let pollUrl = normalizeFalRequestUrl(
        String(submitData.status_url || nestedSubmit.status_url || ''),
        falPrefix,
    );
    if (!pollUrl && responseUrl) pollUrl = `${responseUrl}/status`;
    if (!pollUrl && requestId) {
        pollUrl = `${falPrefix}/${modelPath}/requests/${encodeURIComponent(requestId)}/status`;
    }
    if (!pollUrl) {
        throw new Error('Fal 任务未返回轮询地址');
    }
    if (requestId) options.onRemoteTaskId?.(requestId);

    const startedAt = Date.now();
    const pollScheduleKey = `fal:image:${requestId || pollUrl}`;
    const falPollLane = { current: 'fast' as GenerationPollLane };
    let pollAttempt = 0;
    while (true) {
        if (Date.now() - startedAt > timeoutMs) {
            throw new Error('Fal 任务超时，请稍后重试');
        }

        const pollResp = await fetchFalResponse(pollUrl, apiKey, falPollLane, signal);
        if (!pollResp) {
            await waitForFalPoll(pollScheduleKey, pollAttempt++, signal);
            continue;
        }
        let pollData: Record<string, unknown> = {};
        try {
            pollData = await readFalJson(pollResp);
        } catch {
            await waitForFalPoll(pollScheduleKey, pollAttempt++, signal);
            continue;
        }

        if (!responseUrl && isSoonStudioFalRequestUrl(pollUrl)) {
            const resultUrl = normalizeFalRequestUrl(String(pollData.response_url || ''), falPrefix);
            if (isSoonStudioFalRequestUrl(resultUrl)) responseUrl = resultUrl;
        }
        await throwIfFalPollFailed(pollData, responseUrl, apiKey, falPollLane, signal);

        signal?.throwIfAborted();
        const status = readFalStatus(pollData);
        if (acceptFalStatusPayload(falPrefix, responseUrl)) {
            urls = pickFalImageUrls(pollData);
            lastResultData = pollData;
        }
        const done = status === 'COMPLETED' || status === 'SUCCESS' || status === 'SUCCEEDED';

        if (done && responseUrl) {
            const resultResp = await fetchFalResponse(responseUrl, apiKey, falPollLane, signal);
            if (!resultResp) {
                await waitForFalPoll(pollScheduleKey, pollAttempt++, signal);
                continue;
            }
            const resultData = await readFalJson(resultResp);
            throwIfFalTaskFailed(resultData);
            const resultUrls = pickFalImageUrls(resultData);
            if (resultUrls.length >= urls.length && resultUrls.length > 0) {
                urls = resultUrls;
                lastResultData = resultData;
            }
            if (urls.length > 0) break;
            if (isFalFailedStatus(readFalStatus(resultData))) {
                throw new Error(parseFalErrorMessage(resultData));
            }
        }

        if (done && urls.length > 0) break;

        if (isFalFailedStatus(status)) {
            throw new Error(parseFalErrorMessage(pollData));
        }

        const elapsed = Date.now() - startedAt;
        await awaitCanvasViewportGestureIdle();
        signal?.throwIfAborted();
        onProgress?.(Math.min(90, 10 + Math.floor((elapsed / timeoutMs) * 80)));
        await waitForFalPoll(pollScheduleKey, pollAttempt++, signal);
    }
    await awaitCanvasViewportGestureIdle();
    signal?.throwIfAborted();
    onProgress?.(95);
    options.onResult?.(lastResultData);
    return urls;
}

export type PollFalVideoOptions = {
    falPrefix: string;
    apiKey: string;
    modelPath: string;
    submitData: Record<string, unknown>;
    timeoutMs?: number;
    signal?: AbortSignal;
    onProgress?: (progress: number) => void;
    onResult?: (data: Record<string, unknown>) => void;
};

/** Fal 视频任务轮询，直到 video.url 可用 */
export async function pollFalUntilVideo(options: PollFalVideoOptions): Promise<string> {
    const {
        falPrefix,
        apiKey,
        modelPath,
        submitData,
        timeoutMs = 20 * 60 * 1000,
        onProgress,
        signal,
    } = options;

    signal?.throwIfAborted();
    throwIfFalTaskFailed(submitData);

    let videoUrl = pickFalVideoUrl(submitData);
    if (videoUrl) {
        options.onResult?.(submitData);
        return videoUrl;
    }

    const nestedSubmit =
        submitData.data && typeof submitData.data === 'object' && !Array.isArray(submitData.data)
            ? (submitData.data as Record<string, unknown>)
            : submitData;

    const requestId = String(
        submitData.request_id ||
            submitData.requestId ||
            submitData.id ||
            submitData.task_id ||
            nestedSubmit.request_id ||
            nestedSubmit.requestId ||
            nestedSubmit.id ||
            nestedSubmit.task_id ||
            '',
    );
    let responseUrl = normalizeFalRequestUrl(
        String(submitData.response_url || nestedSubmit.response_url || submitData.responseUrl || ''),
        falPrefix,
    );
    let pollUrl = normalizeFalRequestUrl(
        String(
            submitData.status_url ||
                nestedSubmit.status_url ||
                submitData.pollUrl ||
                submitData.poll_url ||
                nestedSubmit.pollUrl ||
                nestedSubmit.poll_url ||
                '',
        ),
        falPrefix,
    );
    if (!responseUrl && requestId) {
        responseUrl = `${falPrefix}/${modelPath}/requests/${encodeURIComponent(requestId)}`;
    }
    if (!pollUrl && responseUrl) pollUrl = `${responseUrl.replace(/\/status\/?$/, '')}/status`;
    if (!pollUrl && requestId) {
        pollUrl = `${falPrefix}/${modelPath}/requests/${encodeURIComponent(requestId)}/status`;
    }
    if (!pollUrl) {
        throw new Error('Fal 视频任务未返回轮询地址');
    }

    const startedAt = Date.now();
    const kling45 = modelPath.startsWith(`${KLING_45_FAL.modelName}/`);
    if (kling45) {
        const origin = new URL(falPrefix).origin;
        if ([pollUrl, responseUrl].some(url => url && new URL(url).origin !== origin)) {
            throw new Error('Fal 视频任务返回的查询地址与提交渠道不一致');
        }
    }
    const pollScheduleKey = `fal:video:${requestId || pollUrl}`;
    const falPollLane = { current: 'fast' as GenerationPollLane };
    let pollAttempt = 0;
    while (!videoUrl) {
        if (Date.now() - startedAt > timeoutMs) {
            throw new Error('Fal 视频任务超时，请稍后重试');
        }

        const pollResp = await fetchFalResponse(pollUrl, apiKey, falPollLane, signal);
        if (!pollResp) {
            await waitForFalPoll(pollScheduleKey, pollAttempt++, signal);
            continue;
        }
        let pollData: Record<string, unknown> = {};
        try {
            pollData = await readFalJson(pollResp);
        } catch {
            if (kling45 && pollResp.status === 403) throw new Error('Fal HTTP 403');
            await waitForFalPoll(pollScheduleKey, pollAttempt++, signal);
            continue;
        }

        if (kling45 && pollResp.status === 403) throw new Error(parseFalErrorMessage(pollData));
        await throwIfFalPollFailed(pollData, responseUrl, apiKey, falPollLane, signal);

        signal?.throwIfAborted();
        const status = readFalStatus(pollData);
        const completed = status === 'COMPLETED' || status === 'SUCCESS';
        if (acceptFalStatusPayload(falPrefix, responseUrl)) videoUrl = pickFalVideoUrl(pollData);

        if (videoUrl) {
            options.onResult?.(pollData);
            break;
        }

        if (completed && !videoUrl && responseUrl) {
            const resultResp = await fetchFalResponse(responseUrl, apiKey, falPollLane, signal);
            if (!resultResp) {
                await waitForFalPoll(pollScheduleKey, pollAttempt++, signal);
                continue;
            }
            const resultData = await readFalJson(resultResp);
            if (kling45 && resultResp.status === 403) throw new Error(parseFalErrorMessage(resultData));
            throwIfFalTaskFailed(resultData);
            videoUrl = pickFalVideoUrl(resultData);
            if (videoUrl) {
                options.onResult?.(resultData);
                break;
            }
            if (isFalFailedStatus(readFalStatus(resultData))) {
                throw new Error(parseFalErrorMessage(resultData));
            }
        }

        if (isFalFailedStatus(status)) {
            throw new Error(parseFalErrorMessage(pollData));
        }

        const elapsed = Date.now() - startedAt;
        await awaitCanvasViewportGestureIdle();
        signal?.throwIfAborted();
        onProgress?.(Math.min(90, 10 + Math.floor((elapsed / timeoutMs) * 80)));
        await waitForFalPoll(pollScheduleKey, pollAttempt++, signal);
    }
    await awaitCanvasViewportGestureIdle();
    signal?.throwIfAborted();
    onProgress?.(95);
    return videoUrl;
}

export type PollFalAudioOptions = {
    falPrefix: string;
    apiKey: string;
    modelPath: string;
    submitData: Record<string, unknown>;
    timeoutMs?: number;
    onProgress?: (progress: number) => void;
};

export type FalAudioResult = {
    audioUrl: string;
    text: string;
    duration?: number;
    customVoiceId?: string;
    rawData?: Record<string, unknown>;
};

/** Fal 音频任务轮询，直到 audio.url 或 stems[].audio.url 可用 */
export async function pollFalUntilAudio(options: PollFalAudioOptions): Promise<FalAudioResult> {
    const {
        falPrefix,
        apiKey,
        modelPath,
        submitData,
        timeoutMs = 15 * 60 * 1000,
        onProgress,
    } = options;

    throwIfFalTaskFailed(submitData);

    const readResult = (data: Record<string, unknown>): FalAudioResult | null => {
        const audioUrl = pickFalAudioUrl(data);
        if (!audioUrl) return null;
        return {
            audioUrl,
            text: pickFalAudioText(data),
            duration: pickFalAudioDuration(data),
            customVoiceId: pickFalCustomVoiceId(data) || undefined,
            rawData: data,
        };
    };

    let result = readResult(submitData);
    if (result) return result;

    const nestedSubmit =
        submitData.data && typeof submitData.data === 'object' && !Array.isArray(submitData.data)
            ? (submitData.data as Record<string, unknown>)
            : submitData;

    const requestId = String(
        submitData.request_id ||
            submitData.requestId ||
            nestedSubmit.request_id ||
            nestedSubmit.requestId ||
            '',
    );
    const responseUrl = normalizeFalRequestUrl(
        String(submitData.response_url || nestedSubmit.response_url || ''),
        falPrefix,
    );
    let pollUrl = normalizeFalRequestUrl(
        String(submitData.status_url || nestedSubmit.status_url || ''),
        falPrefix,
    );
    if (!pollUrl && responseUrl) pollUrl = `${responseUrl}/status`;
    if (!pollUrl && requestId) {
        pollUrl = `${falPrefix}/${modelPath}/requests/${encodeURIComponent(requestId)}/status`;
    }
    if (!pollUrl) {
        throw new Error('Fal 音频任务未返回轮询地址');
    }

    const startedAt = Date.now();
    const pollScheduleKey = `fal:audio:${requestId || pollUrl}`;
    const falPollLane = { current: 'fast' as GenerationPollLane };
    let pollAttempt = 0;
    while (!result) {
        if (Date.now() - startedAt > timeoutMs) {
            throw new Error('Fal 音频任务超时，请稍后重试');
        }

        const pollResp = await fetchFalResponse(pollUrl, apiKey, falPollLane);
        if (!pollResp) {
            await waitForFalPoll(pollScheduleKey, pollAttempt++);
            continue;
        }
        let pollData: Record<string, unknown> = {};
        try {
            pollData = await readFalJson(pollResp);
        } catch {
            await waitForFalPoll(pollScheduleKey, pollAttempt++);
            continue;
        }

        await throwIfFalPollFailed(pollData, responseUrl, apiKey, falPollLane);

        const status = readFalStatus(pollData);
        if (acceptFalStatusPayload(falPrefix, responseUrl)) result = readResult(pollData);

        if (status === 'COMPLETED' && result) break;

        if (status === 'COMPLETED' && !result && responseUrl) {
            const resultResp = await fetchFalResponse(responseUrl, apiKey, falPollLane);
            if (!resultResp) {
                await waitForFalPoll(pollScheduleKey, pollAttempt++);
                continue;
            }
            const resultData = await readFalJson(resultResp);
            throwIfFalTaskFailed(resultData);
            result = readResult(resultData);
            if (result) break;
            if (isFalFailedStatus(readFalStatus(resultData))) {
                throw new Error(parseFalErrorMessage(resultData));
            }
        }

        if (isFalFailedStatus(status)) {
            throw new Error(parseFalErrorMessage(pollData));
        }

        const elapsed = Date.now() - startedAt;
        await awaitCanvasViewportGestureIdle();
        onProgress?.(Math.min(90, 10 + Math.floor((elapsed / timeoutMs) * 80)));
        await waitForFalPoll(pollScheduleKey, pollAttempt++);
    }
    await awaitCanvasViewportGestureIdle();
    onProgress?.(95);
    if (!result) throw new Error('未获取到音频结果');
    return result;
}

export type Fal3dResult = {
    sourceUrl: string;
    format: string;
    thumbnailUrl: string;
    extras?: Array<{ format: string; url: string; fileName?: string }>;
};

export type PollFal3dOptions = {
    falPrefix: string;
    apiKey: string;
    modelPath: string;
    submitData: Record<string, unknown>;
    timeoutMs?: number;
    onProgress?: (progress: number) => void;
    pickResult: (data: Record<string, unknown> | null | undefined) => Fal3dResult | null;
};

/** Fal 3D 任务轮询，直到 GLB/OBJ URL 可用 */
export async function pollFalUntil3d(options: PollFal3dOptions): Promise<Fal3dResult> {
    const {
        falPrefix,
        apiKey,
        modelPath,
        submitData,
        timeoutMs = 20 * 60 * 1000,
        onProgress,
        pickResult,
    } = options;

    throwIfFalTaskFailed(submitData);

    let result = pickResult(submitData);
    if (result) return result;

    const nestedSubmit =
        submitData.data && typeof submitData.data === 'object' && !Array.isArray(submitData.data)
            ? (submitData.data as Record<string, unknown>)
            : submitData;

    const requestId = String(
        submitData.request_id ||
            submitData.requestId ||
            nestedSubmit.request_id ||
            nestedSubmit.requestId ||
            '',
    );
    const responseUrl = normalizeFalRequestUrl(
        String(submitData.response_url || nestedSubmit.response_url || ''),
        falPrefix,
    );
    let pollUrl = normalizeFalRequestUrl(
        String(submitData.status_url || nestedSubmit.status_url || ''),
        falPrefix,
    );
    if (!pollUrl && responseUrl) pollUrl = `${responseUrl}/status`;
    if (!pollUrl && requestId) {
        pollUrl = `${falPrefix}/${modelPath}/requests/${encodeURIComponent(requestId)}/status`;
    }
    if (!pollUrl) {
        throw new Error('Fal 3D 任务未返回轮询地址');
    }

    const startedAt = Date.now();
    const pollScheduleKey = `fal:3d:${requestId || pollUrl}`;
    const falPollLane = { current: 'fast' as GenerationPollLane };
    let pollAttempt = 0;
    while (!result) {
        if (Date.now() - startedAt > timeoutMs) {
            throw new Error('Fal 3D 任务超时，请稍后重试');
        }

        const pollResp = await fetchFalResponse(pollUrl, apiKey, falPollLane);
        if (!pollResp) {
            await waitForFalPoll(pollScheduleKey, pollAttempt++);
            continue;
        }
        let pollData: Record<string, unknown> = {};
        try {
            pollData = await readFalJson(pollResp);
        } catch {
            await waitForFalPoll(pollScheduleKey, pollAttempt++);
            continue;
        }

        await throwIfFalPollFailed(pollData, responseUrl, apiKey, falPollLane);

        const status = readFalStatus(pollData);
        if (acceptFalStatusPayload(falPrefix, responseUrl)) result = pickResult(pollData);

        if (status === 'COMPLETED' && result) break;

        if (status === 'COMPLETED' && !result && responseUrl) {
            const resultResp = await fetchFalResponse(responseUrl, apiKey, falPollLane);
            if (!resultResp) {
                await waitForFalPoll(pollScheduleKey, pollAttempt++);
                continue;
            }
            const resultData = await readFalJson(resultResp);
            throwIfFalTaskFailed(resultData);
            result = pickResult(resultData);
            if (result) break;
            if (isFalFailedStatus(readFalStatus(resultData))) {
                throw new Error(parseFalErrorMessage(resultData));
            }
        }

        if (isFalFailedStatus(status)) {
            throw new Error(parseFalErrorMessage(pollData));
        }

        const elapsed = Date.now() - startedAt;
        await awaitCanvasViewportGestureIdle();
        onProgress?.(Math.min(90, 10 + Math.floor((elapsed / timeoutMs) * 80)));
        await waitForFalPoll(pollScheduleKey, pollAttempt++);
    }
    await awaitCanvasViewportGestureIdle();
    onProgress?.(95);
    if (!result) throw new Error('未获取到 3D 模型结果');
    return result;
}

export const FAL_REMBG_MODEL_PATH = 'fal-ai/imageutils/rembg';

async function blobUrlToDataUrl(blobUrl: string): Promise<string> {
    const blob = await fetch(blobUrl).then((r) => {
        if (!r.ok) throw new Error('无法读取本地图片');
        return r.blob();
    });
    return await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('本地图片转 Base64 失败'));
        reader.readAsDataURL(blob);
    });
}

/** 将画布图片内容转为 Fal imageutils 可接受的 image_url（公网 https 或 data URI） */
export async function resolveImageUrlForFalApi(raw: string): Promise<string> {
    let url = String(raw || '').trim();
    if (!url) throw new Error('没有图片内容');

    if (contentStore.isContentRef(url)) {
        await contentStore.init();
        const resolved = await contentStore.get(contentStore.extractId(url));
        if (!resolved) throw new Error('无法读取输入图片');
        url = resolved;
    }

    // Fal 云端无法拉取 convertFileSrc 的 http://asset.localhost/...
    if (url.startsWith('data:image/') || isRemoteHttpUrl(url)) {
        return url;
    }

    // WebView 可直读 blob / asset.localhost，勿走远程下载器
    if (url.startsWith('blob:') || isTauriAssetProtocolUrl(url)) {
        return blobUrlToDataUrl(url);
    }

    // Phase3-D：local-asset 等 prepare→data URL
    try {
        const { prepareAssetForModel, toBase64String } = await import('./modelAssetTransport');
        const prepared = await prepareAssetForModel({
            assetRef: url,
            modelId: 'generic-fal',
            purpose: 'image-reference',
            requestedTransportMode: 'base64',
        });
        return await toBase64String({ prepared, pureBase64: false });
    } catch {
        /* fall through */
    }

    const { getBlobFromUrl, blobToDataURL } = await import('../hooks/useGeneration/helpers');
    const blob = await getBlobFromUrl(url);
    return blobToDataURL(blob);
}

/** 将画布视频内容转为 Fal 可接受的 video_url（公网 https 或 data URI） */
export async function resolveVideoUrlForFalApi(raw: string): Promise<string> {
    let url = String(raw || '').trim();
    if (!url) throw new Error('没有视频内容');

    if (contentStore.isContentRef(url)) {
        await contentStore.init();
        const resolved = await contentStore.get(contentStore.extractId(url));
        if (!resolved) throw new Error('无法读取输入视频');
        url = resolved;
    }

    if (url.startsWith('data:video/') || isRemoteHttpUrl(url)) {
        return url;
    }

    if (url.startsWith('blob:') || isTauriAssetProtocolUrl(url)) {
        return blobUrlToDataUrl(url);
    }

    try {
        const { prepareAssetForModel, toBase64String } = await import('./modelAssetTransport');
        const prepared = await prepareAssetForModel({
            assetRef: url,
            modelId: 'generic-fal',
            purpose: 'video-reference',
            requestedTransportMode: 'base64',
        });
        return await toBase64String({ prepared, pureBase64: false });
    } catch {
        /* fall through */
    }

    const { getBlobFromUrl, blobToDataURL } = await import('../hooks/useGeneration/helpers');
    const blob = await getBlobFromUrl(url);
    return blobToDataURL(blob);
}

/** 将画布音频内容转为 Fal 可接受的 audio_url（公网 https 或 data URI） */
export async function resolveAudioUrlForFalApi(raw: string): Promise<string> {
    let url = String(raw || '').trim();
    if (!url) throw new Error('没有音频内容');

    if (contentStore.isContentRef(url)) {
        await contentStore.init();
        const resolved = await contentStore.get(contentStore.extractId(url));
        if (!resolved) throw new Error('无法读取输入音频');
        url = resolved;
    }

    if (url.startsWith('data:audio/') || isRemoteHttpUrl(url)) {
        return url;
    }

    if (url.startsWith('blob:') || isTauriAssetProtocolUrl(url)) {
        return blobUrlToDataUrl(url);
    }

    try {
        const { prepareAssetForModel, toBase64String } = await import('./modelAssetTransport');
        const prepared = await prepareAssetForModel({
            assetRef: url,
            modelId: 'generic-fal',
            purpose: 'audio-reference',
            requestedTransportMode: 'base64',
        });
        return await toBase64String({ prepared, pureBase64: false });
    } catch {
        /* fall through */
    }

    const { getBlobFromUrl, blobToDataURL } = await import('../hooks/useGeneration/helpers');
    const blob = await getBlobFromUrl(url);
    return blobToDataURL(blob);
}

export type RunFalRembgOptions = {
    falPrefix: string;
    apiKey: string;
    imageUrl: string;
    syncMode?: boolean;
    cropToBbox?: boolean;
    onProgress?: (progress: number) => void;
};

/** Fal imageutils/rembg：去除背景（Comfly /fal 前缀） */
export async function runFalRembg(options: RunFalRembgOptions): Promise<string> {
    const {
        falPrefix,
        apiKey,
        imageUrl,
        syncMode = false,
        cropToBbox = false,
        onProgress,
    } = options;

    const requestImageUrl = await resolveImageUrlForFalApi(imageUrl);
    const submitUrl = `${falPrefix}/${FAL_REMBG_MODEL_PATH}`;

    const submitResp = await fetchWithTauriProxy(submitUrl, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
            image_url: requestImageUrl,
            sync_mode: syncMode,
            crop_to_bbox: cropToBbox,
        }),
    });

    let submitData: Record<string, unknown> = {};
    try {
        submitData = (await submitResp.json()) as Record<string, unknown>;
    } catch {
        throw new Error('去除背景接口返回无效 JSON');
    }

    if (!submitResp.ok) {
        throw new Error(
            String(submitData.error || submitData.message || `去除背景提交失败 (${submitResp.status})`),
        );
    }

    throwIfFalTaskFailed(submitData);

    const urls = await pollFalUntilImages({
        falPrefix,
        apiKey,
        modelPath: FAL_REMBG_MODEL_PATH,
        submitData,
        onProgress,
    });

    if (!urls[0]) throw new Error('未获取到去背景结果');
    return urls[0];
}

export type RunFalVirtualTryOnOptions = {
    falPrefix: string;
    apiKey: string;
    modelId?: string;
    mode?: unknown;
    personImageUrl?: string;
    productImageUrl?: string;
    garmentImageUrls?: string[];
    imageUrls?: string[];
    numImages?: number;
    instruction?: string;
    aspectRatio?: string;
    seed?: number;
    signal?: AbortSignal;
    onProgress?: (progress: number) => void;
};

/** 商品合图（虚拟试穿 / 多图编辑 / 手持产品）：Google 单服装 / Bria FIBO-Edit-1.5（Comfly /fal 前缀） */
export async function runFalVirtualTryOn(options: RunFalVirtualTryOnOptions): Promise<string[]> {
    const {
        falPrefix,
        apiKey,
        modelId,
        mode,
        personImageUrl,
        productImageUrl,
        garmentImageUrls,
        imageUrls,
        numImages = 1,
        instruction,
        aspectRatio,
        seed,
        onProgress,
        signal,
    } = options;
    const {
        buildBriaFiboEditFalPayload,
        buildBriaProductHoldingFalPayload,
        buildBriaVirtualTryOnFalPayload,
        buildVirtualTryOnFalPayload,
        collectVirtualTryOnRefUrls,
        isBriaVirtualTryOnFalModel,
        isFiboEditVirtualTryOnMode,
        isProductHoldingVirtualTryOnMode,
        resolveVirtualTryOnFalApiPath,
    } = await import('./virtualTryOnFal');

    const editMode = isFiboEditVirtualTryOnMode(mode);
    const productHoldingMode = isProductHoldingVirtualTryOnMode(mode);
    const rawRefs = collectVirtualTryOnRefUrls({
        personImageUrl,
        garmentImageUrls: imageUrls?.length ? imageUrls : garmentImageUrls,
        productImageUrl,
    });
    if (editMode) {
        if (!rawRefs[0]) throw new Error('请提供至少 1 张参考图');
    } else if (productHoldingMode) {
        if (!rawRefs[0] || rawRefs.length < 2) throw new Error('请提供人物图和至少 1 张产品图');
    } else if (!rawRefs[0] || rawRefs.length < 2) {
        throw new Error('请提供人物图和服装图');
    }
    const resolvedRefs = await Promise.all(rawRefs.map((url) => resolveImageUrlForFalApi(url)));

    const payload = editMode
        ? buildBriaFiboEditFalPayload({
              imageUrls: resolvedRefs,
              instruction,
              aspectRatio,
              seed,
          })
        : productHoldingMode
          ? buildBriaProductHoldingFalPayload({
                personImageUrl: resolvedRefs[0],
                productImageUrls: resolvedRefs.slice(1),
                instruction,
                aspectRatio,
                seed,
            })
          : isBriaVirtualTryOnFalModel(modelId)
            ? buildBriaVirtualTryOnFalPayload({
                  personImageUrl: resolvedRefs[0],
                  garmentImageUrls: resolvedRefs.slice(1),
                  instruction,
                  aspectRatio,
                  seed,
              })
            : buildVirtualTryOnFalPayload({
                  personImageUrl: resolvedRefs[0],
                  productImageUrl: resolvedRefs[1],
                  numImages,
              });
    const modelPath = resolveVirtualTryOnFalApiPath(modelId, mode);
    const submitUrl = `${falPrefix}/${modelPath}`;

    signal?.throwIfAborted();
    const submitResp = await fetchWithTauriProxy(submitUrl, {
        method: 'POST',
        signal,
        headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify(payload),
    });

    let submitData: Record<string, unknown> = {};
    try {
        submitData = (await submitResp.json()) as Record<string, unknown>;
    } catch {
        throw new Error('商品合图接口返回无效 JSON');
    }

    if (!submitResp.ok) {
        throw new Error(
            String(submitData.error || submitData.message || `商品合图提交失败 (${submitResp.status})`),
        );
    }

    throwIfFalTaskFailed(submitData);

    const urls = await pollFalUntilImages({
        falPrefix,
        apiKey,
        modelPath,
        submitData,
        onProgress,
        signal,
    });

    if (!urls[0]) throw new Error('未获取到商品合图结果');
    return urls;
}

export type RunFalFibo2EditOptions = {
    falPrefix: string;
    apiKey: string;
    imageUrls: string[];
    instruction?: string;
    aspectRatio?: string;
    seed?: number;
    maskUrl?: string;
    signal?: AbortSignal;
    onProgress?: (progress: number) => void;
};

/** 指令改图：Bria Fibo 2.0 Edit（Comfly /fal 前缀） */
export async function runFalFibo2Edit(options: RunFalFibo2EditOptions): Promise<string[]> {
    const { falPrefix, apiKey, imageUrls, instruction, aspectRatio, seed, maskUrl, onProgress, signal } = options;
    const { FIBO2_EDIT_FAL_API_PATH, buildFibo2EditFalPayload } = await import('./fibo2EditFal');
    const resolved = await Promise.all(imageUrls.map((url) => resolveImageUrlForFalApi(url)));
    const resolvedMask = maskUrl ? await resolveImageUrlForFalApi(maskUrl) : '';
    const payload = buildFibo2EditFalPayload({
        imageUrls: resolved,
        instruction,
        aspectRatio,
        seed,
        maskUrl: resolvedMask,
    });
    const submitUrl = `${falPrefix}/${FIBO2_EDIT_FAL_API_PATH}`;
    signal?.throwIfAborted();
    const submitResp = await fetchWithTauriProxy(submitUrl, {
        method: 'POST',
        signal,
        headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify(payload),
    });
    let submitData: Record<string, unknown> = {};
    try {
        submitData = (await submitResp.json()) as Record<string, unknown>;
    } catch {
        throw new Error('指令改图接口返回无效 JSON');
    }
    if (!submitResp.ok) {
        throw new Error(String(submitData.error || submitData.message || `指令改图提交失败 (${submitResp.status})`));
    }
    throwIfFalTaskFailed(submitData);
    const urls = await pollFalUntilImages({
        falPrefix,
        apiKey,
        modelPath: FIBO2_EDIT_FAL_API_PATH,
        submitData,
        onProgress,
        signal,
    });
    if (!urls[0]) throw new Error('未获取到指令改图结果');
    return urls;
}

export type RunFalIdV2vOptions = {
    falPrefix: string;
    apiKey: string;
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
    signal?: AbortSignal;
    onProgress?: (progress: number) => void;
};

/** ID-V2V 风格重绘 / 光照重置（Comfly /fal 前缀） */
export async function runFalIdV2v(options: RunFalIdV2vOptions): Promise<string> {
    const { falPrefix, apiKey, onProgress, signal, ...params } = options;
    const { buildIdV2vFalPayload, idV2vApiPath, isIdV2vPosterOrImageUrl, normalizeIdV2vMode } = await import('./idV2vFal');
    const mode = normalizeIdV2vMode(params.mode);
    const modelPath = idV2vApiPath(mode);
    const requestVideoUrl = await resolveVideoUrlForFalApi(params.videoUrl);
    if (isIdV2vPosterOrImageUrl(requestVideoUrl)) {
        throw new Error('源视频读到的是封面图，无法提取帧。请重新连接视频节点');
    }
    const payload = buildIdV2vFalPayload({
        mode,
        prompt: params.prompt,
        videoUrl: requestVideoUrl,
        imageUrl: await resolveImageUrlForFalApi(params.imageUrl),
        resolution: params.resolution,
        numFrames: params.numFrames,
        segmentationPrompt: params.segmentationPrompt,
        numInferenceSteps: params.numInferenceSteps,
        guidanceScale: params.guidanceScale,
        vaceScale: params.vaceScale,
        seed: params.seed,
    });
    const submitUrl = `${falPrefix}/${modelPath}`;

    signal?.throwIfAborted();
    const submitResp = await fetchWithTauriProxy(submitUrl, {
        method: 'POST',
        signal,
        headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify(payload),
    });

    let submitData: Record<string, unknown> = {};
    try {
        submitData = (await submitResp.json()) as Record<string, unknown>;
    } catch {
        throw new Error('光照重置接口返回无效 JSON');
    }

    if (!submitResp.ok) {
        throw new Error(
            String(submitData.error || submitData.message || `光照重置提交失败 (${submitResp.status})`),
        );
    }

    throwIfFalTaskFailed(submitData);

    const videoUrl = await pollFalUntilVideo({
        falPrefix,
        apiKey,
        modelPath,
        submitData,
        onProgress,
        signal,
    });

    if (!videoUrl) throw new Error('未获取到光照重置视频');
    return videoUrl;
}
