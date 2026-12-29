/**
 * SoonStudio Seedance 2.6 / 2.6 Flash 请求适配器：
 * - 提交：POST {origin}/seedance/v3/contents/generations/tasks
 * - 轮询：GET  {origin}/seedance/v3/contents/generations/tasks/{task_id}
 * - 请求头：Authorization Bearer + x-studio-channel-group + x-studio-request-model
 * - 请求体严格对齐 SoonStudio Playground / API 文档 JSON 字段及类型。
 */

import { loadEndpointConnections, normalizeEndpointKey } from '../../config/endpointConnections';
import { loadPlatformGroupTokens } from '../../utils/platformGroupTokens';
import { resolveSoonVideoApiKey, soonVideoApiOrigin, soonVideoRequestHeaders } from '../../utils/soonVideoApi';
import { seedance25WorkflowConstraints } from '../../utils/seedance25Workflow';
import {
    SEEDANCE_26_SOON_TASKS_PATH,
    isSeedance26SoonModel,
    resolveSeedance26SoonBitrateMode,
    resolveSeedance26SoonDuration,
    resolveSeedance26SoonOmniTaskType,
    resolveSeedance26SoonOutputFormat,
    resolveSeedance26SoonRatio,
    resolveSeedance26SoonResolution,
    resolveSeedance26SoonReturnLastFrame,
    resolveSeedance26SoonSeed,
    resolveSeedance26SoonWatermark,
    resolveSeedance26SoonWebSearch,
    resolveSeedance26SoonWorkflowMode,
    seedance26SoonApiModel,
    seedance26SoonDefaultChannelGroup,
    seedance26SoonMediaLimits,
    type Seedance26SoonBitrateMode,
    type Seedance26SoonOutputFormat,
    type Seedance26SoonResolution,
    type Seedance26SoonTaskType,
    type Seedance26SoonWorkflowMode,
} from '../../utils/seedance26Soon';

export const SEEDANCE_26_SOON_NEED_KEY_ERROR = 'Seedance 2.6 走 Soon，请先在 Soon 端点配置 API Key';

