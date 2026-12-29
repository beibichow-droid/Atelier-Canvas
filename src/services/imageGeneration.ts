/**
 * 图片生成API服务模块
 * 封装所有AI绘画模型的API调用逻辑，方便后续切换不同接口
 */

import { getBlobFromUrl as getBlobFromUrlHelper } from '../hooks/useGeneration/helpers';
import { fetchWithTimeout } from '../utils/fetchWithTimeout';
import { withAsyncSemaphore } from '../utils/asyncSemaphore';
import { resolveNanoBananaProComflyApiModelName, isGemini31FlashLiteImageModel, GEMINI_31_FLASH_LITE_IMAGE_MODEL_ID, isGemini31FlashImagePreviewComflyModel, GEMINI_31_FLASH_IMAGE_PREVIEW_API_MODEL, isGeminiNanoBanana21Model, GEMINI_NANO_BANANA_21_MODEL_ID, isGeminiNanoBanana3Model, GEMINI_NANO_BANANA_3_MODEL_ID } from '../config/api.constants';
import { buildMidjourneyImagineRequest, mjImaginePollUrl, mjImagineRoute } from '../hooks/useGeneration/midjourneyImagineRequestAdapter';
import {
    soonMjV9PollUrl,
    soonMjV9RequestHeaders,
} from '../utils/midjourneyV9Soon';
import {
    resolveGptImage2SizeForApi,
    isGptImage2ApiModel,
    isGptImage2TieredChannelModel,
    isGptImage2OfficialFormatModel,
    isGptImage2AllAspectRatioApiMode,
    resolveGptImage2AllApiModel,
    resolveGptImage2AllAspectRatioForApi,
    resolveGptImage2OfficialApiSendModel,
    resolveGptImage2OfficialApiSizeFromNodeSettings,
    coerceGptImage2OfficialApiModelName,
    normalizeGptImage2Resolution,
    resolveLegacyGptImage2CanvasModelId,
} from '../utils/gptImage2OfficialSize';
import { buildApiRequestFailureMessage } from '../utils/apiGenerationErrorMessage';

export interface GenerationConfig {
    model: string;
    modelName: string;
    prompt: string;
    ratio?: string;
    resolution?: string;
    baseUrl: string;
    apiKey: string;
    referenceImages?: string[];
    mjSettings?: {
        mode?: string;
        version?: string;
        /** @deprecated 优先用 oref + imagePrompts / sref 数组；仍作单值回退 */
        oref?: string;
        ow?: number;
        /** @deprecated 优先用 srefs 数组 */
        sref?: string;
        sw?: number;
        sv?: number;
        iw?: number;
        stylize?: number;
        chaos?: number;
        weird?: number;
        raw?: boolean;
        hd?: boolean;
        thinking?: boolean;
        tile?: 'off' | 'both' | 'x' | 'y';
        quality?: string;
        /** Soon Midjourney-v9 画质：1K / 2K / 4K */
        v9Quality?: '1K' | '2K' | '4K';
        /** Soon Midjourney-v9 操作：generate / blend */
        v9Action?: 'generate' | 'blend';
        /** Soon 渠道分组 */
        platformGroup?: string;
        /** 垫图前缀 URL，最多 4 */
        imagePrompts?: string[];
        /** 风格参考 URL，最多 4 */
        srefs?: string[];
        /** settings 槽位 key（与画布一致时由调用方传入） */
        imageKeys?: string[];
        styleKeys?: string[];
        subjectKey?: string;
        extraParams?: string;
    };
}

export interface GenerationResult {
    success: boolean;
    taskId?: string;
    imageUrls?: string[];
    error?: string;
    isAsync?: boolean;
    isMidjourney?: boolean;
}

// 辅助函数：将URL转换为Blob（支持 content_ref，供外部调用）
export async function getBlobFromUrl(url: string): Promise<Blob> {
    return getBlobFromUrlHelper(url);
}

// 辅助函数：将Blob转换为DataURL
export function blobToDataURL(blob: Blob): Promise<string> {
    // 【性能】readAsDataURL 会在主线程创建整份 base64 字符串；多任务并发发送时串行化，
    // 避免叠加多份巨型字符串（主线程饱和 / 堆尖峰）。信号量为叶子级，无死锁。
    return withAsyncSemaphore(
        () =>
            new Promise<string>((resolve, reject) => {
                const reader = new FileReader();
                reader.onloadend = () => resolve(reader.result as string);
                reader.onerror = reject;
                reader.readAsDataURL(blob);
            })
    );
}

/**
 * 【内存优化】按需转换图片格式
 * 根据API类型决定是否需要转换为Base64
 * - Jimeng/Midjourney: 需要Base64（统一转为 JPEG DataURL）
 * - GPT Image/Flux/视频: 支持Blob，不需要转换
 * 
 * @param url 图片URL（可能是blob:、data:或http:）
 * @param needsBase64 是否需要Base64格式
 * @returns 如果needsBase64=true，返回 JPEG DataURL；否则返回Blob或原URL
 */
