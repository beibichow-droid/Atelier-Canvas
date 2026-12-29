import { buildApiRequestFailureMessage } from './apiGenerationErrorMessage';
import {
    resolveNanoBananaProComflyApiModelName,
    isAnyGptImageFalModel,
    isNanoBanana2FalModel,
    isGemini31FlashImageFalModel,
    isGemini31FlashLiteImageFalModel,
    isGeminiNanoBanana21FalModel,
    isGemini31FlashImagePreviewComflyModel,
    GEMINI_31_FLASH_IMAGE_PREVIEW_API_MODEL,
    isNanoBananaFalModel,
    isMuseImageFalModel,
    isMaiImage25ProFalModel,
    isGrokImagineImage20FalModel,
    isGrokImagineImageFalModel,
    isQwenImage3FalModel,
    isMiniMaxH3ImageFalModel,
    isSeedream50LiteFalModel,
    isSeedream50ProFalModel,
    isSeedream55FalModel,
} from '../config/api.constants';
import { buildEraserInpaintPrompt } from '../components/nodes/inputImage/utils/inputImageNodeHelpers';
import {
    extractResultUrls,
    parseErrorMessage,
    parseProgress,
    parseStatus,
    isPollTaskFailed,
    isPollTaskPendingStatus,
    isPollResponseStillInFlight,
    isTerminalSuccessStatus,
    isPollTaskTerminalFailureStatus,
} from '../hooks/useGeneration/helpers';
import { fetchWithTauriProxy } from './tauriProxy';
import { getFalPrefix, pollFalUntilImages, throwIfFalTaskFailed } from './falComflyApi';
import { resolveGptImage2FalImageUrls, resolveGptImageFalApiPath, resolveGptImageFalQuality } from './gptImage2Fal';
import {
    isGptImage2ApiModel,
    isGptImage2OfficialSizeUiModel,
    resolveGptImageFamilyApiQuality,
} from './gptImage2OfficialSize';
import {
    NANO_BANANA_2_FAL_EDIT_API_PATH,
    resolveNanoBanana2FalAspectRatio,
    resolveNanoBanana2FalResolution,
} from './nanoBanana2Fal';
import {
    NANO_BANANA_21_FAL_EDIT_API_PATH,
    NANO_BANANA_21_FAL_THINKING_LEVEL,
    resolveGeminiNanoBanana21FalAspectRatio,
    resolveGeminiNanoBanana21FalResolution,
} from './nanoBanana21Fal';
import {
    NANO_BANANA_2_FLASH_FAL_EDIT_API_PATH,
    resolveGemini31FlashImageFalAspectRatio,
    resolveGemini31FlashImageFalResolution,
} from './nanoBanana2FlashFal';
import {
    NANO_BANANA_LITE_FAL_EDIT_API_PATH,
    resolveGemini31FlashLiteImageFalAspectRatio,
} from './nanoBananaLiteFal';
import { NANO_BANANA_FAL_EDIT_API_PATH, resolveNanoBananaFalAspectRatio } from './nanoBananaFal';
import { MUSE_IMAGE_FAL_EDIT_API_PATH, resolveMuseImageFalAspectRatio } from './museImageFal';
import {
    MAI_IMAGE_25_PRO_FAL_EDIT_API_PATH,
    resolveMaiImage25ProFalAspectRatio,
} from './maiImage25ProFal';
import {
    QWEN_IMAGE_3_FAL_EDIT_API_PATH,
    resolveQwenImage3FalImageSize,
} from './qwenImage3Fal';
import {
    MINIMAX_H3_IMAGE_FAL_EDIT_API_PATH,
    MINIMAX_H3_IMAGE_FAL_HIGHSPEED_EDIT_API_PATH,
    resolveMiniMaxH3ImageFalHighspeed,
    resolveMiniMaxH3ImageFalImageSize,
} from './minimaxH3ImageFal';
import {
    SEEDREAM_50_LITE_FAL_EDIT_API_PATH,
    resolveSeedream50LiteFalImageSize,
} from './seedream50LiteFal';
import {
    resolveSeedream50ProFalApiPath,
    resolveSeedream50ProFalImageSize,
} from './seedream50ProFal';
import {
    SEEDREAM_55_FAL_EDIT_API_PATH,
    resolveSeedream55FalImageSize,
} from './seedream55Fal';
import {
    GROK_IMAGINE_IMAGE_20_FAL_EDIT_API_PATH,
    resolveGrokImagineImage20FalAspectRatio,
    resolveGrokImagineImage20FalQuality,
    resolveGrokImagineImage20FalResolution,
} from './grokImagineImage20Fal';
import {
    resolveGrokImagineImageFalApiPath,
    resolveGrokImagineImageFalAspectRatio,
    resolveGrokImagineImageFalResolution,
} from './grokImagineImageFal';
import {
    resolveFalEnableWebSearch,
    resolveFalSafetyTolerance,
} from './falNanoBananaCommon';
import { getModelSettings } from './modelSettingsMemory';
import { resolveNodeApiKey } from './nodeApiKeyResolver';

