/**
 * 模型设置记忆功能
 * 保存和恢复用户对每个模型的设置（比例、时长/数量、分辨率等）
 */

import type { LocalGenerationSettings } from './localGenerationOptions';
import { flowImageThinking } from '../config/flowWebModels';
import {
    getGptImage2OfficialSizeFromParams,
    getGptImage2ParamsFromOfficialSize,
    normalizeGptImage2AspectRatio,
    normalizeGptImage2Resolution,
    normalizeGptImage2CustomSizeString,
    isGptImage2CustomWxHSize,
    isGptImage2TieredChannelModel,
    isGptImage2OfficialFormatModel,
    isGptImage2AllAspectRatioApiMode,
    resolveGptImage2Background,
    resolveGptImageFamilyApiQuality,
    isGptImage2ApiModel,
    isGptImage2OfficialSizeUiModel,
    type GptImage2AspectRatio,
    type GptImage2Resolution,
} from './gptImage2OfficialSize';
import { isAnyGptImageFalModel, normalizeAnyGptImageFalNodeSettings } from './gptImage2Fal';
import { clampGenImageToolbarRatioSettings } from './genImageRatioLabel';
import { normalizeNanoBanana2FalNodeSettings } from './nanoBanana2Fal';
import { normalizeGemini31FlashImageFalNodeSettings } from './nanoBanana2FlashFal';
import { normalizeGeminiNanoBanana21FalNodeSettings } from './nanoBanana21Fal';
import { normalizeNanoBanana3FalNodeSettings } from './nanoBanana3Fal';
import { normalizeGemini31FlashLiteImageFalNodeSettings } from './nanoBananaLiteFal';
import { normalizeNanoBananaFalNodeSettings } from './nanoBananaFal';
import { normalizeMuseImageFalNodeSettings } from './museImageFal';
import { isMaiImage25ProFalModel, normalizeMaiImage25ProFalNodeSettings } from './maiImage25ProFal';
import { isFibo2GenerateFalModel, normalizeFibo2GenerateFalNodeSettings } from './fibo2GenerateFal';
import { isQwenImage3FalModel, normalizeQwenImage3FalNodeSettings } from './qwenImage3Fal';
import { isMiniMaxH3ImageFalModel, normalizeMiniMaxH3ImageFalNodeSettings } from './minimaxH3ImageFal';
import { isKlingV4LongImageFalModel, normalizeKlingV4LongImageFalNodeSettings } from './klingV4LongImageFal';
import { isKlingV4ImageFalModel, normalizeKlingV4ImageFalNodeSettings } from './klingV4ImageFal';
import { isZImageTurboFalModel, normalizeZImageTurboFalNodeSettings } from './zImageTurboFal';
import { isMossImageFalModel, normalizeMossImageFalNodeSettings } from './mossImageFal';
import { isSeedream50LiteFalModel, normalizeSeedream50LiteFalNodeSettings } from './seedream50LiteFal';
import { isSeedream50ProFalModel, normalizeSeedream50ProFalNodeSettings } from './seedream50ProFal';
import { isSeedream55FalModel, normalizeSeedream55FalNodeSettings } from './seedream55Fal';
import { isGrokImagineImage20FalModel, normalizeGrokImagineImage20FalNodeSettings } from './grokImagineImage20Fal';
import { isGrokImagineImageFalModel, normalizeGrokImagineImageFalNodeSettings } from './grokImagineImageFal';
import { PLATFORM_GROUP_AUTO } from './platformGroupTokens';
import {
    MJ_VERSIONS,
    isBasicNanoBananaComflyModel,
    isMidjourneyImageModel,
    supportsSeedream55Background,
    mapSeedream55Background,
    normalizeNanoBananaComflyNodeSettings,
} from '../config/api.constants';

const STORAGE_KEY = 'qiaodoumayi_model_settings_memory';