export async function prepareImageForAPI(url: string, needsBase64: boolean): Promise<string | Blob> {
    // 处理 content_ref:xxx（Tauri 打包后大图引用）
    if (url.startsWith('content_ref:')) {
        const blob = await getBlobFromUrlHelper(url);
        return needsBase64 ? await blobToDataURL(blob) : blob;
    }
    // 如果不需要Base64，尝试返回Blob（更节省内存）
    if (!needsBase64) {
        if (url.startsWith('blob:') || url.startsWith('http')) {
            // 对于Blob URL或HTTP URL，直接返回（API会自己fetch）
            return url;
        }
        if (url.startsWith('data:')) {
            // 对于DataURL，转换为Blob（更节省内存）
            try {
                const blob = await getBlobFromUrlHelper(url);
                return blob;
            } catch {
                return url; // 转换失败，返回原URL
            }
        }
        return url;
    }
    
    // 需要Base64格式（统一转为 JPEG data URL）
    if (url.startsWith('data:')) {
        // 已经是Base64，统一转换为 JPEG
        const { ensureJpegDataUrl } = await import('../utils/image');
        return await ensureJpegDataUrl(url);
    }
    
    if (url.startsWith('blob:') || url.startsWith('http')) {
        // 转换为Base64 并统一为 JPEG
        try {
            const blob = await getBlobFromUrlHelper(url);
            const base64 = await blobToDataURL(blob);
            const { ensureJpegDataUrl } = await import('../utils/image');
            return await ensureJpegDataUrl(base64);
        } catch (error) {
            console.error('[prepareImageForAPI] 转换失败:', error);
            return url;
        }
    }
    
    return url;
}

// 判断模型类型
export function getModelType(modelId: string): string {
    if (modelId === 'gpt-image-2-fal') return 'gpt-image-2-fal';
    if (modelId === 'gpt-image-2.6-flare-fal' || modelId === 'gpt-image-2.6-sunburst-fal') return modelId;
    if (modelId === 'gpt-image-2.5-sunburst-fal' || modelId === 'gpt-image-2.5-flare-fal') return modelId;
    if (modelId === 'muse-image-fal') return 'muse-image-fal';
    if (modelId === 'mai-image-2.5-pro-fal') return 'mai-image-2.5-pro-fal';
    if (modelId === 'fibo-2-generate-fal') return 'fibo-2-generate-fal';
    if (modelId === 'kling-v4-image-fal') return 'kling-v4-image-fal';
    if (modelId === 'kling-v4-long-image-fal') return 'kling-v4-long-image-fal';
    if (modelId === 'grok-imagine-image-fal') return 'grok-imagine-image-fal';
    if (modelId === 'grok-imagine-image-quality-fal') return 'grok-imagine-image-quality-fal';
    if (modelId === 'grok-imagine-image-2.0-fal') return 'grok-imagine-image-2.0-fal';
    if (modelId === 'nano-banana-fal') return 'nano-banana-fal';
    if (modelId === 'nano-banana-2-fal') return 'nano-banana-2-fal';
    if (modelId === 'gemini-3.1-flash-image-preview-fal') return 'gemini-3.1-flash-image-preview-fal';
    if (modelId === 'gemini-nano-banana-2.1-fal') return 'gemini-nano-banana-2.1-fal';
    if (modelId === 'nano-banana-3-fal') return 'nano-banana-3-fal';
    if (modelId === 'gemini-3.1-flash-lite-image-fal') return 'gemini-3.1-flash-lite-image-fal';
    if (modelId.includes('gpt-image') || modelId.includes('gpt-4o-image')) return 'gpt-image';
    if (modelId.includes('flux-kontext')) return 'flux-kontext';
    if (modelId.includes('qwen-image-edit')) return 'qwen-image-edit';
    if (modelId.startsWith('grsai-nano-banana')) return 'grsai';
    if (isGemini31FlashLiteImageModel(modelId)) return 'nano-banana-2';
    if (isGeminiNanoBanana3Model(modelId)) return 'nano-banana-2';
    if (modelId.includes('nano-banana-2') || modelId.includes('gemini-3.1-flash-image-preview')) return 'nano-banana-2';
    if (modelId.includes('nano-banana')) return 'nano-banana';
    if (modelId.includes('mj') || modelId.toLowerCase().includes('midjourney')) return 'midjourney';
    return 'generic';
}