export function seedance26SoonApiOrigin(submitUrl?: string): string {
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

export function seedance26SoonSubmitUrl(origin?: string): string {
    return `${origin ? origin.replace(/\/+$/, '') : soonVideoApiOrigin()}${SEEDANCE_26_SOON_TASKS_PATH}`;
}

export function seedance26SoonPollUrl(taskId: string, submitUrl?: string): string {
    return `${seedance26SoonApiOrigin(submitUrl)}${SEEDANCE_26_SOON_TASKS_PATH}/${encodeURIComponent(taskId)}`;
}

export function resolveSeedance26SoonApiKey(currentKey: string | undefined | null): string {
    return resolveSoonVideoApiKey(currentKey, SEEDANCE_26_SOON_NEED_KEY_ERROR);
}

/**
 * 渠道分组优先级：
 * 1) 节点显式选择的非 auto 分组（如 default / sd-global）
 * 2) 当前 API Key 在 Soon 分组令牌列表中绑定的分组
 * 3) Soon 模型默认分组（2.6 → sd-global；2.6-flash → default）
 */
export function resolveSeedance26SoonChannelGroup(
    modelId: string,
    platformGroup?: unknown,
    apiKey?: string,
): string {
    const explicit = String(platformGroup || '').trim();
    if (explicit && explicit !== '__auto__' && !explicit.startsWith('__')) {
        return explicit;
    }
    const key = normalizeEndpointKey(apiKey);
    const keyGroup = key
        ? loadPlatformGroupTokens().find((item) => normalizeEndpointKey(item.key) === key)?.group
            || loadEndpointConnections().soonstudio?.platform?.groupTokens.find(
                (item) => normalizeEndpointKey(item.key) === key,
            )?.group
        : undefined;
    const trimmedKeyGroup = String(keyGroup || '').trim();
    if (trimmedKeyGroup) return trimmedKeyGroup;
    return seedance26SoonDefaultChannelGroup(modelId);
}

export function seedance26SoonRequestHeaders(
    modelId: string,
    apiKey?: string,
    platformGroup?: unknown,
): Record<string, string> {
    const apiModel = seedance26SoonApiModel(modelId);
    const channelGroup = resolveSeedance26SoonChannelGroup(modelId, platformGroup, apiKey);
    return soonVideoRequestHeaders(apiModel, apiKey, channelGroup);
}

export function assertSeedance26SoonPublicHttps(url: string, label: string): string {
    const value = String(url || '').trim();
    if (!/^https:\/\//i.test(value)) {
        throw new Error(`${label}需要公网 HTTPS 地址`);
    }
    return value;
}

export function assertSeedance26SoonMediaLimits(
    modelId: string,
    counts: { images: number; videos: number; audios: number },
): void {
    const limits = seedance26SoonMediaLimits(modelId);
    const label = seedance26SoonApiModel(modelId);
    if (
        counts.images > limits.images ||
        counts.videos > limits.videos ||
        counts.audios > limits.audios ||
        counts.images + counts.videos + counts.audios > limits.total
    ) {
        throw new Error(
            `${label} 最多支持 ${limits.images} 张图片、${limits.videos} 个视频、${limits.audios} 段音频，合计 ${limits.total} 个素材；请减少素材后重试`,
        );
    }
}

export type Seedance26SoonRequestPlan = {
    endpoint: string;
    apiKey: string;
    headers: Record<string, string>;
    channelGroup: string;
    apiModel: string;
    workflowMode: Seedance26SoonWorkflowMode;
    omniReferenceTaskType: Seedance26SoonTaskType;
    duration: number;
    ratio: string;
    resolution: Seedance26SoonResolution;
    generateAudio: boolean;
    returnLastFrame: boolean;
    bitrateMode: Seedance26SoonBitrateMode;
    outputFormat: Seedance26SoonOutputFormat;
    webSearch: 'true' | 'false';
    watermark: 'true' | 'false';
    seed: string;
    payload: Record<string, unknown>;
};

export function planSeedance26SoonRequest(params: {
    currentModel: string;
    apiKey?: string | null;
    prompt: string;
    duration?: string | number;
    ratio?: string;
    resolution?: string;
    settings?: Record<string, unknown> | null;
    firstFrameUrl?: string;
    lastFrameUrl?: string;
    imageUrls?: string[];
    videoUrls?: string[];
    audioUrls?: string[];
}): Seedance26SoonRequestPlan | null {
    if (!isSeedance26SoonModel(params.currentModel)) return null;
    const settings = params.settings || {};
    const apiKey = resolveSeedance26SoonApiKey(params.apiKey);
    const apiModel = seedance26SoonApiModel(params.currentModel);
    const channelGroup = resolveSeedance26SoonChannelGroup(
        params.currentModel,
        settings.platformGroup,
        apiKey,
    );
    const workflowMode = resolveSeedance26SoonWorkflowMode(settings);
    const omniReferenceTaskType = resolveSeedance26SoonOmniTaskType(workflowMode);
    const trimmedPrompt = String(params.prompt || '').trim();
    const resolution = resolveSeedance26SoonResolution(
        params.resolution ?? (settings.resolution as string | undefined),
        params.currentModel,
    );
    const generateAudio = settings.seedanceGenerateAudio !== false;
    const returnLastFrame = resolveSeedance26SoonReturnLastFrame(settings);
    const bitrateMode = resolveSeedance26SoonBitrateMode(settings);
    const outputFormat = resolveSeedance26SoonOutputFormat(settings);
    const webSearch = resolveSeedance26SoonWebSearch(settings);
    const watermark = resolveSeedance26SoonWatermark(settings);
    const seed = resolveSeedance26SoonSeed(settings);

    const mediaPayload: Record<string, unknown> = {};
    let hasVideo = false;

    if (workflowMode === 'frames') {
        const firstFrame = String(params.firstFrameUrl || '').trim();
        if (!firstFrame) {
            throw new Error(`请连接 ${apiModel} 首帧图片`);
        }
        assertSeedance26SoonPublicHttps(firstFrame, '首帧图片');
        mediaPayload.firstFrameUrl = firstFrame;
        const lastFrame = String(params.lastFrameUrl || '').trim();
        if (lastFrame) {
            assertSeedance26SoonPublicHttps(lastFrame, '尾帧图片');
            mediaPayload.lastFrameUrl = lastFrame;
        }
    } else {
        const images = (params.imageUrls || []).map((u) => String(u || '').trim()).filter(Boolean);
        const videos = (params.videoUrls || []).map((u) => String(u || '').trim()).filter(Boolean);
        const audios = (params.audioUrls || []).map((u) => String(u || '').trim()).filter(Boolean);
        assertSeedance26SoonMediaLimits(params.currentModel, {
            images: images.length,
            videos: videos.length,
            audios: audios.length,
        });
        if ((workflowMode === 'edit' || workflowMode === 'extend') && videos.length === 0) {
            throw new Error(
                `${apiModel} ${workflowMode === 'edit' ? '视频编辑' : '视频延长'}需要至少一条参考视频`,
            );
        }
        if ((workflowMode === 'edit' || workflowMode === 'extend') && !trimmedPrompt) {
            throw new Error(`请输入视频${workflowMode === 'edit' ? '编辑内容' : '延长后的内容'}`);
        }
        images.forEach((url) => assertSeedance26SoonPublicHttps(url, '参考图'));
        videos.forEach((url) => assertSeedance26SoonPublicHttps(url, '参考视频'));
        audios.forEach((url) => assertSeedance26SoonPublicHttps(url, '参考音频'));
        if (images.length) mediaPayload.imageUrls = images;
        if (videos.length) mediaPayload.videoUrls = videos;
        if (audios.length) mediaPayload.audioUrls = audios;
        hasVideo = videos.length > 0;
    }

    const constraints = seedance25WorkflowConstraints(workflowMode, hasVideo);
    const ratio = constraints.inheritRatio
        ? 'adaptive'
        : resolveSeedance26SoonRatio(params.ratio ?? (settings.ratio as string | undefined));
    const duration = constraints.inheritDuration
        ? -1
        : resolveSeedance26SoonDuration(params.duration ?? (settings.duration as string | number | undefined));

    const payload: Record<string, unknown> = {
        model: apiModel,
        prompt: trimmedPrompt || '生成视频',
        duration,
        ratio,
        resolution,
        generateAudio,
        returnLastFrame,
        bitrateMode,
        outputFormat,
        webSearch,
        omniReferenceTaskType,
        seed,
        watermark,
        ...mediaPayload,
    };

    const headers: Record<string, string> = {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
        ...soonVideoRequestHeaders(apiModel, apiKey, channelGroup),
    };

    return {
        endpoint: seedance26SoonSubmitUrl(),
        apiKey,
        headers,
        channelGroup,
        apiModel,
        workflowMode,
        omniReferenceTaskType,
        duration,
        ratio,
        resolution,
        generateAudio,
        returnLastFrame,
        bitrateMode,
        outputFormat,
        webSearch,
        watermark,
        seed,
        payload,
    };
}