export interface ModelSettings extends LocalGenerationSettings {
    customVideoMode?: 'first' | 'frames' | 'reference';
    customVideoAudio?: boolean;
    // 图片生成设置
    aspectRatio?: string;      // 比例 (如 "1:1", "16:9")；gpt-image-2 存为官方 size 值 (如 2160x3840|auto)
    imageCount?: number;        // 生成数量（与节点 batchSize / batchCount 一致）
    resolution?: string;        // 分辨率 (如 "1k", "2k")
    reasoningEffort?: string;
    imageAsyncMode?: boolean;
    gptImageQuality?: string;
    /** Grok Imagine 2.0：官方 quality low|medium */
    grokImageQuality?: string;
    gptImageBackground?: string;
    gptImageOutputFormat?: string;
    /** GPT Image 2.6：png / svg / gif（SVG、GIF 仅文生图） */
    gptImage26OutputFormat?: string;
    gptImageFrameCount?: number;
    gptImageFrameDurationMs?: number;
    /** GPT Image 2.6：low | medium | high，空则不传 */
    gptImage26Complexity?: string;
    /** Fibo 2.0 Generate：Kodak Film | Hard Flash | Hazy Dreamy | Rough Realism，空为默认 */
    fiboStyle?: string;
    gptImageModeration?: string;
    /** Seedream 5.5 背景。 */
    seedreamBackground?: string;
    /** 万相 2.7：思考模式 */
    wan27ThinkingMode?: boolean;
    /** 万相 3.0：有声开关 parameters.audio */
    wanAudio?: boolean;
    /** 万相 3.0：智能扩写 parameters.promptExtend */
    promptExtend?: boolean;
    /** MiniMax H3 Max - Fal：prompt_expansion_mode balanced | quality */
    promptExpansionMode?: string;
    /** MiniMax H3 Max - Fal：生成方式 Turbo（无图文生，有参考图则图生） */
    h3MaxFalTurbo?: boolean;
    /** MiniMax H3 Image - Fal：Highspeed 端点 */
    h3ImageFalHighspeed?: boolean;
    /** Kling V4 Long Image - Fal：场景 webpage | ecommerce */
    klingLongImageSkill?: string;
    /** Kling V4 Long Image - Fal：电商长度 short | medium | long */
    klingLongImageLength?: string;
    /** Kling V4 Long Image - Fal：网页参考图映射 style-subject | subject-style */
    klingLongImageRefOrder?: string;
    /** Kling Image V4 - Fal：result_type single | series */
    klingV4ImageResultType?: string;
    /** Kling Image V4 - Fal：series_amount auto | 2-10 */
    klingV4ImageSeriesAmount?: string;
    metasoGenerateTailFrame?: boolean;
    metasoFastMode?: boolean;
    metasoContextIr?: 'default' | 'on' | 'off';
    /** MiniMax H3 Max - Fal：生成方式 导演模式（WMA WebRTC） */
    h3MaxFalDirector?: boolean;
    /** MiniMax H3 Max - Fal：生成方式 相机控制 */
    h3MaxFalCameraControls?: boolean;
    /** MiniMax H3 Max - Fal：相机控制关键帧 */
    h3MaxFalCameraTrajectory?: Array<{
        time: number;
        azimuth: number;
        elevation: number;
        distance: number;
    }>;
    /** MiniMax H3 Max - Fal：生成方式 口型同步 */
    h3MaxFalLipSync?: boolean;
    /** MiniMax H3 Max - Fal：口型同步转写引导 */
    h3MaxFalLipSyncTranscription?: boolean;
    /** MiniMax H3 Max - Fal：生成方式 画幅扩展 */
    h3MaxFalReframe?: boolean;
    /** MiniMax H3 Max - Fal：生成方式 参考导演（WMA WebRTC） */
    h3MaxFalReferenceDirector?: boolean;
    /** 万相 3.0：水印 parameters.watermark */
    wanWatermark?: boolean;
    /** 第三方 Wan 3.0：快速版 wan3.0-video-prime */
    wan30Prime?: boolean;
    /** Fal Wan 3.0 Prime：enable_thinking */
    enableThinking?: boolean;
    gptImage2AspectRatio?: string;
    gptImage2Resolution?: string;
    /** GPT Image 2 自定义 WxH（resolution=custom 时生效） */
    gptImage2CustomSize?: string;

    // 视频生成设置
    videoDuration?: number;     // 视频时长（秒）
    videoResolution?: string;   // 视频分辨率
    seedanceGenerateAudio?: boolean;  // Seedance 是否生成音频
    /** Flux 3 Fal：generate_audio（默认 true） */
    flux3GenerateAudio?: boolean;
    /** 火山 Seedance 2.0 文生视频：generateAudio（默认 false） */
    seedanceVolcGenerateAudio?: boolean;
    /** Pro 版可选：mcpList web_search */
    seedanceVolcMcpWebSearch?: boolean;
    /** 火山 Seedance 2.0：真人素材 isUploadAsset（开启后需审核） */
    seedanceVolcIsUploadAsset?: boolean;
    /** 火山 Seedance 2.0 cn：NSFW 模式（默认 false 安全模式） */
    seedanceVolcNsfw?: boolean;
    /** 火山 Seedance 1.5/1.0 Pro：camera_fixed（默认 false） */
    seedanceVolcCameraFixed?: boolean;
    /** Seedance 2.5：output_format（mp4 / mov） */
    seedanceOutputFormat?: string;
    /** Fal Seedance 2.5：bitrate_mode（standard / high） */
    seedanceBitrateMode?: string;
    /** Seedance 2.6 Soon：returnLastFrame / watermark */
    seedanceReturnLastFrame?: boolean;
    seedanceWatermark?: boolean;
    /** 平台令牌分组（__auto__ 表示自动） */
    platformGroup?: string;
    /** Fal Nano Banana：审核松紧 1（最严）～ 6（最松） */
    falSafetyTolerance?: string;
    /** Fal Nano Banana：联网生图 enable_web_search */
    falEnableWebSearch?: boolean;
    /** 第三方 Midjourney：上次选择的版本（如 --v 8.2 / --niji 7） */
    mjVersion?: string;
    /** Soon Midjourney-v9 画质档位：1K / 2K / 4K */
    mjV9Quality?: '1K' | '2K' | '4K';
}

export interface ModelSettingsMemory {
    [modelId: string]: ModelSettings;
}

/**
 * 尝试修复「尾部有多余字符」的损坏 JSON（常见于两次写入/拼接导致的
 * `…}{…}` 或末尾垃圾文本）。从最后一个 `}` 截断重新解析，成功且为对象则返回修复文本。
 */
function repairTrailingJson(raw: string): string | null {
    if (typeof raw !== 'string' || raw.length < 2) return null;
    for (let i = raw.length - 1; i >= 0; i -= 1) {
        if (raw[i] !== '}') continue;
        // 跳过引号字符串内部的 }（极低概率，但避免误截）
        const candidate = raw.slice(0, i + 1);
        try {
            const parsed = JSON.parse(candidate);
            if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
                return candidate;
            }
        } catch {
            // 继续尝试更早的 }
        }
    }
    return null;
}