// GPT Image模型API调用
async function generateGPTImage(config: GenerationConfig): Promise<GenerationResult> {
    const { prompt, ratio, baseUrl, apiKey, referenceImages } = config;
    const hasReferenceImage = referenceImages && referenceImages.length > 0;

    const gpt2CanvasId = resolveLegacyGptImage2CanvasModelId((config.model || config.modelName || '').trim());
    const gpt2Model = isGptImage2OfficialFormatModel(gpt2CanvasId)
        ? coerceGptImage2OfficialApiModelName(config.modelName || gpt2CanvasId)
        : resolveLegacyGptImage2CanvasModelId((config.modelName || '').trim());
    if (isGptImage2ApiModel(gpt2CanvasId) || isGptImage2ApiModel(gpt2Model)) {
        const normalizedBaseUrl = String(baseUrl || '').replace(/\/+$/, '');
        const gpt2All = isGptImage2TieredChannelModel(gpt2CanvasId);
        const isOfficialGpt2 = isGptImage2OfficialFormatModel(gpt2CanvasId);
        const gpt2Res = gpt2All
            ? normalizeGptImage2Resolution(config.resolution || '1k')
            : isOfficialGpt2
              ? normalizeGptImage2Resolution(config.resolution || 'auto')
              : undefined;
        const gpt2AllAspectRatioMode = gpt2All && isGptImage2AllAspectRatioApiMode(gpt2Res);
        const apiModel = gpt2AllAspectRatioMode
            ? resolveGptImage2AllApiModel(gpt2Res, gpt2CanvasId)
            : isOfficialGpt2
              ? coerceGptImage2OfficialApiModelName(config.modelName || gpt2CanvasId)
              : gpt2Model;
        const aspectRatio = gpt2AllAspectRatioMode
            ? resolveGptImage2AllAspectRatioForApi({ ratio, gptImage2Resolution: gpt2Res }, ratio)
            : null;
        const size = gpt2AllAspectRatioMode
            ? null
            : isOfficialGpt2
              ? resolveGptImage2OfficialApiSizeFromNodeSettings(
                    { ratio, gptImage2Resolution: gpt2Res, gptImage2AspectRatio: ratio },
                    ratio,
                )
              : resolveGptImage2SizeForApi(ratio, gpt2All ? '1k' : gpt2Res);
        const buildFormData = async () => {
            const formData = new FormData();
            formData.append('model', apiModel);
            formData.append('prompt', prompt.trim());
            formData.append('n', '1');
            if (aspectRatio) {
                formData.append('aspect_ratio', aspectRatio);
            } else if (size) {
                formData.append('size', size);
            }
            if (!hasReferenceImage) {
                const blankPng = createBlankPngBlob(1024, 1024);
                formData.append('image', blankPng, 'blank.png');
                return formData;
            }
            for (let i = 0; i < referenceImages.length; i++) {
                const imgUrl = referenceImages[i];
                const prepared = await prepareImageForAPI(imgUrl, false);
                const blob = prepared instanceof Blob ? prepared : await getBlobFromUrl(prepared);
                formData.append('image', blob, `input_${i}.png`);
            }
            return formData;
        };
        const endpoint = `${normalizedBaseUrl}/v1/images/edits?async=true`;
        const body = await buildFormData();
        const response = await fetchWithTimeout(endpoint, {
            method: 'POST',
            headers: { Authorization: `Bearer ${apiKey}` },
            body,
        });
        if (!response.ok) {
            const errorText = await response.text().catch(() => '');
            console.error('[imageGeneration] API error:', response.status, errorText);
            throw new Error(buildApiRequestFailureMessage(response.status));
        }
        const result = await response.json();
        return parseGenerationResult(result, true);
    }
    
    let endpoint: string;
    let body: FormData | string;
    let headers: Record<string, string>;
    
    if (hasReferenceImage) {
        // 图生图：使用 edits 接口
        endpoint = `${baseUrl}/v1/images/edits?async=true`;
        const formData = new FormData();
        formData.append('model', config.modelName);
        formData.append('prompt', prompt);
        formData.append('n', '1');
        formData.append('response_format', 'url');
        formData.append('size', 'auto');
        if (ratio && ratio !== 'Auto') {
            formData.append('aspect_ratio', ratio);
        }
        
        // 【内存优化】GPT Image支持Blob，直接使用Blob（不需要Base64）
        for (let i = 0; i < referenceImages.length; i++) {
            const imgUrl = referenceImages[i];
            const result = await prepareImageForAPI(imgUrl, false); // GPT支持Blob
            
            if (result instanceof Blob) {
                formData.append('image', result, `input_${i}.png`);
            } else if (typeof result === 'string') {
                // 如果返回的是URL，需要转换为Blob
                const blob = await getBlobFromUrl(result);
                formData.append('image', blob, `input_${i}.png`);
            }
        }
        
        body = formData;
        headers = { 'Authorization': `Bearer ${apiKey}` };
    } else {
        // 文生图：使用 generations 接口
        endpoint = `${baseUrl}/v1/images/generations?async=true`;
        body = JSON.stringify({
            model: config.modelName,
            prompt: prompt,
            n: 1,
            size: 'auto',
            response_format: 'url',
            ...(ratio && ratio !== 'Auto' ? { aspect_ratio: ratio } : {})
        });
        headers = { 'Content-Type': 'application/json', 'Authorization': `Bearer ${apiKey}` };
    }
    
    const response = await fetchWithTimeout(endpoint, {
        method: 'POST',
        headers,
        body,
    });
    
    if (!response.ok) {
        const errorText = await response.text();
        console.error('[imageGeneration] API error:', response.status, errorText);
        throw new Error(buildApiRequestFailureMessage(response.status));
    }
    
    const result = await response.json();
    return parseGenerationResult(result, true);
}

function createBlankPngBlob(width: number, height: number): Blob {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return new Blob([], { type: 'image/png' });
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);
    const dataUrl = canvas.toDataURL('image/png');
    const base64 = dataUrl.split(',')[1] || '';
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return new Blob([bytes], { type: 'image/png' });
}

