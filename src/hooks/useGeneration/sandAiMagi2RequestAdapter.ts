/**
 * Sand AI MAGI-2（Soon）：
 * - 文生视频：POST /sand-ai/v1/magi-2/text-to-video   (x-studio-request-model: sand-ai/magi-2/text-to-video)
 * - 图生/首尾帧：POST /sand-ai/v1/magi-2/image-to-video (x-studio-request-model: sand-ai/magi-2/image-to-video)
 * - 全能参考：POST /sand-ai/v1/magi-2/reference-to-video (x-studio-request-model: sand-ai/magi-2/reference-to-video)
 * - 轮询：GET /sand-ai/requests/{request_id}（request_id 为 x-studio-client-task 的 UUID v4）
 */

import { soonVideoApiOrigin, soonVideoRequestHeaders, resolveSoonVideoApiKey } from '../../utils/soonVideoApi';
import {
    SAND_AI_MAGI2_MAX_AUDIOS,
    SAND_AI_MAGI2_MAX_IMAGES,
    SAND_AI_MAGI2_MAX_VIDEOS,
    clampSandAiMagi2Duration,
    isSandAiMagi2Model,
    resolveSandAiMagi2AspectRatio,
    type SandAiMagi2Mode,
} from '../../utils/sandAiMagi2Soon';

export const SAND_AI_MAGI2_NEED_SOON_KEY_ERROR = 'MAGI-2 走 Soon，请先在 Soon 端点配置 API Key';

export function sandAiMagi2ApiOrigin(submitUrl?: string): string {
    const raw = String(submitUrl || '').trim();
    if (/^https?:\/\//i.test(raw)) {
        try {
            return new URL(raw).origin;
        } catch {
            // fallback to configured Soon origin
        }
    }
    return soonVideoApiOrigin();
}

export function sandAiMagi2PollUrl(taskId: string, submitUrl?: string): string {
    return `${sandAiMagi2ApiOrigin(submitUrl)}/sand-ai/requests/${encodeURIComponent(taskId)}`;
}

export function generateSandAiMagi2ClientTaskId(): string {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
        return crypto.randomUUID();
    }
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
        const r = (Math.random() * 16) | 0;
        const v = c === 'x' ? r : (r & 0x3) | 0x8;
        return v.toString(16);
    });
}

export function resolveSandAiMagi2ApiKey(currentKey: string | undefined | null): string {
    return resolveSoonVideoApiKey(currentKey, SAND_AI_MAGI2_NEED_SOON_KEY_ERROR);
}

export function sandAiMagi2RequestHeaders(
    requestModel: string,
    apiKey?: string,
    clientTaskId?: string,
): Record<string, string> {
    return {
        ...soonVideoRequestHeaders(requestModel, apiKey),
        ...(clientTaskId ? { 'x-studio-client-task': clientTaskId } : {}),
    };
}

export function assertSandAiMagi2PublicHttps(url: string, label: string): string {
    const value = String(url || '').trim();
    if (!/^https:\/\//i.test(value)) {
        throw new Error(`${label}需要公网 HTTPS 地址`);
    }
    return value;
}

export function resolveSandAiMagi2Seed(raw: unknown): number | undefined {
    if (raw == null || raw === '') return undefined;
    const n = typeof raw === 'number' ? raw : Number(String(raw).trim());
    if (Number.isInteger(n) && n >= 0) return n;
    return undefined;
}

export type SandAiMagi2RequestPlan = {
    endpoint: string;
    apiKey: string;
    headers: Record<string, string>;
    clientTaskId: string;
    requestModel: string;
    effectiveMode: SandAiMagi2Mode;
    duration: number;
    aspectRatio?: string;
    generateAudio: boolean;
    payload: Record<string, unknown>;
};