/**
 * 获取所有模型设置记忆
 * 读取失败时自愈：尾部垃圾文本先尝试截断修复并回写；彻底损坏则清除坏值，
 * 避免每次启动都弹出解析错误提示。不向 console 抛 error（会被全局提示拦截渲染成 UI）。
 */
export function getModelSettingsMemory(): ModelSettingsMemory {
    if (typeof localStorage === 'undefined') return {};
    let stored: string | null = null;
    try {
        stored = localStorage.getItem(STORAGE_KEY);
    } catch {
        return {};
    }
    if (!stored) return {};
    try {
        const parsed = JSON.parse(stored);
        return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
            ? (parsed as ModelSettingsMemory)
            : {};
    } catch {
        const repaired = repairTrailingJson(stored);
        if (repaired !== null) {
            try {
                localStorage.setItem(STORAGE_KEY, repaired);
                return JSON.parse(repaired) as ModelSettingsMemory;
            } catch {
                // 回写失败按彻底损坏处理
            }
        }
        try {
            localStorage.removeItem(STORAGE_KEY);
        } catch {
            // ignore
        }
        console.warn('[modelSettingsMemory] 模型设置记忆损坏且无法自愈，已重置为空。');
        return {};
    }
}

/**
 * 获取指定模型的设置
 */
export function getModelSettings(modelId: string): ModelSettings | null {
    const memory = getModelSettingsMemory();
    return memory[modelId] || null;
}

/** 切换模型时恢复该模型上次用户选择的分组；未设置过则用自动分组 */
export function applyPlatformGroupMemoryToSettings(
    modelId: string,
    settings: Record<string, unknown>,
): void {
    const mem = getModelSettings(modelId);
    settings.platformGroup = mem?.platformGroup || PLATFORM_GROUP_AUTO;
    // Restore per-model local options and discard values carried from another model.
    for (const key of ['localImageGenerationMode', 'localVideoGenerationMode', 'localFaceOptimization', 'localGenerateAudio'] as const) {
        if (mem?.[key] != null) settings[key] = mem[key];
        else delete settings[key];
    }
}

export type ApplyImageModelMemoryOptions = {
    /**
     * 切换模型时保留 newSettings 里已有的比例（用户当前底栏选择），
     * 不从目标模型记忆覆盖 aspectRatio / gptImage2AspectRatio。
     * 新建节点等场景勿开，仍按模型记忆恢复。
     */
    preserveRatio?: boolean;
};