// Qwen Image Edit（图生图，POST /v1/images/edits；OpenAPI：model / prompt / image 必填，image 可多文件）
async function generateQwenImageEdit(config: GenerationConfig): Promise<GenerationResult> {
    const { prompt, ratio, baseUrl, apiKey, referenceImages } = config;
    if (!referenceImages || referenceImages.length === 0) {
        throw new Error('Qwen Image Edit 需要至少一张参考图');
    }
    const endpoint = `${baseUrl}/v1/images/edits?async=true`;
    const formData = new FormData();
    formData.append('model', config.modelName || 'qwen-image-edit');
    formData.append('prompt', prompt.trim() || '请根据参考图编辑');
    const r = ratio || 'Auto';
    const qwenSizeMap: Record<string, string> = {
        '1:1': '1024x1024',
        '16:9': '1792x1024',
        '9:16': '1024x1792',
        '4:3': '1536x1024',
        '3:4': '1024x1536',
        '3:2': '1536x1024',
        '2:3': '1024x1536',
        '21:9': '1792x1024',
        'Auto': '1024x1024',
    };
    formData.append('size', qwenSizeMap[r] || '1024x1024');
    formData.append('n', '1');
    for (let i = 0; i < referenceImages.length; i++) {
        const imgUrl = referenceImages[i];
        const result = await prepareImageForAPI(imgUrl, false);
        let blob: Blob;
        if (result instanceof Blob) {
            blob = result.type ? result : new Blob([await result.arrayBuffer()], { type: 'image/png' });
        } else {
            blob = await getBlobFromUrl(result);
        }
        formData.append('image', blob, `qwen_edit_${i}.png`);
    }
    const response = await fetchWithTimeout(endpoint, {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${apiKey}` },
        body: formData,
    });
    if (!response.ok) {
        const errorText = await response.text();
        console.error('[imageGeneration] API error:', response.status, errorText);
        throw new Error(buildApiRequestFailureMessage(response.status));
    }
    const result = await response.json();
    return parseGenerationResult(result, true);
}

// Flux Kontext模型API调用
async function generateFluxKontext(config: GenerationConfig): Promise<GenerationResult> {
    const { prompt, ratio, baseUrl, apiKey, referenceImages } = config;
    
    const endpoint = `${baseUrl}/v1/images/edits`;
    const formData = new FormData();
    formData.append('model', config.modelName || 'flux-kontext-pro');
    formData.append('prompt', prompt);
    if (ratio && ratio !== 'Auto') formData.append('aspect_ratio', ratio);
    
    // 【内存优化】Flux支持Blob，直接使用Blob
    if (referenceImages && referenceImages.length > 0) {
        for (let i = 0; i < referenceImages.length; i++) {
            const imgUrl = referenceImages[i];
            const result = await prepareImageForAPI(imgUrl, false); // Flux支持Blob
            
            if (result instanceof Blob) {
                formData.append('image', result, `flux_ref_${i}.png`);
            } else if (typeof result === 'string') {
                const blob = await getBlobFromUrl(result);
                formData.append('image', blob, `flux_ref_${i}.png`);
            }
        }
    }
    
    const response = await fetchWithTimeout(endpoint, {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${apiKey}` },
        body: formData,
    });
    
    if (!response.ok) {
        const errorText = await response.text();
        console.error('[imageGeneration] API error:', response.status, errorText);
        throw new Error(buildApiRequestFailureMessage(response.status));
    }
    
    const result = await response.json();
    return parseGenerationResult(result);
}

// Nano Banana模型API调用（异步）
async function generateNanoBanana(config: GenerationConfig): Promise<GenerationResult> {
    const { prompt, ratio, resolution, baseUrl, apiKey, referenceImages } = config;
    const hasReferenceImage = referenceImages && referenceImages.length > 0;
    // 根据分辨率选择实际调用的模型：HD 使用 nano-banana-hd，其余使用 nano-banana
    const effectiveModel = (resolution === 'HD' ? 'nano-banana-hd' : (config.modelName || 'nano-banana'));
    
    let endpoint: string;
    let body: FormData | string;
    let headers: Record<string, string>;
    
    if (hasReferenceImage) {
        // 图生图：使用 edits 接口（异步）
        endpoint = `${baseUrl}/v1/images/edits?async=true`;
        const formData = new FormData();
        formData.append('model', effectiveModel);
        formData.append('prompt', prompt);
        formData.append('n', '1');
        formData.append('response_format', 'url');
        if (ratio && ratio !== 'Auto') {
            formData.append('aspect_ratio', ratio);
        }
        
        // 【内存优化】Nano Banana支持Blob
        for (let i = 0; i < referenceImages.length; i++) {
            const imgUrl = referenceImages[i];
            const result = await prepareImageForAPI(imgUrl, false);
            
            if (result instanceof Blob) {
                formData.append('image', result, `input_${i}.png`);
            } else if (typeof result === 'string') {
                const blob = await getBlobFromUrl(result);
                formData.append('image', blob, `input_${i}.png`);
            }
        }
        
        body = formData;
        headers = { 'Authorization': `Bearer ${apiKey}` };
    } else {
        // 文生图：使用 generations 接口（异步）
        endpoint = `${baseUrl}/v1/images/generations?async=true`;
        body = JSON.stringify({
            model: effectiveModel,
            prompt: prompt,
            response_format: 'url',
            ...(ratio && ratio !== 'Auto' ? { aspect_ratio: ratio } : {})
        });
        headers = { 'Content-Type': 'application/json', 'Authorization': `Bearer ${apiKey}` };
    }
    
    const response = await fetchWithTimeout(endpoint, {
        method: 'POST',
        headers,
        body,
    });
    
    if (!response.ok) {
        const errorText = await response.text();
        console.error('[imageGeneration] API error:', response.status, errorText);
        throw new Error(buildApiRequestFailureMessage(response.status));
    }
    
    const result = await response.json();
    return parseGenerationResult(result, true);
}