export function planSandAiMagi2Request(params: {
    currentModel: string;
    apiKey?: string | null;
    mode: SandAiMagi2Mode;
    prompt: string;
    duration?: string | number;
    ratio?: string;
    generateAudio?: boolean;
    seed?: unknown;
    firstImage?: string;
    lastImage?: string;
    referenceImages?: string[];
    referenceVideos?: string[];
    referenceAudios?: string[];
    clientTaskId?: string;
}): SandAiMagi2RequestPlan | null {
    if (!isSandAiMagi2Model(params.currentModel)) return null;
    const apiKey = resolveSandAiMagi2ApiKey(params.apiKey);
    const clientTaskId = String(params.clientTaskId || '').trim() || generateSandAiMagi2ClientTaskId();
    const duration = clampSandAiMagi2Duration(params.duration);
    const aspectRatio = resolveSandAiMagi2AspectRatio(params.ratio);
    const generateAudio = params.generateAudio !== false;
    const seed = resolveSandAiMagi2Seed(params.seed);
    const trimmedPrompt = String(params.prompt || '').trim();
    const origin = soonVideoApiOrigin();

    if (params.mode === 'frames') {
        const firstImage = String(params.firstImage || '').trim();
        if (!firstImage) {
            throw new Error('请连接 MAGI-2 首帧图片');
        }
        assertSandAiMagi2PublicHttps(firstImage, '首帧图片');
        const lastImage = String(params.lastImage || '').trim();
        if (lastImage) {
            assertSandAiMagi2PublicHttps(lastImage, '尾帧图片');
        }
        const requestModel = 'sand-ai/magi-2/image-to-video';
        return {
            endpoint: `${origin}/sand-ai/v1/magi-2/image-to-video`,
            apiKey,
            headers: {
                Authorization: `Bearer ${apiKey}`,
                ...sandAiMagi2RequestHeaders(requestModel, apiKey, clientTaskId),
            },
            clientTaskId,
            requestModel,
            effectiveMode: 'frames',
            duration,
            aspectRatio,
            generateAudio,
            payload: {
                image: firstImage,
                ...(trimmedPrompt ? { prompt: trimmedPrompt } : {}),
                ...(lastImage ? { last_image: lastImage } : {}),
                ...(aspectRatio ? { aspect_ratio: aspectRatio } : {}),
                duration,
                generate_audio: generateAudio,
                ...(seed != null ? { seed } : {}),
            },
        };
    }

    const images = (params.referenceImages || [])
        .map((url) => String(url || '').trim())
        .filter(Boolean)
        .slice(0, SAND_AI_MAGI2_MAX_IMAGES);
    const videos = (params.referenceVideos || [])
        .map((url) => String(url || '').trim())
        .filter(Boolean)
        .slice(0, SAND_AI_MAGI2_MAX_VIDEOS);
    const audios = (params.referenceAudios || [])
        .map((url) => String(url || '').trim())
        .filter(Boolean)
        .slice(0, SAND_AI_MAGI2_MAX_AUDIOS);
    const hasRefs = images.length > 0 || videos.length > 0 || audios.length > 0;

    if (params.mode === 'reference' && hasRefs) {
        images.forEach((url) => assertSandAiMagi2PublicHttps(url, '参考图'));
        videos.forEach((url) => assertSandAiMagi2PublicHttps(url, '参考视频'));
        audios.forEach((url) => assertSandAiMagi2PublicHttps(url, '参考音频'));
        const requestModel = 'sand-ai/magi-2/reference-to-video';
        return {
            endpoint: `${origin}/sand-ai/v1/magi-2/reference-to-video`,
            apiKey,
            headers: {
                Authorization: `Bearer ${apiKey}`,
                ...sandAiMagi2RequestHeaders(requestModel, apiKey, clientTaskId),
            },
            clientTaskId,
            requestModel,
            effectiveMode: 'reference',
            duration,
            aspectRatio,
            generateAudio,
            payload: {
                prompt: trimmedPrompt || '生成视频',
                ...(images.length ? { images } : {}),
                ...(videos.length ? { videos } : {}),
                ...(audios.length ? { audios } : {}),
                ...(aspectRatio ? { aspect_ratio: aspectRatio } : {}),
                duration,
                generate_audio: generateAudio,
                ...(seed != null ? { seed } : {}),
            },
        };
    }

    const requestModel = 'sand-ai/magi-2/text-to-video';
    return {
        endpoint: `${origin}/sand-ai/v1/magi-2/text-to-video`,
        apiKey,
        headers: {
            Authorization: `Bearer ${apiKey}`,
            ...sandAiMagi2RequestHeaders(requestModel, apiKey, clientTaskId),
        },
        clientTaskId,
        requestModel,
        effectiveMode: 'text',
        duration,
        aspectRatio,
        generateAudio,
        payload: {
            prompt: trimmedPrompt || '生成视频',
            ...(aspectRatio ? { aspect_ratio: aspectRatio } : {}),
            duration,
            generate_audio: generateAudio,
            ...(seed != null ? { seed } : {}),
        },
    };
}