export function applyImageModelMemoryToNodeSettings(
    modelId: string,
    modelMemory: ModelSettings | null,
    newSettings: Record<string, unknown>,
    options?: ApplyImageModelMemoryOptions,
): void {
    const preserveRatio = Boolean(options?.preserveRatio);
    applyPlatformGroupMemoryToSettings(modelId, newSettings);
    if (preserveRatio) {
        // 以当前 ratio 为准，清掉可能残留的上一模型 gptImage2AspectRatio，避免 normalize 优先读旧比例
        delete newSettings.gptImage2AspectRatio;
    }
    if (!modelMemory) {
        if (isGptImage2OfficialFormatModel(modelId) || modelId === 'gpt-image-2-all') {
            newSettings.gptImageBackground = 'auto';
            newSettings.gptImageOutputFormat = 'png';
            newSettings.gptImageModeration = 'auto';
        }
        if (preserveRatio && !isGptImage2OfficialSizeUiModel(modelId)) {
            Object.assign(newSettings, clampGenImageToolbarRatioSettings(modelId, newSettings));
        }
        return;
    }
    if (!preserveRatio && modelMemory.aspectRatio) newSettings.ratio = modelMemory.aspectRatio;
    if (modelMemory.resolution) newSettings.resolution = modelMemory.resolution;
    if (modelMemory.reasoningEffort && flowImageThinking(modelId)) newSettings.reasoningEffort = modelMemory.reasoningEffort;
    if (modelMemory.imageCount) {
        newSettings.batchCount = modelMemory.imageCount;
        newSettings.batchSize = modelMemory.imageCount;
    }
    if (modelMemory.gptImageQuality) {
        newSettings.gptImageQuality = isGptImage2ApiModel(modelId)
            ? resolveGptImageFamilyApiQuality(modelId, modelMemory.gptImageQuality)
            : modelMemory.gptImageQuality;
    }
    if (modelMemory.grokImageQuality) {
        newSettings.grokImageQuality = modelMemory.grokImageQuality;
    }
    if (modelId === 'gpt-image-2' || modelId === 'gpt-image-2-all' || isGptImage2OfficialFormatModel(modelId)) {
        const aspect = String(modelMemory.gptImage2AspectRatio || '').trim();
        const res = String(modelMemory.gptImage2Resolution || '').trim().toLowerCase();
        if (preserveRatio) {
            // 只恢复分辨率档；比例沿用 newSettings 已有值，交给后续 normalize 重算 WxH
            if (res) {
                let resNorm = normalizeGptImage2Resolution(res) as GptImage2Resolution;
                if (modelId === 'gpt-image-2-all') {
                    if (resNorm === 'auto' || resNorm === 'custom') resNorm = '1k';
                    if (resNorm !== '1k' && resNorm !== '2k' && resNorm !== '4k') resNorm = '1k';
                }
                newSettings.gptImage2Resolution = resNorm;
                if (resNorm === 'custom' && modelMemory.gptImage2CustomSize && !newSettings.gptImage2CustomSize) {
                    newSettings.gptImage2CustomSize = modelMemory.gptImage2CustomSize;
                }
            }
        } else if (aspect && res) {
            const ar = normalizeGptImage2AspectRatio(aspect);
            let resNorm = normalizeGptImage2Resolution(res) as GptImage2Resolution;
            if (modelId === 'gpt-image-2-all') {
                if (resNorm === 'auto' || resNorm === 'custom') resNorm = '1k';
                if (resNorm !== '1k' && resNorm !== '2k' && resNorm !== '4k') resNorm = '1k';
            }
            newSettings.gptImage2AspectRatio = ar;
            newSettings.gptImage2Resolution = resNorm;
            if (resNorm === 'custom' && modelMemory.gptImage2CustomSize) {
                newSettings.gptImage2CustomSize = modelMemory.gptImage2CustomSize;
                newSettings.ratio = modelMemory.gptImage2CustomSize;
            } else if (modelId === 'gpt-image-2-all' && isGptImage2AllAspectRatioApiMode(resNorm)) {
                newSettings.ratio = ar;
            } else {
                const size =
                    resNorm !== 'custom'
                        ? getGptImage2OfficialSizeFromParams(ar, resNorm)
                        : null;
                if (size) newSettings.ratio = size;
            }
        } else if (modelMemory.aspectRatio) {
            const parsed = getGptImage2ParamsFromOfficialSize(String(modelMemory.aspectRatio));
            if (parsed) {
                newSettings.gptImage2AspectRatio = parsed.aspectRatio;
                let resNorm = parsed.resolution;
                if (modelId === 'gpt-image-2-all') {
                    if (resNorm === 'custom') resNorm = '1k';
                    if (resNorm !== '1k' && resNorm !== '2k' && resNorm !== '4k') resNorm = '1k';
                }
                newSettings.gptImage2Resolution = resNorm;
                if (modelId === 'gpt-image-2-all' && isGptImage2AllAspectRatioApiMode(resNorm)) {
                    newSettings.ratio = parsed.aspectRatio;
                } else {
                    const sz = getGptImage2OfficialSizeFromParams(parsed.aspectRatio, resNorm);
                    if (sz) newSettings.ratio = sz;
                }
            }
        }
        if (isGptImage2OfficialFormatModel(modelId) || modelId === 'gpt-image-2-all') {
            // 透明底按模型记忆恢复；输出格式固定 PNG，避免透明模式误用 JPEG。
            newSettings.gptImageBackground = resolveGptImage2Background(
                modelMemory.gptImageBackground,
            );
            newSettings.gptImageOutputFormat = 'png';
            newSettings.gptImageModeration = 'auto';
            if (modelMemory.gptImage26OutputFormat) newSettings.gptImage26OutputFormat = modelMemory.gptImage26OutputFormat;
            if (modelMemory.gptImageFrameCount) newSettings.gptImageFrameCount = modelMemory.gptImageFrameCount;
            if (modelMemory.gptImageFrameDurationMs) newSettings.gptImageFrameDurationMs = modelMemory.gptImageFrameDurationMs;
        }
    }
    if (modelMemory.imageAsyncMode !== undefined) {
        newSettings.useAsyncMode = modelMemory.imageAsyncMode;
    }
    if (supportsSeedream55Background(modelId)) {
        newSettings.seedreamBackground = mapSeedream55Background(modelMemory.seedreamBackground ?? newSettings.seedreamBackground);
    }
    if (isGptImage2OfficialFormatModel(modelId)) {
        normalizeGptImage2NodeSettings(newSettings);
    }
    if (modelId === 'gpt-image-2-all') {
        normalizeGptImage2AllNodeSettings(newSettings);
    }
    if (isBasicNanoBananaComflyModel(modelId)) {
        normalizeNanoBananaComflyNodeSettings(newSettings);
    }
    if (modelId === 'nano-banana-fal') {
        if (!preserveRatio && modelMemory.aspectRatio) newSettings.ratio = modelMemory.aspectRatio;
        if (modelMemory.imageCount) {
            newSettings.batchCount = modelMemory.imageCount;
            newSettings.batchSize = modelMemory.imageCount;
        }
        if (modelMemory.gptImageOutputFormat) newSettings.gptImageOutputFormat = modelMemory.gptImageOutputFormat;
        if (modelMemory.falSafetyTolerance) newSettings.falSafetyTolerance = modelMemory.falSafetyTolerance;
        if (modelMemory.falEnableWebSearch != null) newSettings.falEnableWebSearch = modelMemory.falEnableWebSearch;
        normalizeNanoBananaFalNodeSettings(newSettings);
    }
    if (modelId === 'muse-image-fal') {
        if (!preserveRatio && modelMemory.aspectRatio) newSettings.ratio = modelMemory.aspectRatio;
        if (modelMemory.imageCount) {
            newSettings.batchCount = modelMemory.imageCount;
            newSettings.batchSize = modelMemory.imageCount;
        }
        if (modelMemory.gptImageOutputFormat) newSettings.gptImageOutputFormat = modelMemory.gptImageOutputFormat;
        normalizeMuseImageFalNodeSettings(newSettings);
    }
    if (isMaiImage25ProFalModel(modelId)) {
        if (!preserveRatio && modelMemory.aspectRatio) newSettings.ratio = modelMemory.aspectRatio;
        if (modelMemory.imageCount) {
            newSettings.batchCount = modelMemory.imageCount;
            newSettings.batchSize = modelMemory.imageCount;
        }
        if (modelMemory.gptImageOutputFormat) newSettings.gptImageOutputFormat = modelMemory.gptImageOutputFormat;
        normalizeMaiImage25ProFalNodeSettings(newSettings);
    }
    if (isFibo2GenerateFalModel(modelId)) {
        if (!preserveRatio && modelMemory.aspectRatio) newSettings.ratio = modelMemory.aspectRatio;
        if (modelMemory.imageCount) {
            newSettings.batchCount = modelMemory.imageCount;
            newSettings.batchSize = modelMemory.imageCount;
        }
        if (modelMemory.fiboStyle != null) newSettings.fiboStyle = modelMemory.fiboStyle;
        normalizeFibo2GenerateFalNodeSettings(newSettings);
    }
    if (isQwenImage3FalModel(modelId)) {
        if (!preserveRatio && modelMemory.aspectRatio) newSettings.ratio = modelMemory.aspectRatio;
        if (modelMemory.resolution) newSettings.resolution = modelMemory.resolution;
        if (modelMemory.imageCount) {
            newSettings.batchCount = modelMemory.imageCount;
            newSettings.batchSize = modelMemory.imageCount;
        }
        if (modelMemory.gptImageOutputFormat) newSettings.gptImageOutputFormat = modelMemory.gptImageOutputFormat;
        if (modelMemory.promptExtend != null) newSettings.promptExtend = modelMemory.promptExtend;
        normalizeQwenImage3FalNodeSettings(newSettings);
    }
    if (isMiniMaxH3ImageFalModel(modelId)) {
        if (!preserveRatio && modelMemory.aspectRatio) newSettings.ratio = modelMemory.aspectRatio;
        if (modelMemory.resolution) newSettings.resolution = modelMemory.resolution;
        if (modelMemory.imageCount) {
            newSettings.batchCount = modelMemory.imageCount;
            newSettings.batchSize = modelMemory.imageCount;
        }
        if (modelMemory.gptImageOutputFormat) newSettings.gptImageOutputFormat = modelMemory.gptImageOutputFormat;
        if (modelMemory.promptExtend != null) newSettings.promptExtend = modelMemory.promptExtend;
        if (modelMemory.h3ImageFalHighspeed != null) newSettings.h3ImageFalHighspeed = modelMemory.h3ImageFalHighspeed;
        normalizeMiniMaxH3ImageFalNodeSettings(newSettings);
    }
    if (isKlingV4LongImageFalModel(modelId)) {
        if (modelMemory.resolution) newSettings.resolution = modelMemory.resolution;
        if (modelMemory.imageCount) {
            newSettings.batchCount = modelMemory.imageCount;
            newSettings.batchSize = modelMemory.imageCount;
        }
        if (modelMemory.klingLongImageSkill != null) newSettings.klingLongImageSkill = modelMemory.klingLongImageSkill;
        if (modelMemory.klingLongImageLength != null) newSettings.klingLongImageLength = modelMemory.klingLongImageLength;
        if (modelMemory.klingLongImageRefOrder != null) newSettings.klingLongImageRefOrder = modelMemory.klingLongImageRefOrder;
        normalizeKlingV4LongImageFalNodeSettings(newSettings);
    }
    if (isKlingV4ImageFalModel(modelId)) {
        if (!preserveRatio && modelMemory.aspectRatio) newSettings.ratio = modelMemory.aspectRatio;
        if (modelMemory.resolution) newSettings.resolution = modelMemory.resolution;
        if (modelMemory.imageCount) {
            newSettings.batchCount = modelMemory.imageCount;
            newSettings.batchSize = modelMemory.imageCount;
        }
        if (modelMemory.klingV4ImageResultType != null) newSettings.klingV4ImageResultType = modelMemory.klingV4ImageResultType;
        if (modelMemory.klingV4ImageSeriesAmount != null) newSettings.klingV4ImageSeriesAmount = modelMemory.klingV4ImageSeriesAmount;
        normalizeKlingV4ImageFalNodeSettings(newSettings);
    }
    if (isZImageTurboFalModel(modelId)) {
        if (!preserveRatio && modelMemory.aspectRatio) newSettings.ratio = modelMemory.aspectRatio;
        if (modelMemory.imageCount) {
            newSettings.batchCount = modelMemory.imageCount;
            newSettings.batchSize = modelMemory.imageCount;
        }
        normalizeZImageTurboFalNodeSettings(newSettings);
    }
    if (isMossImageFalModel(modelId)) {
        if (!preserveRatio && modelMemory.aspectRatio) newSettings.ratio = modelMemory.aspectRatio;
        if (modelMemory.imageCount) {
            newSettings.batchCount = modelMemory.imageCount;
            newSettings.batchSize = modelMemory.imageCount;
        }
        normalizeMossImageFalNodeSettings(newSettings);
    }
    if (isSeedream50LiteFalModel(modelId)) {
        if (!preserveRatio && modelMemory.aspectRatio) newSettings.ratio = modelMemory.aspectRatio;
        if (modelMemory.resolution) newSettings.resolution = modelMemory.resolution;
        if (modelMemory.imageCount) {
            newSettings.batchCount = modelMemory.imageCount;
            newSettings.batchSize = modelMemory.imageCount;
        }
        normalizeSeedream50LiteFalNodeSettings(newSettings);
    }
    if (isSeedream50ProFalModel(modelId)) {
        if (!preserveRatio && modelMemory.aspectRatio) newSettings.ratio = modelMemory.aspectRatio;
        if (modelMemory.resolution) newSettings.resolution = modelMemory.resolution;
        if (modelMemory.imageCount) {
            newSettings.batchCount = modelMemory.imageCount;
            newSettings.batchSize = modelMemory.imageCount;
        }
        normalizeSeedream50ProFalNodeSettings(newSettings);
    }
    if (isSeedream55FalModel(modelId)) {
        if (!preserveRatio && modelMemory.aspectRatio) newSettings.ratio = modelMemory.aspectRatio;
        if (modelMemory.resolution) newSettings.resolution = modelMemory.resolution;
        if (modelMemory.imageCount) {
            newSettings.batchCount = modelMemory.imageCount;
            newSettings.batchSize = modelMemory.imageCount;
        }
        normalizeSeedream55FalNodeSettings(newSettings);
    }
    if (isGrokImagineImage20FalModel(modelId)) {
        if (!preserveRatio && modelMemory.aspectRatio) newSettings.ratio = modelMemory.aspectRatio;
        if (modelMemory.resolution) newSettings.resolution = modelMemory.resolution;
        if (modelMemory.imageCount) {
            newSettings.batchCount = modelMemory.imageCount;
            newSettings.batchSize = modelMemory.imageCount;
        }
        if (modelMemory.grokImageQuality) newSettings.grokImageQuality = modelMemory.grokImageQuality;
        normalizeGrokImagineImage20FalNodeSettings(newSettings);
    }
    if (isGrokImagineImageFalModel(modelId)) {
        if (!preserveRatio && modelMemory.aspectRatio) newSettings.ratio = modelMemory.aspectRatio;
        if (modelMemory.resolution) newSettings.resolution = modelMemory.resolution;
        if (modelMemory.imageCount) {
            newSettings.batchCount = modelMemory.imageCount;
            newSettings.batchSize = modelMemory.imageCount;
        }
        normalizeGrokImagineImageFalNodeSettings(newSettings);
    }
    if (modelId === 'gemini-3.1-flash-image-preview-fal') {
        if (!preserveRatio && modelMemory.aspectRatio) newSettings.ratio = modelMemory.aspectRatio;
        if (modelMemory.resolution) newSettings.resolution = modelMemory.resolution;
        if (modelMemory.imageCount) {
            newSettings.batchCount = modelMemory.imageCount;
            newSettings.batchSize = modelMemory.imageCount;
        }
        if (modelMemory.gptImageOutputFormat) newSettings.gptImageOutputFormat = modelMemory.gptImageOutputFormat;
        if (modelMemory.falSafetyTolerance) newSettings.falSafetyTolerance = modelMemory.falSafetyTolerance;
        if (modelMemory.falEnableWebSearch != null) newSettings.falEnableWebSearch = modelMemory.falEnableWebSearch;
        normalizeGemini31FlashImageFalNodeSettings(newSettings);
    }
    if (modelId === 'gemini-nano-banana-2.1-fal') {
        if (!preserveRatio && modelMemory.aspectRatio) newSettings.ratio = modelMemory.aspectRatio;
        if (modelMemory.resolution) newSettings.resolution = modelMemory.resolution;
        if (modelMemory.imageCount) {
            newSettings.batchCount = modelMemory.imageCount;
            newSettings.batchSize = modelMemory.imageCount;
        }
        if (modelMemory.gptImageOutputFormat) newSettings.gptImageOutputFormat = modelMemory.gptImageOutputFormat;
        if (modelMemory.falSafetyTolerance) newSettings.falSafetyTolerance = modelMemory.falSafetyTolerance;
        if (modelMemory.falEnableWebSearch != null) newSettings.falEnableWebSearch = modelMemory.falEnableWebSearch;
        normalizeGeminiNanoBanana21FalNodeSettings(newSettings);
    }
    if (modelId === 'nano-banana-3-fal') {
        if (!preserveRatio && modelMemory.aspectRatio) newSettings.ratio = modelMemory.aspectRatio;
        if (modelMemory.resolution) newSettings.resolution = modelMemory.resolution;
        if (modelMemory.imageCount) {
            newSettings.batchCount = modelMemory.imageCount;
            newSettings.batchSize = modelMemory.imageCount;
        }
        if (modelMemory.gptImageOutputFormat) newSettings.gptImageOutputFormat = modelMemory.gptImageOutputFormat;
        if (modelMemory.falSafetyTolerance) newSettings.falSafetyTolerance = modelMemory.falSafetyTolerance;
        if (modelMemory.falEnableWebSearch != null) newSettings.falEnableWebSearch = modelMemory.falEnableWebSearch;
        normalizeNanoBanana3FalNodeSettings(newSettings);
    }
    if (modelId === 'gemini-3.1-flash-lite-image-fal') {
        if (!preserveRatio && modelMemory.aspectRatio) newSettings.ratio = modelMemory.aspectRatio;
        if (modelMemory.imageCount) {
            newSettings.batchCount = modelMemory.imageCount;
            newSettings.batchSize = modelMemory.imageCount;
        }
        if (modelMemory.gptImageOutputFormat) newSettings.gptImageOutputFormat = modelMemory.gptImageOutputFormat;
        if (modelMemory.falSafetyTolerance) newSettings.falSafetyTolerance = modelMemory.falSafetyTolerance;
        normalizeGemini31FlashLiteImageFalNodeSettings(newSettings);
    }
    if (modelId === 'nano-banana-2-fal') {
        if (!preserveRatio && modelMemory.aspectRatio) newSettings.ratio = modelMemory.aspectRatio;
        if (modelMemory.resolution) newSettings.resolution = modelMemory.resolution;
        if (modelMemory.imageCount) {
            newSettings.batchCount = modelMemory.imageCount;
            newSettings.batchSize = modelMemory.imageCount;
        }
        if (modelMemory.gptImageOutputFormat) newSettings.gptImageOutputFormat = modelMemory.gptImageOutputFormat;
        if (modelMemory.falSafetyTolerance) newSettings.falSafetyTolerance = modelMemory.falSafetyTolerance;
        if (modelMemory.falEnableWebSearch != null) newSettings.falEnableWebSearch = modelMemory.falEnableWebSearch;
        normalizeNanoBanana2FalNodeSettings(newSettings);
    }
    if (isAnyGptImageFalModel(modelId)) {
        const aspect = String(modelMemory.gptImage2AspectRatio || '').trim();
        const res = String(modelMemory.gptImage2Resolution || '').trim().toLowerCase();
        if (preserveRatio) {
            if (res) {
                newSettings.gptImage2Resolution = res as GptImage2Resolution;
                if (res === 'custom' && modelMemory.gptImage2CustomSize && !newSettings.gptImage2CustomSize) {
                    newSettings.gptImage2CustomSize = modelMemory.gptImage2CustomSize;
                }
            }
        } else if (aspect && res) {
            const ar = normalizeGptImage2AspectRatio(aspect);
            const resNorm = res as GptImage2Resolution;
            newSettings.gptImage2AspectRatio = ar;
            newSettings.gptImage2Resolution = resNorm;
            if (resNorm === 'custom' && modelMemory.gptImage2CustomSize) {
                newSettings.gptImage2CustomSize = modelMemory.gptImage2CustomSize;
                newSettings.ratio = modelMemory.gptImage2CustomSize;
            } else if (resNorm !== 'custom') {
                const size = getGptImage2OfficialSizeFromParams(ar, resNorm);
                if (size) newSettings.ratio = size;
            }
        } else if (modelMemory.aspectRatio) {
            const parsed = getGptImage2ParamsFromOfficialSize(String(modelMemory.aspectRatio));
            if (parsed) {
                newSettings.gptImage2AspectRatio = parsed.aspectRatio;
                newSettings.gptImage2Resolution = parsed.resolution;
                const sz = getGptImage2OfficialSizeFromParams(parsed.aspectRatio, parsed.resolution);
                if (sz) newSettings.ratio = sz;
            }
        }
        if (modelMemory.gptImageQuality) newSettings.gptImageQuality = modelMemory.gptImageQuality;
        normalizeAnyGptImageFalNodeSettings(modelId, newSettings);
    }
    if (!isGptImage2OfficialSizeUiModel(modelId)) {
        Object.assign(newSettings, clampGenImageToolbarRatioSettings(modelId, newSettings));
    }
    if (isMidjourneyImageModel(modelId) && modelMemory.mjVersion) {
        const v = String(modelMemory.mjVersion).trim();
        if (v && MJ_VERSIONS.some((item) => item.value === v)) {
            newSettings.mjVersion = v;
        }
    }
    if (isMidjourneyImageModel(modelId) && modelMemory.mjV9Quality) {
        const q = String(modelMemory.mjV9Quality).trim().toUpperCase();
        if (q === '1K' || q === '2K' || q === '4K') {
            newSettings.mjV9Quality = q;
        }
    }
}