// Grsai 第三方 Nano Banana API（独立 URL，POST /v1/draw/nano-banana，webHook=-1 轮询模式）
async function generateGrsai(config: GenerationConfig): Promise<GenerationResult> {
    const { prompt, ratio, resolution, baseUrl, apiKey, referenceImages } = config;
    const aspectRatioVal = ratio === 'Auto' ? 'auto' : ratio || 'auto';
    const imageSizeVal = resolution === '1K' ? '1K' : resolution === '4K' ? '4K' : '2K';
    const payload: Record<string, unknown> = {
        model: config.modelName || 'nano-banana-fast',
        prompt: prompt.trim(),
        aspectRatio: aspectRatioVal,
        imageSize: imageSizeVal,
        webHook: '-1',
        shutProgress: true,
    };
    if (referenceImages && referenceImages.length > 0) {
        const urls = await Promise.all(
            referenceImages.slice(0, 14).map(async (imgUrl) => {
                if (imgUrl.startsWith('http://') || imgUrl.startsWith('https://')) return imgUrl;
                if (imgUrl.startsWith('data:')) return imgUrl;
                const blob = await getBlobFromUrl(imgUrl);
                return await blobToDataURL(blob);
            })
        );
        payload.urls = urls;
    }
    const endpoint = `${baseUrl.replace(/\/+$/, '')}/v1/draw/nano-banana`;
    const response = await fetchWithTimeout(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${apiKey}` },
        body: JSON.stringify(payload),
    });
    if (!response.ok) {
        const errText = await response.text();
        console.error('[imageGeneration] Grsai API error:', response.status, errText);
        throw new Error(buildApiRequestFailureMessage(response.status, 'Grsai API 请求失败'));
    }
    const result = (await response.json()) as { code?: number; msg?: string; data?: { id?: string; results?: Array<{ url?: string }>; status?: string } };
    if (result.code !== undefined && result.code !== 0) {
        throw new Error(result.msg || 'Grsai API 错误');
    }
    const taskId = result.data?.id;
    if (!taskId) throw new Error('Grsai 未返回任务 ID');
    if (result.data?.status === 'succeeded' && result.data?.results?.[0]?.url) {
        return { success: true, imageUrls: [result.data.results[0].url], isAsync: false };
    }
    for (let attempt = 0; attempt < 200; attempt++) {
        await new Promise(r => setTimeout(r, attempt < 20 ? 800 : 1500));
        const pollResp = await fetchWithTimeout(`${baseUrl.replace(/\/+$/, '')}/v1/draw/result`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${apiKey}` },
            body: JSON.stringify({ id: taskId }),
        }, 60000);
        if (!pollResp.ok) continue;
        const pollData = (await pollResp.json()) as { code?: number; data?: { status?: string; results?: Array<{ url?: string }> } };
        if (pollData.code !== 0 && pollData.code !== undefined) continue;
        const status = pollData.data?.status;
        if (status === 'succeeded' && pollData.data?.results?.[0]?.url) {
            return { success: true, imageUrls: [pollData.data.results[0].url], isAsync: false };
        }
        if (status === 'failed') throw new Error('Grsai 生成失败');
    }
    throw new Error('Grsai 生成超时');
}

// Nano Banana 2模型API调用（含 gemini-3.1-flash-image-preview，官方支持 512px、1K、2K、4K；Lite 仅 1K）
async function generateNanoBanana2(config: GenerationConfig): Promise<GenerationResult> {
    const { prompt, ratio, resolution, baseUrl, apiKey, referenceImages } = config;
    const hasReferenceImage = referenceImages && referenceImages.length > 0;
    const isGeminiLiteImage = isGemini31FlashLiteImageModel(config.model);
    const isNanoBanana21 = isGeminiNanoBanana21Model(config.model) || isGeminiNanoBanana21Model(config.modelName);
    const isNanoBanana3 = isGeminiNanoBanana3Model(config.model) || isGeminiNanoBanana3Model(config.modelName);
    const isGeminiImage = isGemini31FlashImagePreviewComflyModel(config.model, config.modelName);
    // gemini 官方：image_size = "512px"|"1K"|"2K"|"4K"；nano-banana-2 为 1K/2K/4K；nano-banana-3 支持 1K/2K/4K/8K；Lite 固定 1K
    const imageSize = isGeminiLiteImage
        ? '1K'
        : isNanoBanana3
        ? (resolution === '1K' ? '1K' : resolution === '4K' ? '4K' : resolution === '8K' ? '8K' : '2K')
        : isGeminiImage
        ? (resolution === '512px' ? '512px' : resolution === '1K' ? '1K' : resolution === '4K' ? '4K' : '2K')
        : (resolution === '1K' ? '1K' : resolution === '4K' ? '4K' : '2K');
    const effectiveModel = isGeminiLiteImage
        ? GEMINI_31_FLASH_LITE_IMAGE_MODEL_ID
        : isNanoBanana3
        ? GEMINI_NANO_BANANA_3_MODEL_ID
        : isNanoBanana21
        ? GEMINI_NANO_BANANA_21_MODEL_ID
        : isGeminiImage
        ? GEMINI_31_FLASH_IMAGE_PREVIEW_API_MODEL
        : resolveNanoBananaProComflyApiModelName(config.modelName, resolution);
    
    let endpoint: string;
    let body: FormData | string;
    let headers: Record<string, string>;
    
    if (hasReferenceImage) {
        // 图生图：使用 edits 接口
        endpoint = `${baseUrl}/v1/images/edits?async=true`;
        const formData = new FormData();
        formData.append('model', effectiveModel);
        formData.append('prompt', prompt);
        formData.append('response_format', 'url');
        formData.append('image_size', imageSize);
        if (ratio && ratio !== 'Auto') formData.append('aspect_ratio', ratio);
        
        // 【内存优化】Nano Banana 2支持Blob
        for (let i = 0; i < referenceImages.length; i++) {
            const imgUrl = referenceImages[i];
            const result = await prepareImageForAPI(imgUrl, false);
            
            if (result instanceof Blob) {
                formData.append('image', result, `input_${i}.png`);
            } else if (typeof result === 'string') {
                const blob = await getBlobFromUrl(result);
                formData.append('image', blob, `input_${i}.png`);
            }
        }
        
        body = formData;
        headers = { 'Authorization': `Bearer ${apiKey}` };
    } else {
        // 文生图：使用 generations 接口
        endpoint = `${baseUrl}/v1/images/generations?async=true`;
        body = JSON.stringify({
            model: effectiveModel,
            prompt: prompt,
            response_format: 'url',
            image_size: imageSize,
            ...(ratio && ratio !== 'Auto' ? { aspect_ratio: ratio } : {})
        });
        headers = { 'Content-Type': 'application/json', 'Authorization': `Bearer ${apiKey}` };
    }
    
    const response = await fetchWithTimeout(endpoint, {
        method: 'POST',
        headers,
        body,
    });
    
    if (!response.ok) {
        const errorText = await response.text();
        console.error('[imageGeneration] API error:', response.status, errorText);
        throw new Error(buildApiRequestFailureMessage(response.status));
    }
    
    const result = await response.json();
    return parseGenerationResult(result, true);
}

