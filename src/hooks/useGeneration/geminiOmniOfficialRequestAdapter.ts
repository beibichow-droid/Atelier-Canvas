import {
    getGoogleOfficialVideoConfig,
    isGoogleOmniOfficialModel,
    normalizeGoogleOfficialBaseUrl,
} from '../../config/googleOfficialModels';
import {
    clampGeminiOmniFlash12FalDuration,
    geminiOmniFlashFalWorkflowNeedsSourceVideo,
    GOOGLE_OMNI_OFFICIAL_MAX_REF_IMAGES,
    GEMINI_OMNI_FLASH_FAL_MAX_REF_VIDEOS,
    resolveGeminiOmniFlash12FalUpscaleResolution,
    resolveGeminiOmniFlashFalAspectRatio,
    resolveGeminiOmniFlashFalResolution,
    resolveGeminiOmniFlashFalSubmitMode,
    resolveGeminiOmniFlashFalWorkflowMode,
    type GeminiOmniFlashFalMode,
    type GeminiOmniFlashFalUiMode,
} from '../../utils/geminiOmniFlashFal';

export const GEMINI_OMNI_OFFICIAL_DEFAULT_MODEL = 'gemini-omni-1.2-flash';

export type GeminiOmniOfficialImageInputPart =
    | { type: 'image'; data: string; mime_type: string }
    | { type: 'image'; uri: string; mime_type?: string };

export type GeminiOmniOfficialVideoInputPart =
    | { type: 'video'; data: string; mime_type: string }
    | { type: 'video'; uri: string; mime_type?: string };

export type GeminiOmniOfficialInputPart =
    | { type: 'text'; text: string }
    | GeminiOmniOfficialImageInputPart
    | GeminiOmniOfficialVideoInputPart;

export type GeminiOmniOfficialRequestPlan = {
    endpoint: string;
    modelName: string;
    uiMode: GeminiOmniFlashFalUiMode;
    mode: GeminiOmniFlashFalMode;
    aspectRatio: '16:9' | '9:16';
    resolutionStr: '360p' | '720p' | '1080p' | '4k';
    durationSec: number;
    maxRefImages: number;
    maxRefVideos: number;
    needsSourceVideo: boolean;
    isFramesMode: boolean;
};

/**
 * 规划 Gemini Omni 1.2 Flash 官方 Interactions API 请求（POST /v1beta/interactions）。
 * 文档：https://aistudio.google.com/docs/omni
 */
export function planGeminiOmniOfficialRequest(params: {
    currentModel: string;
    baseUrl: string;
    modelName?: string;
    settings?: Record<string, unknown> | null;
    durationNum: number;
    ratio?: string;
    resolution?: string;
    imageCount: number;
    hasStart?: boolean;
    hasEnd?: boolean;
}): GeminiOmniOfficialRequestPlan | null {
    if (!isGoogleOmniOfficialModel(params.currentModel)) return null;
    const settings = params.settings || {};
    const config = getGoogleOfficialVideoConfig(params.currentModel);
    const modelName = params.modelName || config?.modelName || GEMINI_OMNI_OFFICIAL_DEFAULT_MODEL;
    const uiMode = resolveGeminiOmniFlashFalWorkflowMode(settings, params.currentModel);
    const isFramesMode = uiMode === 't2v' && Boolean(settings.veoFramesMode);
    const mode = resolveGeminiOmniFlashFalSubmitMode(uiMode, {
        imageCount: params.imageCount,
        framesMode: isFramesMode,
        hasStart: Boolean(params.hasStart),
        hasEnd: Boolean(params.hasEnd),
    });
    const durationSec = clampGeminiOmniFlash12FalDuration(params.durationNum, {
        mode,
        hasEndImage: isFramesMode && Boolean(params.hasEnd),
    });
    const rawRes = String(params.resolution ?? settings.resolution ?? '720p');
    const resolutionStr =
        mode === 'upscale'
            ? resolveGeminiOmniFlash12FalUpscaleResolution(rawRes)
            : resolveGeminiOmniFlashFalResolution(rawRes);
    const aspectRatio = resolveGeminiOmniFlashFalAspectRatio(
        String(params.ratio ?? settings.ratio ?? '16:9'),
    );
    // 官方限制：输出 <= 10s 最多支持 3 条参考视频；11–15s 最多支持 1 条参考视频
    const maxRefVideos =
        mode === 'r2v' && durationSec > 10 ? 1 : GEMINI_OMNI_FLASH_FAL_MAX_REF_VIDEOS;

    return {
        endpoint: `${normalizeGoogleOfficialBaseUrl(params.baseUrl)}/v1beta/interactions`,
        modelName,
        uiMode,
        mode,
        aspectRatio,
        resolutionStr,
        durationSec,
        maxRefImages: GOOGLE_OMNI_OFFICIAL_MAX_REF_IMAGES,
        maxRefVideos,
        needsSourceVideo: geminiOmniFlashFalWorkflowNeedsSourceVideo(mode),
        isFramesMode,
    };
}