/** GPT Image 2：按比例 × 分辨率档写入官方 WxH（auto 档时 ratio 为 auto） */
export function normalizeGptImage2NodeSettings(newSettings: Record<string, unknown>): void {
    const ratioStr = String(newSettings.ratio || '').trim();
    const g2ar = String(newSettings.gptImage2AspectRatio || '').trim();
    let aspect: GptImage2AspectRatio = '1:1';
    let resFromSize: GptImage2Resolution | null = null;

    if (g2ar) {
        aspect = normalizeGptImage2AspectRatio(g2ar);
    } else if (/^\d+\s*[xX]\s*\d+$/i.test(ratioStr)) {
        const p = getGptImage2ParamsFromOfficialSize(ratioStr.toLowerCase().replace(/\s/g, ''));
        if (p) {
            aspect = normalizeGptImage2AspectRatio(p.aspectRatio);
            resFromSize = p.resolution;
        }
    } else if (/^\d+:\d+$/.test(ratioStr.replace(/\s/g, ''))) {
        aspect = normalizeGptImage2AspectRatio(ratioStr.replace(/\s/g, ''));
    } else if (ratioStr && ratioStr !== 'Auto' && ratioStr.toLowerCase() !== 'auto') {
        aspect = normalizeGptImage2AspectRatio(ratioStr);
    }

    let res = normalizeGptImage2Resolution(
        String(newSettings.gptImage2Resolution || resFromSize || 'auto'),
    );
    const customStored = normalizeGptImage2CustomSizeString(
        String(newSettings.gptImage2CustomSize || ratioStr),
    );
    if (res !== 'custom' && !resFromSize && customStored && isGptImage2CustomWxHSize(ratioStr)) {
        res = 'custom';
    }
    newSettings.gptImage2AspectRatio = aspect;
    newSettings.gptImage2Resolution = res;
    // Mod / 输出格式固定；背景允许官方 auto / opaque / transparent。
    newSettings.gptImageModeration = 'auto';
    newSettings.gptImageBackground = resolveGptImage2Background(
        newSettings.gptImageBackground as string | undefined,
    );
    newSettings.gptImageOutputFormat = 'png';

    if (res === 'auto') {
        newSettings.ratio = 'auto';
        return;
    }
    if (res === 'custom') {
        const custom = customStored || normalizeGptImage2CustomSizeString(ratioStr);
        if (custom) {
            newSettings.gptImage2CustomSize = custom;
            newSettings.ratio = custom;
        }
        return;
    }
    const size = getGptImage2OfficialSizeFromParams(aspect, res);
    if (size) newSettings.ratio = size;
}