// 压缩/缩放图片用于Midjourney上传（Discord对图片有尺寸和大小限制）
async function prepareImageForMidjourneyUpload(imageUrl: string, maxSize = 2048, maxFileSizeMB = 8): Promise<string> {
    return new Promise((resolve, reject) => {
        const img = new Image();
        img.crossOrigin = 'anonymous';
        
        img.onload = () => {
            const originalWidth = img.width;
            const originalHeight = img.height;
            
            // 计算缩放后的尺寸，保持宽高比
            let newWidth = originalWidth;
            let newHeight = originalHeight;
            
            if (originalWidth > maxSize || originalHeight > maxSize) {
                const scale = maxSize / Math.max(originalWidth, originalHeight);
                newWidth = Math.floor(originalWidth * scale);
                newHeight = Math.floor(originalHeight * scale);
                console.log(`Midjourney: 缩放图片 ${originalWidth}x${originalHeight} -> ${newWidth}x${newHeight}`);
            }
            
            // 创建canvas并绘制
            const canvas = document.createElement('canvas');
            canvas.width = newWidth;
            canvas.height = newHeight;
            const ctx = canvas.getContext('2d');
            if (!ctx) {
                resolve(imageUrl);
                return;
            }
            
            // 使用高质量绘制
            ctx.imageSmoothingEnabled = true;
            ctx.imageSmoothingQuality = 'high';
            ctx.drawImage(img, 0, 0, newWidth, newHeight);
            
            // 转换为base64，使用JPEG格式压缩
            let quality = 0.92;
            let dataUrl = canvas.toDataURL('image/jpeg', quality);
            
            // 检查文件大小
            const base64Length = dataUrl.split(',')[1]?.length || 0;
            const fileSizeMB = (base64Length * 3 / 4) / (1024 * 1024);
            
            // 如果文件太大，降低质量
            if (fileSizeMB > maxFileSizeMB) {
                console.log(`Midjourney: 图片文件大小 ${fileSizeMB.toFixed(2)}MB 超过限制，降低质量...`);
                quality = 0.75;
                dataUrl = canvas.toDataURL('image/jpeg', quality);
            }
            
            resolve(dataUrl);
        };
        
        img.onerror = () => {
            console.error('Midjourney: 图片加载失败');
            resolve(imageUrl); // 如果加载失败，返回原图
        };
        
        img.src = imageUrl;
    });
}