/**
 * 将画布 `@1` / `@图片1` / `@视频2` 标签转换为自然顺序引用（如 `参考图1` / `参考视频1`），
 * 避免向 Google 原生 Interactions API 发送 Fal 专有 `<IMAGE_REF_0>` 标签。
 */
export function convertGeminiOmniOfficialPromptTags(
    prompt: string,
    strip: Array<{ type: 'image' | 'video' }>,
): string {
    const imageIndexBySlot: number[] = [];
    const videoIndexBySlot: number[] = [];
    let imgN = 0;
    let vidN = 0;
    for (let i = 0; i < strip.length; i++) {
        if (strip[i].type === 'video') {
            vidN += 1;
            videoIndexBySlot[i] = vidN;
        } else {
            imgN += 1;
            imageIndexBySlot[i] = imgN;
        }
    }

    return String(prompt || '').replace(/@(?:图片|视频|音频|img)?(\d+)/gi, (full, numStr: string) => {
        const slot = parseInt(numStr, 10);
        if (!Number.isFinite(slot) || slot < 1) return full;
        const idx = slot - 1;
        if (strip.length === 0) {
            return /视频/i.test(full) ? `参考视频${slot}` : `参考图${slot}`;
        }
        if (idx >= strip.length) return full;
        if (strip[idx].type === 'video') {
            return `参考视频${videoIndexBySlot[idx]}`;
        }
        return `参考图${imageIndexBySlot[idx]}`;
    });
}

export function buildGeminiOmniOfficialPayload(params: {
    modelName: string;
    mode: GeminiOmniFlashFalMode;
    prompt: string;
    aspectRatio: '16:9' | '9:16';
    resolution: '360p' | '720p' | '1080p' | '4k';
    durationSec: number;
    startImage?: GeminiOmniOfficialImageInputPart;
    endImage?: GeminiOmniOfficialImageInputPart;
    referenceImages?: GeminiOmniOfficialImageInputPart[];
    referenceVideos?: GeminiOmniOfficialVideoInputPart[];
    sourceVideo?: GeminiOmniOfficialVideoInputPart;
}): Record<string, unknown> {
    const trimmedPrompt = String(params.prompt || '').trim();

    if (params.mode === 't2v') {
        return {
            model: params.modelName,
            input: trimmedPrompt,
            response_format: {
                type: 'video',
                aspect_ratio: params.aspectRatio,
                resolution: params.resolution,
                duration: `${params.durationSec}s`,
            },
        };
    }

    if (params.mode === 'i2v') {
        const input: GeminiOmniOfficialInputPart[] = [];
        if (params.startImage && params.endImage) {
            input.push(params.startImage, params.endImage, {
                type: 'text',
                text: trimmedPrompt
                    ? `Starting from the first image and smoothly transitioning to the second image as the ending frame: ${trimmedPrompt}`
                    : 'Smoothly transition from the first image as the starting frame to the second image as the ending frame.',
            });
            return {
                model: params.modelName,
                input,
                response_format: {
                    type: 'video',
                    aspect_ratio: params.aspectRatio,
                    resolution: params.resolution,
                    duration: `${params.durationSec}s`,
                },
            };
        }
        const singleFrame = params.startImage || params.endImage;
        if (singleFrame) input.push(singleFrame);
        input.push({
            type: 'text',
            text:
                !params.startImage && params.endImage
                    ? trimmedPrompt
                        ? `Smoothly transition to this ending frame: ${trimmedPrompt}`
                        : 'Smoothly transition to this ending frame.'
                    : trimmedPrompt || 'Animate this image naturally.',
        });
        return {
            model: params.modelName,
            input,
            response_format: {
                type: 'video',
                aspect_ratio: params.aspectRatio,
                resolution: params.resolution,
                duration: `${params.durationSec}s`,
            },
            ...(params.startImage && !params.endImage
                ? { generation_config: { video_config: { task: 'image_to_video' } } }
                : {}),
        };
    }

    if (params.mode === 'r2v') {
        const input: GeminiOmniOfficialInputPart[] = [
            ...(params.referenceVideos || []),
            ...(params.referenceImages || []),
            {
                type: 'text',
                text: trimmedPrompt || 'Generate a coherent video incorporating the provided references.',
            },
        ];
        return {
            model: params.modelName,
            input,
            response_format: {
                type: 'video',
                aspect_ratio: params.aspectRatio,
                resolution: params.resolution,
                duration: `${params.durationSec}s`,
            },
        };
    }

    if (params.mode === 'edit') {
        const input: GeminiOmniOfficialInputPart[] = [
            ...(params.sourceVideo ? [params.sourceVideo] : []),
            ...(params.referenceImages || []),
            {
                type: 'text',
                text: trimmedPrompt || 'Edit this video while preserving the original motion and timing.',
            },
        ];
        return {
            model: params.modelName,
            input,
            response_format: {
                type: 'video',
                resolution: params.resolution,
            },
        };
    }

    if (params.mode === 'extend') {
        const input: GeminiOmniOfficialInputPart[] = [
            ...(params.sourceVideo ? [params.sourceVideo] : []),
            ...(params.referenceImages || []),
            {
                type: 'text',
                text: trimmedPrompt || 'Continue and extend this video seamlessly.',
            },
        ];
        return {
            model: params.modelName,
            input,
            response_format: {
                type: 'video',
                resolution: params.resolution,
                duration: `${params.durationSec}s`,
            },
            generation_config: {
                video_config: {
                    task: 'extend',
                },
            },
        };
    }

    // upscale
    const input: GeminiOmniOfficialInputPart[] = [
        ...(params.sourceVideo ? [params.sourceVideo] : []),
        {
            type: 'text',
            text:
                trimmedPrompt ||
                'Upscale this video to higher resolution while preserving all original motion, composition, details, and audio.',
        },
    ];
    return {
        model: params.modelName,
        input,
        response_format: {
            type: 'video',
            resolution: params.resolution,
        },
    };
}