/** GPT Image 2 -All：1K 写 WxH；2K/4K 写比例标签供 aspect_ratio 请求 */
export function normalizeGptImage2AllNodeSettings(newSettings: Record<string, unknown>): void {
    const ratioStr = String(newSettings.ratio || '').trim();
    const g2ar = String(newSettings.gptImage2AspectRatio || '').trim();
    let aspect: GptImage2AspectRatio = '1:1';
    if (g2ar) {
        aspect = normalizeGptImage2AspectRatio(g2ar);
    } else if (/^\d+\s*[xX]\s*\d+$/i.test(ratioStr)) {
        const p = getGptImage2ParamsFromOfficialSize(ratioStr.toLowerCase().replace(/\s/g, ''));
        if (p) aspect = normalizeGptImage2AspectRatio(p.aspectRatio);
    } else if (/^\d+:\d+$/.test(ratioStr.replace(/\s/g, ''))) {
        aspect = normalizeGptImage2AspectRatio(ratioStr.replace(/\s/g, ''));
    } else if (ratioStr && ratioStr !== 'Auto') {
        aspect = normalizeGptImage2AspectRatio(ratioStr);
    }

    let res = normalizeGptImage2Resolution(String(newSettings.gptImage2Resolution || '1k'));
    if (res === 'auto' || res === 'custom') res = '1k';
    if (res !== '1k' && res !== '2k' && res !== '4k') res = '1k';

    newSettings.gptImage2AspectRatio = aspect;
    newSettings.gptImage2Resolution = res;
    newSettings.gptImageBackground = resolveGptImage2Background(
        newSettings.gptImageBackground as string | undefined,
    );
    newSettings.gptImageOutputFormat = 'png';
    newSettings.gptImageModeration = 'auto';

    if (isGptImage2AllAspectRatioApiMode(res)) {
        newSettings.ratio = aspect;
    } else {
        const size = getGptImage2OfficialSizeFromParams(aspect, '1k');
        if (size) newSettings.ratio = size;
    }
}