// 旧版图片服务保留公网图片直传和压缩逻辑，绘图协议与画布共用。
async function generateMidjourney(config: GenerationConfig): Promise<GenerationResult> {
    const { prompt, ratio, baseUrl, apiKey, mjSettings: mj = {}, referenceImages } = config;
    const request = await buildMidjourneyImagineRequest({
        baseUrl, apiKey, prompt, ratio: ratio || 'Auto',
        refImages: referenceImages || [], legacyServiceRefs: mj,
        legacyOref: mj.oref || null, legacySref: mj.sref || null,
        settings: {
            mjVersion: mj.version, mjMode: mj.mode, mjExtraParams: mj.extraParams,
            mjImageKeys: mj.imageKeys, mjStyleKeys: mj.styleKeys, mjSubjectKey: mj.subjectKey,
            mjOw: mj.ow, mjSw: mj.sw, mjSv: mj.sv, mjIw: mj.iw,
            mjStylize: mj.stylize, mjChaos: mj.chaos, mjWeird: mj.weird,
            mjRaw: mj.raw, mjHd: mj.hd, mjQuality: mj.quality, mjThinking: mj.thinking, mjTile: mj.tile,
            mjV9Quality: mj.v9Quality, mjV9Action: mj.v9Action, platformGroup: mj.platformGroup,
        },
    }, {
        fetchUpload: fetchWithTimeout,
        toUploadBase64: async url => {
            const result = await prepareImageForAPI(url, true);
            const data = typeof result === 'string' ? result : await blobToDataURL(result);
            if (!data.startsWith('data:image/')) throw new Error('无法读取 MJ 参考图');
            return prepareImageForMidjourneyUpload(data, 2048, 8).catch(() => data);
        },
    });
    if ('error' in request) throw new Error(request.error);
    const { endpoint, payload } = request;
    const response = await fetchWithTimeout(endpoint, {
        method: 'POST',
        headers: {
            ...request.headers,
            'Authorization': `Bearer ${apiKey}`,
            'Content-Type': 'application/json'
        },
        body: JSON.stringify(payload),
    });
    
    if (!response.ok) {
        const errorText = await response.text();
        console.error('[imageGeneration] API error:', response.status, errorText);
        throw new Error(buildApiRequestFailureMessage(response.status));
    }
    
    const result = await response.json();

    if (request.isSoonV9) {
        const dataObj = result?.data && typeof result.data === 'object' ? (result.data as Record<string, unknown>) : null;
        const taskId =
            result?.task_id ??
            result?.id ??
            dataObj?.task_id ??
            dataObj?.id ??
            (typeof result?.data === 'string' ? result.data : '');
        const status = String(result?.status || dataObj?.status || '').toUpperCase();
        if (!taskId || status === 'FAILURE' || status === 'FAILED') {
            const errMsg =
                result?.fail_reason ||
                result?.failReason ||
                result?.error?.message ||
                result?.description ||
                result?.message ||
                'Midjourney V9 提交失败';
            throw new Error(String(errMsg));
        }
        return {
            success: true,
            taskId: String(taskId),
            isAsync: true,
            isMidjourney: true,
        };
    }

    // MJ特殊响应格式
    if (result.code !== 1 && result.code !== 22) {
        throw new Error(result.description || `Midjourney提交失败: code ${result.code}`);
    }
    
    return {
        success: true,
        taskId: result.result,
        isAsync: true,
        isMidjourney: true
    };
}

// Midjourney任务轮询（专用端点；Soon Midjourney-v9 使用 /v1/images/tasks/{task_id}）
export async function pollMidjourneyTask(
    jobId: string,
    baseUrl: string,
    apiKey: string,
    mjMode = 'fast',
    onProgress?: (progress: number, imageUrl?: string) => void,
    maxAttempts = 120,
    opts?: { isSoonV9?: boolean; platformGroup?: string },
): Promise<{ imageUrl: string; imageUrls?: string[]; buttons?: unknown[] }> {
    const isSoonV9 = Boolean(opts?.isSoonV9);
    const route = isSoonV9
        ? { headers: soonMjV9RequestHeaders(apiKey, opts?.platformGroup) }
        : mjImagineRoute(baseUrl, mjMode, apiKey, opts?.platformGroup);
    const fetchUrl = isSoonV9
        ? soonMjV9PollUrl(jobId, baseUrl)
        : mjImaginePollUrl((route as { root: string }).root, jobId);
    for (let attempt = 0; attempt < maxAttempts; attempt++) {
        await new Promise(resolve => setTimeout(resolve, 5000));
        const response = await fetchWithTimeout(fetchUrl, {
            method: 'GET',
            headers: {
                ...route.headers,
                'Authorization': `Bearer ${apiKey}`,
                'Content-Type': 'application/json'
            }
        });
        
        if (!response.ok) continue;
        
        const data = await response.json();
        const nested = data?.data && typeof data.data === 'object' ? (data.data as Record<string, unknown>) : undefined;
        const status = String(data?.status || nested?.status || '').toUpperCase();
        const progress = data?.progress ?? nested?.progress ?? '0%';
        const rawUrls = Array.isArray(nested?.urls) ? nested.urls : Array.isArray(data?.urls) ? data.urls : [];
        const imageUrls = rawUrls
            .map((item: unknown) => (typeof item === 'string' ? item.trim() : ''))
            .filter(Boolean);
        const imageUrl =
            imageUrls[0] ||
            (typeof data?.imageUrl === 'string' ? data.imageUrl : '') ||
            (typeof nested?.url === 'string' ? nested.url : '') ||
            '';
        const buttons = data?.buttons || [];
        
        // 解析进度百分比
        let progressNum = 0;
        if (typeof progress === 'string' && progress.includes('%')) {
            progressNum = parseInt(progress.replace('%', ''), 10) || 0;
        } else if (typeof progress === 'number') {
            progressNum = progress;
        }
        
        if (onProgress) {
            onProgress(progressNum, imageUrl || undefined);
        }
        
        if (status === 'SUCCESS' || status === 'FINISHED') {
            if (imageUrl) {
                return { imageUrl, ...(imageUrls.length ? { imageUrls } : {}), buttons };
            }
        }
        
        if (status === 'FAILURE' || status === 'FAILED') {
            throw new Error(String(data?.failReason || data?.fail_reason || nested?.fail_reason || data?.message || 'Midjourney生成失败'));
        }
    }
    
    throw new Error('Midjourney轮询超时');
}