export type ExtractedGeminiOmniOfficialVideo = {
    interactionId?: string;
    status?: string;
    isPending: boolean;
    errorMessage?: string;
    videoBase64?: string;
    mimeType?: string;
    videoUri?: string;
};

function inspectOmniVideoPart(
    part: unknown,
): { videoBase64?: string; mimeType?: string; videoUri?: string } | null {
    if (!part || typeof part !== 'object') return null;
    const rec = part as Record<string, unknown>;
    const type = String(rec.type || '').toLowerCase();
    const mime = String(rec.mime_type ?? rec.mimeType ?? '').trim();
    if (type && type !== 'video' && !mime.toLowerCase().startsWith('video/')) return null;

    const data = typeof rec.data === 'string' && rec.data.trim() ? rec.data.trim() : undefined;
    const uriRaw =
        (typeof rec.uri === 'string' && rec.uri.trim()) ||
        (typeof rec.file_uri === 'string' && rec.file_uri.trim()) ||
        (typeof rec.fileUri === 'string' && rec.fileUri.trim()) ||
        (typeof rec.url === 'string' && rec.url.trim()) ||
        undefined;
    if (!data && !uriRaw) return null;
    return {
        ...(data ? { videoBase64: data } : {}),
        mimeType: mime || 'video/mp4',
        ...(uriRaw ? { videoUri: uriRaw } : {}),
    };
}

export function extractGeminiOmniOfficialVideoResult(
    raw: unknown,
): ExtractedGeminiOmniOfficialVideo {
    if (!raw || typeof raw !== 'object') {
        return { isPending: false, errorMessage: 'Omni 官方接口返回了空响应' };
    }
    const obj = raw as Record<string, unknown>;
    const interactionId =
        typeof obj.id === 'string' && obj.id.trim() ? obj.id.trim() : undefined;
    const status =
        typeof obj.status === 'string' && obj.status.trim()
            ? obj.status.trim().toLowerCase()
            : undefined;

    if (obj.error) {
        const errObj = obj.error as Record<string, unknown> | string;
        const msg =
            typeof errObj === 'string'
                ? errObj
                : typeof errObj?.message === 'string'
                  ? errObj.message
                  : JSON.stringify(errObj);
        return { interactionId, status, isPending: false, errorMessage: msg };
    }
    if (status === 'failed' || status === 'cancelled' || status === 'canceled' || status === 'error') {
        return {
            interactionId,
            status,
            isPending: false,
            errorMessage: `Omni 视频任务失败 (${status})`,
        };
    }

    const directOutput = inspectOmniVideoPart(
        obj.output_video && typeof obj.output_video === 'object'
            ? { type: 'video', ...(obj.output_video as Record<string, unknown>) }
            : null,
    );
    if (directOutput) {
        return { interactionId, status, isPending: false, ...directOutput };
    }

    if (Array.isArray(obj.outputs)) {
        for (let i = obj.outputs.length - 1; i >= 0; i--) {
            const found = inspectOmniVideoPart(obj.outputs[i]);
            if (found) return { interactionId, status, isPending: false, ...found };
        }
    }

    if (Array.isArray(obj.steps)) {
        for (let s = obj.steps.length - 1; s >= 0; s--) {
            const step = obj.steps[s] as Record<string, unknown> | undefined;
            if (!step || typeof step !== 'object') continue;
            const content = step.content;
            if (!Array.isArray(content)) continue;
            for (let c = content.length - 1; c >= 0; c--) {
                const found = inspectOmniVideoPart(content[c]);
                if (found) return { interactionId, status, isPending: false, ...found };
            }
        }
    }

    const isPending =
        status === 'in_progress' ||
        status === 'running' ||
        status === 'pending' ||
        status === 'queued' ||
        status === 'processing';

    return {
        interactionId,
        status,
        isPending,
    };
}