/**
 * 保存指定模型的设置
 */
export function saveModelSettings(modelId: string, settings: Partial<ModelSettings>): void {
    try {
        const memory = getModelSettingsMemory();
        memory[modelId] = {
            ...memory[modelId],
            ...settings,
        };
        localStorage.setItem(STORAGE_KEY, JSON.stringify(memory));
    } catch (error) {
        console.error('保存模型设置记忆失败:', error);
    }
}

/**
 * 清除指定模型的设置
 */
export function clearModelSettings(modelId: string): void {
    try {
        const memory = getModelSettingsMemory();
        delete memory[modelId];
        localStorage.setItem(STORAGE_KEY, JSON.stringify(memory));
    } catch (error) {
        console.error('清除模型设置记忆失败:', error);
    }
}

/**
 * 清除所有模型设置记忆
 */
export function clearAllModelSettings(): void {
    try {
        localStorage.removeItem(STORAGE_KEY);
    } catch (error) {
        console.error('清除所有模型设置记忆失败:', error);
    }
}

// ============================================================
// 最近使用模型记忆 — 新建节点时自动恢复上次选择的模型
// ============================================================

const LAST_MODEL_KEY = 'qiaodoumayi_last_used_model';

interface LastUsedModels {
    [nodeType: string]: string; // nodeType → modelId
}

/**
 * 保存某个节点类型最近使用的模型 ID
 */
export function saveLastUsedModel(nodeType: string, modelId: string): void {
    try {
        const stored = localStorage.getItem(LAST_MODEL_KEY);
        const data: LastUsedModels = stored ? JSON.parse(stored) : {};
        data[nodeType] = modelId;
        localStorage.setItem(LAST_MODEL_KEY, JSON.stringify(data));
    } catch {
        // 记录损坏不影响保存：下次写入会重建
        console.warn('[modelSettingsMemory] 最近使用模型记录读取失败，保存时将重建。');
    }
}

/**
 * 获取某个节点类型最近使用的模型 ID，如无记录返回 null
 */
export function getLastUsedModel(nodeType: string): string | null {
    try {
        const stored = localStorage.getItem(LAST_MODEL_KEY);
        if (!stored) return null;
        const data: LastUsedModels = JSON.parse(stored);
        return data[nodeType] || null;
    } catch {
        console.warn('[modelSettingsMemory] 最近使用模型记录损坏，已忽略。');
        return null;
    }
}