export type RunSmartEraseParams = {
    compositeBlob: Blob;
    promptColorNames: string[];
    eraserModelId: string;
    eraserRatio: string;
    eraserResolution: string;
    eraserGptImageQuality: string;
    eraserGenSettings: Record<string, unknown>;
    eraserPlatformGroup: string;
    apiConfigs: Array<{
        id: string;
        type: string;
        key?: string;
        savedApiKeyId?: string;
        url?: string;
        modelName?: string;
        provider?: string;
    }>;
    globalApiKey: string;
    /** 生产历史 / UI：上报 API 轮询进度 0–100 */
    onProgress?: (progress: number) => void;
};

export async function loadEraserResultWithDimensions(
    url: string,
): Promise<{ url: string; width?: number; height?: number }> {
    const img = new Image();
    img.src = url;
    await new Promise<void>((resolve, reject) => {
        img.onload = () => resolve();
        img.onerror = () => reject(new Error('图片加载失败'));
    });
    return { url, width: img.naturalWidth, height: img.naturalHeight };
}

export async function runSmartEraseWithMask(
    params: RunSmartEraseParams,
): Promise<{ url: string; width?: number; height?: number }> {
    const {
        compositeBlob,
        promptColorNames,
        eraserModelId,
        eraserRatio,
        eraserResolution,
        eraserGptImageQuality,
        eraserGenSettings,
        eraserPlatformGroup,
        apiConfigs,
        globalApiKey,
        onProgress,
    } = params;

    const reportProgress = (progress: number) => {
        onProgress?.(Math.max(0, Math.min(100, Math.round(progress))));
    };

    const config = apiConfigs.find((c) => c.id === eraserModelId && c.type === 'Image');
    if (!config) throw new Error('未找到可用的图片模型配置');
    const baseUrl = (config.url || '').replace(/\/+$/, '');
    if (!baseUrl) throw new Error('未配置模型 API 地址');
    const apiKey = resolveNodeApiKey(config.key, globalApiKey, undefined, {
        platformGroup: eraserPlatformGroup || undefined,
        modelName: config.modelName || config.id || eraserModelId,
        modelId: config.id || eraserModelId,
        baseUrl,
        modelSavedApiKeyId: config.savedApiKeyId,
    });
    if (!apiKey) throw new Error('请先配置 API Key');
    const falModelId = config.id || eraserModelId;
    const currentModel = config.modelName || config.id || eraserModelId;
    const prompt = buildEraserInpaintPrompt(promptColorNames);
    const compositeUrl = URL.createObjectURL(compositeBlob);
    reportProgress(5);
    // 智适应尺寸：UI 用 Auto，网关/Comfly edits 要求小写 auto
    const normalizeEraseAspectRatio = (raw: string) => {
        const value = String(raw || '').trim();
        if (!value || value === 'Auto' || value.toLowerCase() === 'auto') return 'auto';
        return value;
    };
    const ratioForApi = normalizeEraseAspectRatio(
        isGptImage2OfficialSizeUiModel(eraserModelId)
            ? String(
                  eraserGenSettings.gptImage2AspectRatio ||
                      eraserGenSettings.ratio ||
                      eraserRatio ||
                      'auto',
              )
            : eraserRatio || 'auto',
    );
    const qualityForApi = isGptImage2ApiModel(currentModel) || isGptImage2ApiModel(eraserModelId)
        ? resolveGptImageFamilyApiQuality(eraserModelId || currentModel, eraserGptImageQuality)
        : eraserGptImageQuality || 'high';

    const pollComflyTask = async (remoteTaskId: string): Promise<string> => {
        const getInterval = (attempt: number) => (attempt < 20 ? 800 : attempt < 50 ? 1500 : 3000);
        for (let attempt = 0; attempt < 200; attempt++) {
            if (attempt > 0) await new Promise((r) => setTimeout(r, getInterval(attempt - 1)));
            const pollUrl = `${baseUrl}/v1/images/tasks/${remoteTaskId}`;
            const pollResp = await fetchWithTauriProxy(pollUrl, { headers: { Authorization: `Bearer ${apiKey}` } });
            const pollData = (await pollResp.json()) as Record<string, unknown>;
            reportProgress(parseProgress(pollData, attempt));
            const status = parseStatus(pollData);
            const pollStillInFlight =
                isPollTaskPendingStatus(status) || isPollResponseStillInFlight(pollData, status);
            if (isTerminalSuccessStatus(status) && !pollStillInFlight) {
                const urls = extractResultUrls(pollData, false, false, { quiet: true });
                if (urls.length > 0) {
                    reportProgress(98);
                    return urls[0];
                }
            }
            if (
                isPollTaskFailed(pollData) ||
                isPollTaskTerminalFailureStatus(status) ||
                status === 'FAILED' ||
                status === 'ERROR'
            ) {
                throw new Error(parseErrorMessage(pollData, status) || '擦除任务失败');
            }
        }
        throw new Error('擦除轮询超时');
    };

    try {
        if (
            isAnyGptImageFalModel(falModelId) ||
            isNanoBanana2FalModel(falModelId) ||
            isGemini31FlashImageFalModel(falModelId) ||
            isGeminiNanoBanana21FalModel(falModelId) ||
            isGemini31FlashLiteImageFalModel(falModelId) ||
            isNanoBananaFalModel(falModelId) ||
            isMuseImageFalModel(falModelId) ||
            isMaiImage25ProFalModel(falModelId) ||
            isGrokImagineImage20FalModel(falModelId) ||
            isGrokImagineImageFalModel(falModelId) ||
            isQwenImage3FalModel(falModelId) ||
            isMiniMaxH3ImageFalModel(falModelId) ||
            isSeedream50LiteFalModel(falModelId) ||
            isSeedream50ProFalModel(falModelId) ||
            isSeedream55FalModel(falModelId)
        ) {
            const falModelMemory = getModelSettings(falModelId);
            const falSafetyTolerance = resolveFalSafetyTolerance(falModelMemory?.falSafetyTolerance);
            const falEnableWebSearch = resolveFalEnableWebSearch(falModelMemory?.falEnableWebSearch);
            const [refUrl] = await resolveGptImage2FalImageUrls([compositeUrl]);
            if (!refUrl) throw new Error('无法读取合成图');
            const falPrefix = getFalPrefix(baseUrl);
            let endpoint: string;
            let payload: Record<string, unknown>;
            if (isAnyGptImageFalModel(falModelId)) {
                endpoint = `${falPrefix}/${resolveGptImageFalApiPath(falModelId, true)}`;
                payload = {
                    prompt,
                    image_size: 'auto',
                    quality: resolveGptImageFalQuality(falModelId, qualityForApi),
                    num_images: 1,
                    output_format: 'png',
                    sync_mode: false,
                    image_urls: [refUrl],
                };
            } else if (isNanoBanana2FalModel(falModelId)) {
                endpoint = `${falPrefix}/${NANO_BANANA_2_FAL_EDIT_API_PATH}`;
                payload = {
                    prompt,
                    num_images: 1,
                    aspect_ratio: resolveNanoBanana2FalAspectRatio(ratioForApi, true),
                    output_format: 'png',
                    resolution: resolveNanoBanana2FalResolution(eraserResolution),
                    safety_tolerance: falSafetyTolerance,
                    sync_mode: false,
                    limit_generations: false,
                    enable_web_search: falEnableWebSearch,
                    image_urls: [refUrl],
                };
            } else if (isGeminiNanoBanana21FalModel(falModelId)) {
                endpoint = `${falPrefix}/${NANO_BANANA_21_FAL_EDIT_API_PATH}`;
                payload = {
                    prompt,
                    num_images: 1,
                    aspect_ratio: resolveGeminiNanoBanana21FalAspectRatio(ratioForApi),
                    output_format: 'png',
                    resolution: resolveGeminiNanoBanana21FalResolution(eraserResolution),
                    safety_tolerance: falSafetyTolerance,
                    sync_mode: false,
                    limit_generations: true,
                    enable_web_search: falEnableWebSearch,
                    thinking_level: NANO_BANANA_21_FAL_THINKING_LEVEL,
                    image_urls: [refUrl],
                };
            } else if (isGemini31FlashImageFalModel(falModelId)) {
                endpoint = `${falPrefix}/${NANO_BANANA_2_FLASH_FAL_EDIT_API_PATH}`;
                payload = {
                    prompt,
                    num_images: 1,
                    aspect_ratio: resolveGemini31FlashImageFalAspectRatio(ratioForApi),
                    output_format: 'png',
                    resolution: resolveGemini31FlashImageFalResolution(eraserResolution),
                    safety_tolerance: falSafetyTolerance,
                    sync_mode: false,
                    limit_generations: true,
                    enable_web_search: falEnableWebSearch,
                    image_urls: [refUrl],
                };
            } else if (isGemini31FlashLiteImageFalModel(falModelId)) {
                endpoint = `${falPrefix}/${NANO_BANANA_LITE_FAL_EDIT_API_PATH}`;
                payload = {
                    prompt,
                    num_images: 1,
                    aspect_ratio: resolveGemini31FlashLiteImageFalAspectRatio(ratioForApi),
                    output_format: 'png',
                    safety_tolerance: falSafetyTolerance,
                    sync_mode: false,
                    limit_generations: true,
                    image_urls: [refUrl],
                };
            } else if (isMuseImageFalModel(falModelId)) {
                endpoint = `${falPrefix}/${MUSE_IMAGE_FAL_EDIT_API_PATH}`;
                const museAspect = resolveMuseImageFalAspectRatio(ratioForApi);
                payload = {
                    prompt,
                    num_images: 1,
                    output_format: 'png',
                    sync_mode: false,
                    image_urls: [refUrl],
                    ...(museAspect ? { aspect_ratio: museAspect } : {}),
                };
            } else if (isMaiImage25ProFalModel(falModelId)) {
                endpoint = `${falPrefix}/${MAI_IMAGE_25_PRO_FAL_EDIT_API_PATH}`;
                payload = {
                    prompt,
                    num_images: 1,
                    aspect_ratio: resolveMaiImage25ProFalAspectRatio(ratioForApi),
                    output_format: 'png',
                    sync_mode: false,
                    image_url: refUrl,
                };
            } else if (isQwenImage3FalModel(falModelId)) {
                endpoint = `${falPrefix}/${QWEN_IMAGE_3_FAL_EDIT_API_PATH}`;
                const imageSize = resolveQwenImage3FalImageSize(ratioForApi, eraserResolution, true);
                payload = {
                    prompt,
                    num_images: 1,
                    output_format: 'png',
                    sync_mode: false,
                    enable_prompt_expansion: true,
                    image_urls: [refUrl],
                    ...(imageSize != null ? { image_size: imageSize } : {}),
                };
            } else if (isMiniMaxH3ImageFalModel(falModelId)) {
                const highspeed = resolveMiniMaxH3ImageFalHighspeed(falModelMemory as Record<string, unknown> | undefined);
                endpoint = `${falPrefix}/${highspeed ? MINIMAX_H3_IMAGE_FAL_HIGHSPEED_EDIT_API_PATH : MINIMAX_H3_IMAGE_FAL_EDIT_API_PATH}`;
                payload = {
                    prompt,
                    num_images: 1,
                    output_format: 'png',
                    sync_mode: false,
                    image_size: resolveMiniMaxH3ImageFalImageSize(ratioForApi, eraserResolution, true),
                    image_urls: [refUrl],
                };
            } else if (isSeedream50LiteFalModel(falModelId)) {
                endpoint = `${falPrefix}/${SEEDREAM_50_LITE_FAL_EDIT_API_PATH}`;
                payload = {
                    prompt,
                    num_images: 1,
                    max_images: 1,
                    sync_mode: false,
                    enable_safety_checker: true,
                    image_size: resolveSeedream50LiteFalImageSize(ratioForApi, eraserResolution, true),
                    image_urls: [refUrl],
                };
            } else if (isSeedream50ProFalModel(falModelId)) {
                endpoint = `${falPrefix}/${resolveSeedream50ProFalApiPath(falModelId, true)}`;
                payload = {
                    prompt,
                    num_images: 1,
                    max_images: 1,
                    sync_mode: false,
                    enable_safety_checker: true,
                    image_size: resolveSeedream50ProFalImageSize(ratioForApi, eraserResolution, true, falModelId),
                    image_urls: [refUrl],
                };
            } else if (isSeedream55FalModel(falModelId)) {
                endpoint = `${falPrefix}/${SEEDREAM_55_FAL_EDIT_API_PATH}`;
                payload = {
                    prompt,
                    num_images: 1,
                    max_images: 1,
                    sync_mode: false,
                    enable_safety_checker: true,
                    output_format: 'png',
                    background: 'auto',
                    image_size: resolveSeedream55FalImageSize(ratioForApi, eraserResolution, true),
                    image_urls: [refUrl],
                };
            } else if (isGrokImagineImage20FalModel(falModelId)) {
                endpoint = `${falPrefix}/${GROK_IMAGINE_IMAGE_20_FAL_EDIT_API_PATH}`;
                payload = {
                    prompt,
                    num_images: 1,
                    aspect_ratio: resolveGrokImagineImage20FalAspectRatio(ratioForApi, true),
                    resolution: resolveGrokImagineImage20FalResolution(eraserResolution),
                    quality: resolveGrokImagineImage20FalQuality(qualityForApi),
                    sync_mode: false,
                    image_urls: [refUrl],
                };
            } else if (isGrokImagineImageFalModel(falModelId)) {
                endpoint = `${falPrefix}/${resolveGrokImagineImageFalApiPath(falModelId, true)}`;
                payload = {
                    prompt,
                    num_images: 1,
                    aspect_ratio: resolveGrokImagineImageFalAspectRatio(ratioForApi, true),
                    resolution: resolveGrokImagineImageFalResolution(eraserResolution),
                    sync_mode: false,
                    image_urls: [refUrl],
                };
            } else {
                endpoint = `${falPrefix}/${NANO_BANANA_FAL_EDIT_API_PATH}`;
                payload = {
                    prompt,
                    num_images: 1,
                    aspect_ratio: resolveNanoBananaFalAspectRatio(ratioForApi, true),
                    output_format: 'png',
                    safety_tolerance: falSafetyTolerance,
                    sync_mode: false,
                    image_urls: [refUrl],
                };
            }
            const response = await fetchWithTauriProxy(endpoint, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
                body: JSON.stringify(payload),
            });
            if (!response.ok) {
                const text = await response.text();
                console.error('[smartEraseApi] API error:', response.status, text);
                throw new Error(buildApiRequestFailureMessage(response.status));
            }
            const result = (await response.json()) as Record<string, unknown>;
            throwIfFalTaskFailed(result);
            reportProgress(12);
            const falPollPath = endpoint.startsWith(`${falPrefix}/`)
                ? endpoint.slice(falPrefix.length + 1)
                : resolveGptImageFalApiPath(falModelId, true);
            const imageUrls = await pollFalUntilImages({
                falPrefix,
                apiKey,
                modelPath: falPollPath,
                submitData: result,
                onProgress: reportProgress,
            });
            if (imageUrls.length === 0) throw new Error('未获取到擦除结果');
            reportProgress(98);
            return loadEraserResultWithDimensions(imageUrls[0]);
        }

        const formData = new FormData();
        const isGeminiFlashPreview = isGemini31FlashImagePreviewComflyModel(
            config.id,
            config.modelName,
            eraserModelId,
        );
        const modelField = isGeminiFlashPreview
            ? GEMINI_31_FLASH_IMAGE_PREVIEW_API_MODEL
            : config.id === 'nano-banana-2'
                ? resolveNanoBananaProComflyApiModelName(config.modelName, eraserResolution)
                : config.modelName || config.id || eraserModelId;
        formData.append('model', modelField);
        formData.append('prompt', prompt);
        formData.append('n', '1');
        formData.append('response_format', 'url');
        formData.append('aspect_ratio', ratioForApi);
        if (eraserResolution && eraserResolution !== 'Auto') {
            formData.append('image_size', eraserResolution);
        }
        formData.append('image', compositeBlob, 'composite.png');
        const endpoint = `${baseUrl}/v1/images/edits?async=true`;
        const response = await fetchWithTauriProxy(endpoint, {
            method: 'POST',
            headers: { Authorization: `Bearer ${apiKey}` },
            body: formData,
        });
        if (!response.ok) {
            const text = await response.text();
            console.error('[smartEraseApi] API error:', response.status, text);
            throw new Error(buildApiRequestFailureMessage(response.status));
        }
        const result = (await response.json()) as Record<string, unknown>;
        reportProgress(12);
        const data = result.data as Record<string, unknown> | undefined;
        const remoteTaskId = (data?.id ?? result.task_id ?? data?.task_id ?? result.id) as string | null;
        if (remoteTaskId) {
            const url = await pollComflyTask(remoteTaskId);
            reportProgress(98);
            return loadEraserResultWithDimensions(url);
        }
        const urls = extractResultUrls(result, false, false);
        if (urls.length > 0) {
            reportProgress(98);
            return loadEraserResultWithDimensions(urls[0]);
        }
        throw new Error('未获取到擦除结果');
    } finally {
        URL.revokeObjectURL(compositeUrl);
    }
}