// 通用模型API调用
async function generateGeneric(config: GenerationConfig): Promise<GenerationResult> {
    const { prompt, ratio, baseUrl, apiKey } = config;
    
    const endpoint = `${baseUrl}/v1/images/generations`;
    const payload = {
        model: config.modelName,
        prompt: prompt,
        response_format: 'url',
        ...(ratio && ratio !== 'Auto' ? { aspect_ratio: ratio } : {})
    };
    
    const response = await fetchWithTimeout(endpoint, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${apiKey}`,
        },
        body: JSON.stringify(payload),
    });
    
    if (!response.ok) {
        const errorText = await response.text();
        console.error('[imageGeneration] API error:', response.status, errorText);
        throw new Error(buildApiRequestFailureMessage(response.status));
    }
    
    const result = await response.json();
    return parseGenerationResult(result);
}

// 解析生成结果
function parseGenerationResult(result: Record<string, unknown>, expectAsync = false): GenerationResult {
    // 检查是否返回了task_id（异步模式）
    const taskId = (result.task_id as string) || 
        (result.data as Record<string, unknown>)?.task_id as string || 
        (typeof result.data === 'string' && (result.data as string).length > 10 ? result.data as string : null);
    
    if (taskId) {
        return {
            success: true,
            taskId,
            isAsync: true
        };
    }
    
    // 同步模式：直接返回图片URL
    const data = result.data as Array<{ url?: string }> | undefined;
    if (data && Array.isArray(data) && data.length > 0) {
        const imageUrls = data.map(item => item.url).filter(Boolean) as string[];
        return {
            success: true,
            imageUrls,
            isAsync: false
        };
    }
    
    if (expectAsync) {
        throw new Error('未返回任务ID');
    }
    
    throw new Error('未返回图片数据');
}

// 轮询异步任务结果
export async function pollTaskResult(
    taskId: string, 
    baseUrl: string, 
    apiKey: string,
    onProgress?: (progress: number) => void,
    maxAttempts = 160
): Promise<string[]> {
    for (let attempt = 0; attempt < maxAttempts; attempt++) {
        await new Promise(resolve => setTimeout(resolve, 5000));
        
        // 使用 /v1/images/tasks/ 端点轮询（与原HTML一致）
        const statusUrl = `${baseUrl}/v1/images/tasks/${taskId}`;
        const statusResponse = await fetchWithTimeout(statusUrl, {
            headers: { 'Authorization': `Bearer ${apiKey}` }
        }, 60000);
        
        if (!statusResponse.ok) continue;
        
        const statusResult = await statusResponse.json();
        // 兼容多种状态格式（统一转为大写比较）
        const status = (statusResult.status || statusResult.data?.status || '').toUpperCase();
        
        // 处理progress（可能是字符串如"100%"或数字）
        let rawProgress = statusResult.progress || statusResult.data?.progress;
        let progressNum: number;
        if (typeof rawProgress === 'string') {
            progressNum = parseInt(rawProgress.replace('%', ''), 10) || Math.min(10 + attempt * 2, 95);
        } else {
            progressNum = rawProgress || Math.min(10 + attempt * 2, 95);
        }
        
        // 更新进度
        if (onProgress) {
            onProgress(progressNum);
        }
        
        if (status === 'SUCCEEDED' || status === 'COMPLETED' || status === 'SUCCESS' || status === 'FINISHED' || status === 'DONE') {
            // 提取图片URL（按优先级顺序尝试多种格式）
            let images: Array<string | { url?: string }> = [];
            
            // 方式1：data.data.data（嵌套格式，最常见）
            if (statusResult.data?.data && Array.isArray(statusResult.data.data) && statusResult.data.data.length > 0) {
                images = statusResult.data.data;
            }
            // 方式2：data.data.images
            else if (statusResult.data?.images && Array.isArray(statusResult.data.images) && statusResult.data.images.length > 0) {
                images = statusResult.data.images;
            }
            // 方式3：data.images
            else if (statusResult.images && Array.isArray(statusResult.images) && statusResult.images.length > 0) {
                images = statusResult.images;
            }
            // 方式4：data.data（标准OpenAI格式）
            else if (statusResult.data && Array.isArray(statusResult.data) && statusResult.data.length > 0) {
                images = statusResult.data;
            }
            // 方式5：单个URL
            else if (statusResult.data?.url) {
                images = [{ url: statusResult.data.url }];
            }
            
            const imageUrls = images.map((img: string | { url?: string }) => {
                if (typeof img === 'string') return img;
                return img?.url || '';
            }).filter(Boolean);
            
            if (imageUrls.length > 0) {
                return imageUrls;
            }
        }
        
        if (status === 'FAILED' || status === 'ERROR') {
            throw new Error(statusResult.error || statusResult.message || statusResult.fail_reason || '生成失败');
        }
    }
    
    throw new Error('生成超时');
}

// 主入口函数：生成图片
export async function generateImage(config: GenerationConfig): Promise<GenerationResult> {
    const modelType = getModelType(config.model);
    
    switch (modelType) {
        case 'gpt-image':
            return generateGPTImage(config);
        case 'flux-kontext':
            return generateFluxKontext(config);
        case 'qwen-image-edit':
            return generateQwenImageEdit(config);
        case 'nano-banana':
            return generateNanoBanana(config);
        case 'nano-banana-2':
            return generateNanoBanana2(config);
        case 'grsai':
            return generateGrsai(config);
        case 'midjourney':
            return generateMidjourney(config);
        default:
            return generateGeneric(config);
    }
}
