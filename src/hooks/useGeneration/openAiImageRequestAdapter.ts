import { isOpenAiImageOfficialModel } from '../../config/officialImageModels';
import {
    resolveGptImage2SizeForApi,
    resolveGptImage2RatioInputForApi,
    isGptImage2ApiModel,
    isGptImage2TieredChannelModel,
    isGptImage2OfficialFormatModel,
    isGptImage2AllAspectRatioApiMode,
    resolveGptImage2AllApiModel,
    resolveGptImage2AllAspectRatioForApi,
    resolveGptImage2OfficialApiSizeFromNodeSettings,
    coerceGptImage2OfficialApiModelName,
    normalizeGptImage2Resolution,
    resolveGptImage2Background,
    resolveGptImageFamilyApiQuality,
    resolveLegacyGptImage2CanvasModelId,
    isGptImage26Model,
    resolveGptImage26OutputFormat,
    resolveGptImage26GifParams,
} from '../../utils/gptImage2OfficialSize';
import { buildGptImage2LocalTransparentPrompt, shouldUseGptImage2LocalTransparent } from '../../utils/gptImage2LocalTransparent';
import { comflyGenerationsImagePayloadField } from '../../utils/globalOssMaterial';
import { blobToDataURL } from './helpers';
import { getBlobDimensions, makeMaskSquareLikeImage, assertNonEmptyMultipartImageBlobs } from '../../services/generation/imageRequestAssets';
import { normalizeEndpointKey, sharedEndpointId } from '../../config/endpointConnections';
import { isPlatformGroupModelKey, loadPlatformGroupTokens, resolveEffectivePlatformGroup } from '../../utils/platformGroupTokens';

export type OpenAiImageRequestInput = {
    currentModel: string; config?: { id?: string; modelName?: string; isCustom?: boolean }; settings?: Record<string, unknown>;
    baseUrl: string; prompt: string; ratio: string; resolution: string; rememberedQuality?: string;
    refImages: string[]; hasReferenceImage: boolean; markerMasks?: { mask: string; width: number; height: number }[];
    expandMode?: boolean; canComflyOssUrlJsonGenerations: boolean; comflyOssRefUrls: string[];
    shopComflyNoRemoteImageUrl: boolean;
    apiKey?: string;
};
export type OpenAiImageRequestAssets = {
    prepareReference: (url: string, fileName?: string) => Promise<Blob>;
    processImage: (url: string) => Promise<Blob>;
    getBlob: (url: string) => Promise<Blob>;
};

/**
 * 图生：取整条参考条。文生不选图。不读节点、不上传。
 * 不与 GPT Image Fal 混用。
 */
export function pickOpenAiImageSourceImages(params: {
    hasReferenceImage: boolean;
    refImages: string[];
}): string[] {
    if (!params.hasReferenceImage || params.refImages.length === 0) return [];
    return params.refImages.slice();
}
/** 仅生成协议请求，不接收画布节点、历史或 setter；资源读取沿用装配层提供的能力。 */
export async function buildOpenAiImageRequest(input: OpenAiImageRequestInput, assets: OpenAiImageRequestAssets): Promise<{
    endpoint: string; payload: FormData | Record<string, unknown>; useMultipart: boolean; headers?: Record<string, string>;
}> {
    const { currentModel, baseUrl, prompt, ratio, resolution, rememberedQuality, hasReferenceImage,
        expandMode, canComflyOssUrlJsonGenerations, shopComflyNoRemoteImageUrl } = input;
    // 等待素材读取期间保留提交快照，不跟随调用方修改数组或设置。
    const settings = { ...input.settings }, config = input.config ? { ...input.config } : undefined;
    const refImages = input.refImages.slice(), comflyOssRefUrls = input.comflyOssRefUrls.slice();
    const gptRawImages = pickOpenAiImageSourceImages({ hasReferenceImage, refImages });
    const gptOssImages = pickOpenAiImageSourceImages({
        hasReferenceImage,
        refImages: comflyOssRefUrls,
    });
    const markerMasks = input.markerMasks?.map(mask => ({ ...mask }));
    const modelName = config?.modelName || currentModel;
    const soonGpt25 = sharedEndpointId(baseUrl) === 'soonstudio' && /^gpt-image-2\.5-(?:flare|sunburst)$/.test(modelName);
    // 官方 GPT Image 固定返回 b64_json；网关的 response_format、async 和 generations.image 不适用。
    // Soon GPT Image 2.5 文档同样要求同步 generations JSON / edits 原图文件，禁止 ?async=true。
    if (isOpenAiImageOfficialModel(currentModel) || soonGpt25 || (new URL(baseUrl).hostname === 'api.openai.com' && /^(gpt-image-\d|chatgpt-image-latest$)/.test(modelName))) {
        const apiOrigin = new URL(baseUrl);
        if (soonGpt25 && ['soonstudio.ai', 'www.soonstudio.ai'].includes(apiOrigin.hostname)) apiOrigin.hostname = 'api.soonstudio.ai';
        const selectedGroup = soonGpt25 ? resolveEffectivePlatformGroup(String(settings.platformGroup || ''), modelName) : '';
        const keyGroup = soonGpt25 && input.apiKey
            ? loadPlatformGroupTokens().find(item => normalizeEndpointKey(item.key) === normalizeEndpointKey(input.apiKey))?.group
            : undefined;
        const requestHeaders = soonGpt25 ? { headers: {
            'x-studio-channel-group': keyGroup || (isPlatformGroupModelKey(selectedGroup) ? 'default' : selectedGroup),
            'x-studio-request-model': modelName,
        } } : {};
        const flexibleSize = /^gpt-image-2(?:[.-]|$)/.test(modelName);
        const [width, height] = ratio.split(/[:x]/i).map(Number);
        const size = flexibleSize
            ? resolveGptImage2OfficialApiSizeFromNodeSettings({ ...settings, resolution: settings.resolution || resolution }, ratio)
            : !(width > 0 && height > 0) ? 'auto' : width === height ? '1024x1024' : width > height ? '1536x1024' : '1024x1536';
        const requestedQuality = String(settings.gptImageQuality || rememberedQuality || 'auto').toLowerCase();
        const qualityOptions = ['auto', 'low', 'medium', 'high', ...(/^gpt-image-2\.[56]-/.test(modelName) ? ['xhigh', 'max'] : [])];
        const background = resolveGptImage2Background(settings.gptImageBackground as string);
        const is26 = /^gpt-image-2\.6-/.test(modelName);
        const requestedFormat = is26 ? resolveGptImage26OutputFormat(settings) : String(settings.gptImageOutputFormat || 'png').toLowerCase();
        const outputFormat = (is26 ? ['png', 'svg', 'gif'] : ['png', 'jpeg', 'webp']).includes(requestedFormat) && !(background === 'transparent' && requestedFormat === 'jpeg') ? requestedFormat : 'png';
        if (outputFormat === 'svg' && hasReferenceImage) throw new Error('OpenAI SVG 输出仅支持文生图，请切换 PNG 或 GIF 后使用参考图。');
        if (outputFormat === 'gif' && markerMasks?.length) throw new Error('OpenAI GIF 输出不支持蒙版，请切换 PNG 后编辑。');
        if (background === 'transparent' && (outputFormat === 'svg' || outputFormat === 'gif')) throw new Error('OpenAI 透明背景请使用 PNG 输出。');
        const body: Record<string, unknown> = { model: modelName, prompt, n: 1, size, quality: qualityOptions.includes(requestedQuality) ? requestedQuality : 'auto',
            background, output_format: outputFormat, moderation: settings.gptImageModeration === 'low' ? 'low' : 'auto' };
        if (is26 && ['low', 'medium', 'high'].includes(String(settings.gptImage26Complexity))) body.complexity = settings.gptImage26Complexity;
        if (outputFormat === 'gif') {
            const gif = resolveGptImage26GifParams(settings);
            body.frame_count = Math.min(16, gif.frameCount);
            body.frame_duration_ms = gif.frameDurationMs;
        }
        const endpoint = new URL(`/v1/images/${hasReferenceImage ? 'edits' : 'generations'}`, apiOrigin).href;
        if (!hasReferenceImage) {
            if (markerMasks?.length) throw new Error('蒙版编辑需要参考图');
            return { endpoint, payload: body, useMultipart: false, ...requestHeaders };
        }
        if (gptRawImages.length > 16) throw new Error('GPT Image 官方最多支持 16 张参考图');
        const blobs = await Promise.all(gptRawImages.map(async (url, index) => {
            try { return await assets.prepareReference(url, `input_${index}.png`); }
            catch (error) {
                console.warn('[GPT Image] 官方参考图读取失败，回退现有素材读取:', error);
                return assets.processImage(url);
            }
        }));
        assertNonEmptyMultipartImageBlobs(blobs, '[GPT Image] 官方 edits');
        const form = new FormData();
        for (const [key, value] of Object.entries(body)) form.append(key, String(value));
        blobs.forEach((blob, index) => form.append('image[]', blob, `input_${index}.${blob.type === 'image/jpeg' ? 'jpg' : blob.type === 'image/webp' ? 'webp' : 'png'}`));
        if (markerMasks?.length) {
            const { base64ToBlob } = await import('../../utils/markerMask');
            form.append('mask', base64ToBlob(markerMasks[0].mask, 'image/png'), 'mask.png');
        }
        return { endpoint, payload: form, useMultipart: true, ...requestHeaders };
    }
    let endpoint = '', useMultipart = false;
    let payload: FormData | Record<string, unknown> = {};
    // 【新增】检查是否使用异步模式（默认为 true）
    const useAsyncMode = (settings?.useAsyncMode as boolean) ?? true;
    const asyncParam = useAsyncMode ? '?async=true' : '';

    console.log(`[GPT Image] 使用${useAsyncMode ? '异步' : '同步'}模式`);

    // 【优化】根据比例转换为 OpenAI 支持的 size 格式
    // OpenAI 支持的标准尺寸：1024x1024, 1024x1792, 1792x1024
    // 以及一些中间尺寸：1024x1536, 1536x1024
    const getSizeFromRatio = (ratio: string): string => {
        const sizeMap: Record<string, string> = {
            // 方形比例
            '1:1': '1024x1024',

            // 横向比例
            '16:9': '1792x1024',   // 1.75:1 ≈ 16:9 (1.78:1)
            '21:9': '1792x1024',   // 2.33:1 超宽屏，使用最宽的尺寸
            '4:3': '1536x1024',    // 1.33:1 传统横向
            '3:2': '1536x1024',    // 1.5:1 经典照片比例

            // 竖向比例
            '9:16': '1024x1792',   // 0.56:1 ≈ 9:16 (0.56:1)
            '3:4': '1024x1536',    // 0.75:1 传统竖向
            '2:3': '1024x1536',    // 0.67:1 经典照片比例（竖向）

            // 默认
            'Auto': '1024x1024'
        };
        return sizeMap[ratio] || '1024x1024';
    };

    const gptImage2CanvasId = String(config?.id || currentModel).trim();
    const isOfficialGptImage2 = isGptImage2OfficialFormatModel(gptImage2CanvasId);
    const isGptImage2 =
        isGptImage2ApiModel(gptImage2CanvasId) ||
        (!config?.isCustom && isGptImage2ApiModel(config?.modelName || currentModel)) ||
        isGptImage2ApiModel(currentModel);
    const gptImage2AllModel = isGptImage2TieredChannelModel(gptImage2CanvasId);
    const gptImage2ResolutionSetting = gptImage2AllModel
        ? normalizeGptImage2Resolution(
              String(
                  (settings?.gptImage2Resolution as string) ||
                      (settings?.resolution as string) ||
                      resolution ||
                      '1k',
              ),
          )
        : isOfficialGptImage2
          ? normalizeGptImage2Resolution(
                String(
                    (settings?.gptImage2Resolution as string) ||
                        (settings?.resolution as string) ||
                        resolution ||
                        'auto',
                ),
            )
          : String(
                (settings?.gptImage2Resolution as string) ||
                    (settings?.resolution as string) ||
                    resolution ||
                    '',
            );
    const gptImage2AllAspectRatioMode =
        gptImage2AllModel && isGptImage2AllAspectRatioApiMode(gptImage2ResolutionSetting);
    const gptImage2ApiModelName = config?.isCustom ? config.modelName || currentModel : gptImage2AllAspectRatioMode
        ? resolveGptImage2AllApiModel(gptImage2ResolutionSetting, gptImage2CanvasId)
        : isOfficialGptImage2
          ? coerceGptImage2OfficialApiModelName(config?.modelName || gptImage2CanvasId)
          : resolveLegacyGptImage2CanvasModelId(config?.modelName || currentModel);
    const gptImage2AllAspectRatio = gptImage2AllAspectRatioMode
        ? resolveGptImage2AllAspectRatioForApi(
              settings as Record<string, unknown>,
              String((settings?.ratio as string) || ratio || '').trim(),
          )
        : null;
    const resolveGptImage2ApiSize = () =>
        isOfficialGptImage2
            ? resolveGptImage2OfficialApiSizeFromNodeSettings(
                  settings as Record<string, unknown>,
                  String((settings?.ratio as string) || ratio || '').trim(),
              )
            : resolveGptImage2SizeForApi(
                  resolveGptImage2RatioInputForApi(
                      settings as Record<string, unknown>,
                      String((settings?.ratio as string) || ratio || '').trim(),
                  ),
                  gptImage2ResolutionSetting,
                  settings?.gptImage2CustomSize as string | undefined,
              );
    // gpt-image-2 / -all: high/medium/low；gpt-image-2.5: auto/max/xhigh/high/medium/low；其他: standard/hd
    const quality = isGptImage2
        ? resolveGptImageFamilyApiQuality(
              gptImage2CanvasId,
              settings?.gptImageQuality as string,
              rememberedQuality,
          )
        : String((settings?.gptImageQuality as string) || 'standard');
    const background = isGptImage2
        ? resolveGptImage2Background(settings?.gptImageBackground as string)
        : String((settings?.gptImageBackground as string) || 'opaque');
    // GPT Image 2：格式 UI 已隐藏；透明底按官方要求固定 png（jpeg 不支持透明）
    const outputFormat = isGptImage2
        ? 'png'
        : String((settings?.gptImageOutputFormat as string) || 'webp');
    const moderation = String((settings?.gptImageModeration as string) || 'auto');
    const useTransparentBackground = isGptImage2 && background === 'transparent';
    const gptImagePlatformGroup = String(
        (settings as Record<string, unknown> | undefined)?.platformGroup || '',
    ).trim();
    const useLocalTransparent = shouldUseGptImage2LocalTransparent({
        background,
        platformGroup: gptImagePlatformGroup,
        modelId: gptImage2CanvasId,
    });
    const useNativeTransparent = useTransparentBackground && !useLocalTransparent;
    // 便宜渠道：playground 本地抠图（纯色背景提示词）；官转分组：官方 background=transparent
    const gptImagePrompt = useLocalTransparent
        ? buildGptImage2LocalTransparentPrompt(prompt)
        : prompt.trim();
    if (useLocalTransparent) {
        console.log('[GPT Image] 透明底：便宜渠道走本地抠图（纯绿/品红背景后处理）', {
            platformGroup: gptImagePlatformGroup || 'default',
            model: gptImage2ApiModelName,
        });
    } else if (useNativeTransparent) {
        console.log('[GPT Image] 透明底：官方 generate 参数', {
            background: 'transparent',
            output_format: 'png',
            platformGroup: gptImagePlatformGroup || 'default',
        });
    }

    const toImageString = async (u: string) => {
        const url = String(u || '').trim();
        if (!url) return url;
        if (url.startsWith('data:image/')) return url;
        if (url.startsWith('http://') || url.startsWith('https://')) return url;
        const blob = await assets.getBlob(url);
        return await blobToDataURL(blob);
    };

    /** gpt-image-2 图生图 generations(JSON)：OSS 直链或 Phase3 prepare 原图，与 Nano Banana / Seedream 对齐 */
    const resolveGptImage2GenerationsRefImages = async (): Promise<string | string[] | undefined> => {
        if (gptRawImages.length === 0) return undefined;
        if (canComflyOssUrlJsonGenerations) {
            console.log('[GPT Image 2] 全局 OSS：generations JSON 直链参考图', {
                count: gptOssImages.length,
                urls: gptOssImages.map((u) => `${u.slice(0, 72)}…`),
            });
            return comflyGenerationsImagePayloadField(gptOssImages);
        }
        const base64Images = await Promise.all(
            gptRawImages.map(async (imgUrl) => {
                try {
                    const rawBlob = await assets.prepareReference(imgUrl);
                    return await blobToDataURL(rawBlob);
                } catch (phase3Err) {
                    console.warn('[GPT Image 2] Phase3 prepare 失败，回退 toImageString:', phase3Err);
                    return toImageString(imgUrl);
                }
            }),
        );
        console.log('[GPT Image 2] 本地/非 OSS：generations JSON prepare 参考图', base64Images.length, '张');
        return comflyGenerationsImagePayloadField(base64Images);
    };

    // GPT Image 2.6：PNG 图生 / 蒙版走 edits multipart（官方图生接口）；SVG / GIF 只走 generations（官方 edits 不支持）。
    // GIF 图生：comfly 官转分组已支持 generations + image 输出 GIF，参考图放 JSON image 字段。
    // SVG 图生、SVG/GIF 蒙版仍不支持，生成前拦截。
    // SVG / GIF 不传 response_format / background：b64_json 原样回传；n=1；GIF 附 frame_count / frame_duration_ms。
    const isGpt26 = isGptImage26Model(gptImage2CanvasId);
    const gpt26Format = isGpt26 ? resolveGptImage26OutputFormat(settings) : 'png';
    if (gpt26Format !== 'png') {
        if (markerMasks?.length) {
            throw new Error(`GPT Image 2.6 的 ${gpt26Format.toUpperCase()} 输出不支持蒙版编辑，请清除标记或改回 PNG`);
        }
        if (gpt26Format === 'svg' && hasReferenceImage) {
            throw new Error('GPT Image 2.6 的 SVG 输出仅支持文生图，请断开参考图或改回 PNG');
        }
        const gif = gpt26Format === 'gif' ? resolveGptImage26GifParams(settings) : null;
        const imageField = gif ? await resolveGptImage2GenerationsRefImages() : undefined;
        return {
            endpoint: `${baseUrl}/v1/images/generations${asyncParam}`,
            payload: {
                model: gptImage2ApiModelName,
                prompt: prompt.trim(),
                n: 1,
                size: resolveGptImage2ApiSize(),
                quality,
                output_format: gpt26Format,
                moderation,
                ...(gif ? { frame_count: gif.frameCount, frame_duration_ms: gif.frameDurationMs } : {}),
                ...(imageField ? { image: imageField } : {}),
            },
            useMultipart: false,
        };
    }

    // gpt-image-2：无 mask 时优先走 generations(JSON)。
    // 官转透明底：官方 images.generate（background + output_format=png）。
    // 便宜渠道透明底：不传 background，用纯色背景提示词 + 本地抠图。
    // shop.comfly.chat / GPT Image 2.6 有参考图时改走 edits multipart（前者网关不读 image URL，后者按官方图生接口）
    if (
        isGptImage2 &&
        (!markerMasks || markerMasks.length === 0) &&
        !(hasReferenceImage && (shopComflyNoRemoteImageUrl || isGpt26))
    ) {
        const generationsAsyncParam = useNativeTransparent ? '' : asyncParam;
        endpoint = `${baseUrl}/v1/images/generations${generationsAsyncParam}`;
        const imageField = await resolveGptImage2GenerationsRefImages();
        if (gptImage2AllAspectRatioMode && gptImage2AllAspectRatio) {
            if (useNativeTransparent) {
                payload = {
                    model: gptImage2ApiModelName,
                    prompt: gptImagePrompt,
                    background: 'transparent',
                    output_format: 'png',
                    aspect_ratio: gptImage2AllAspectRatio,
                    quality,
                    ...(imageField ? { image: imageField } : {}),
                };
            } else {
                payload = {
                    model: gptImage2ApiModelName,
                    prompt: gptImagePrompt,
                    response_format: 'url',
                    aspect_ratio: gptImage2AllAspectRatio,
                    quality,
                    output_format: useLocalTransparent ? 'png' : outputFormat,
                    moderation,
                    ...(useLocalTransparent ? {} : { background }),
                    ...(imageField ? { image: imageField } : {}),
                };
            }
            console.log(
                `[GPT Image -All] ${gptImage2ResolutionSetting.toUpperCase()} generations`,
                {
                    model: gptImage2ApiModelName,
                    aspect_ratio: gptImage2AllAspectRatio,
                    localTransparent: useLocalTransparent,
                },
            );
        } else {
            const size = resolveGptImage2ApiSize();
            if (useNativeTransparent) {
                payload = {
                    model: gptImage2ApiModelName,
                    prompt: gptImagePrompt,
                    background: 'transparent',
                    output_format: 'png',
                    size,
                    quality,
                    ...(imageField ? { image: imageField } : {}),
                };
            } else {
                payload = {
                    model: gptImage2ApiModelName,
                    prompt: gptImagePrompt,
                    response_format: 'url',
                    size,
                    quality,
                    output_format: useLocalTransparent ? 'png' : outputFormat,
                    moderation,
                    ...(useLocalTransparent ? {} : { background }),
                    ...(imageField ? { image: imageField } : {}),
                };
            }
            if (isOfficialGptImage2 || useTransparentBackground) {
                console.log('[GPT Image] generations', {
                    model: gptImage2ApiModelName,
                    size,
                    quality,
                    localTransparent: useLocalTransparent,
                    nativeTransparent: useNativeTransparent,
                    sync: useNativeTransparent,
                });
            }
        }
    } else if (hasReferenceImage) {
        if (shopComflyNoRemoteImageUrl && isGptImage2) {
            console.log('[GPT Image 2] shop.comfly.chat：参考图走 edits multipart（画布 prepare 文件上传）');
        }
        if (useLocalTransparent) {
            console.log('[GPT Image] 透明底图生图：edits + 本地抠图（不传 background）');
        } else if (useNativeTransparent) {
            console.log('[GPT Image] 透明底图生图：edits + background/output_format=png');
        }
        const editsAsyncParam = useNativeTransparent ? '' : asyncParam;
        endpoint = `${baseUrl}/v1/images/edits${editsAsyncParam}`;
        useMultipart = true;
        const formData = new FormData();
        formData.append('model', isGptImage2 ? gptImage2ApiModelName : config?.modelName || currentModel);
        formData.append('prompt', isGptImage2 ? gptImagePrompt : prompt);
        formData.append('n', '1');
        if (!useNativeTransparent) {
            formData.append('response_format', 'url');
        }

        if (isGptImage2 && gptImage2AllAspectRatioMode && gptImage2AllAspectRatio) {
            formData.append('aspect_ratio', gptImage2AllAspectRatio);
            console.log(
                `[GPT Image -All] ${gptImage2ResolutionSetting.toUpperCase()} edits`,
                { model: gptImage2ApiModelName, aspect_ratio: gptImage2AllAspectRatio },
            );
        } else {
            const size = isGptImage2 ? resolveGptImage2ApiSize() : getSizeFromRatio(ratio);
            formData.append('size', size);
            if (isOfficialGptImage2) {
                console.log('[GPT Image] edits', {
                    model: gptImage2ApiModelName,
                    size,
                    aspect: settings?.gptImage2AspectRatio,
                    resolutionUi: gptImage2ResolutionSetting,
                });
            }
        }

        // 【新增】添加 quality 参数
        formData.append('quality', quality);
        if (isGptImage2) {
            if (useNativeTransparent) {
                formData.append('background', 'transparent');
                formData.append('output_format', 'png');
            } else {
                formData.append('output_format', useLocalTransparent ? 'png' : outputFormat);
                formData.append('moderation', moderation);
                if (!useLocalTransparent) {
                    formData.append('background', background);
                }
            }
        }

        // Phase3-B：prepare + multipart。仅带蒙版时转正方形（mask 须与 image 同尺寸）；
        // 无蒙版补成 2048² 无损 PNG 会让每张参考图膨胀数倍，多图批量时上传要排几分钟才到 API。
        const needSquare = !expandMode && Boolean(markerMasks?.length);
        let squareBlobs: Blob[] = [];
        let firstOriginalDims = { w: 0, h: 0 };
        try {
            // 参考图并行下载（保持顺序）：串行时 4~6 张 OSS 原图逐张等待，单任务发送前要多等十几秒。
            const rawBlobs = await Promise.all(
                gptRawImages.map((url, i) => assets.prepareReference(url, `input_${i}.png`)),
            );
            firstOriginalDims =
                rawBlobs.length > 0 && needSquare ? await getBlobDimensions(rawBlobs[0]) : { w: 0, h: 0 };
            squareBlobs = !needSquare
                ? rawBlobs
                : await Promise.all(
                      rawBlobs.map(async (blob) => {
                          try {
                              const { makeImageSquare } = await import('../../utils/markerMask');
                              return await makeImageSquare(blob);
                          } catch (error) {
                              console.warn('[Generation] 转换正方形失败，使用原图:', error);
                              return blob;
                          }
                      }),
                  );
        } catch (phase3Err) {
            console.warn('[GPT Image] Phase3-B multipart 失败，回退 processImageForAPI:', phase3Err);
            const blobs = await Promise.all(gptRawImages.map((url) => assets.processImage(url)));
            firstOriginalDims = blobs.length > 0 && needSquare ? await getBlobDimensions(blobs[0]) : { w: 0, h: 0 };
            squareBlobs = !needSquare
                ? blobs
                : await Promise.all(
                      blobs.map(async (blob) => {
                          try {
                              const { makeImageSquare } = await import('../../utils/markerMask');
                              return await makeImageSquare(blob);
                          } catch (error) {
                              console.warn('[Generation] 转换正方形失败，使用原图:', error);
                              return blob;
                          }
                      }),
                  );
        }

        assertNonEmptyMultipartImageBlobs(squareBlobs, '[GPT Image] edits multipart');
        squareBlobs.forEach((blob, i) => formData.append('image', blob, `input_${i}.png`));

        // 【新增】添加蒙版
        if (markerMasks && markerMasks.length > 0) {
            try {
                const { base64ToBlob } = await import('../../utils/markerMask');
                const maskData = markerMasks[0];
                let maskBlob = base64ToBlob(maskData.mask, 'image/png');
                // OpenAI edits：mask 必须与 image 尺寸一致。若图片被转为正方形，这里同步把 mask 也按相同偏移补边成正方形。
                if (!expandMode && firstOriginalDims.w > 0 && firstOriginalDims.h > 0) {
                    maskBlob = await makeMaskSquareLikeImage(maskBlob, firstOriginalDims.w, firstOriginalDims.h);
                }
                formData.append('mask', maskBlob, 'mask.png');
            } catch (error) {
                console.error('[Generation] ❌ 添加蒙版失败:', error);
            }
        }

        payload = formData;
    } else {
        const generationsAsyncParam = useNativeTransparent ? '' : asyncParam;
        endpoint = `${baseUrl}/v1/images/generations${generationsAsyncParam}`;

        if (isGptImage2 && gptImage2AllAspectRatioMode && gptImage2AllAspectRatio) {
            payload = useNativeTransparent
                ? {
                      model: gptImage2ApiModelName,
                      prompt: gptImagePrompt,
                      background: 'transparent',
                      output_format: 'png',
                      aspect_ratio: gptImage2AllAspectRatio,
                      quality,
                  }
                : {
                      model: gptImage2ApiModelName,
                      prompt: gptImagePrompt,
                      n: 1,
                      aspect_ratio: gptImage2AllAspectRatio,
                      quality: quality,
                      response_format: 'url',
                      output_format: useLocalTransparent ? 'png' : outputFormat,
                      moderation,
                      ...(useLocalTransparent ? {} : { background }),
                  };
            console.log(
                `[GPT Image -All] ${gptImage2ResolutionSetting.toUpperCase()} generations`,
                {
                    model: gptImage2ApiModelName,
                    aspect_ratio: gptImage2AllAspectRatio,
                    localTransparent: useLocalTransparent,
                },
            );
        } else {
            const size = isGptImage2 ? resolveGptImage2ApiSize() : getSizeFromRatio(ratio);

            payload = useNativeTransparent
                ? {
                      model: gptImage2ApiModelName,
                      prompt: gptImagePrompt,
                      background: 'transparent',
                      output_format: 'png',
                      size,
                      quality,
                  }
                : {
                      model: gptImage2ApiModelName,
                      prompt: isGptImage2 ? gptImagePrompt : prompt,
                      n: 1,
                      size: size,
                      quality: quality,
                      response_format: 'url',
                      ...(isGptImage2
                          ? {
                                output_format: useLocalTransparent ? 'png' : outputFormat,
                                moderation,
                                ...(useLocalTransparent ? {} : { background }),
                            }
                          : {}),
                  };
            if (isOfficialGptImage2 || useTransparentBackground) {
                console.log('[GPT Image] generations (fallback)', {
                    model: gptImage2ApiModelName,
                    size,
                    quality,
                    localTransparent: useLocalTransparent,
                    nativeTransparent: useNativeTransparent,
                });
            }
        }
    }
    return { endpoint, payload, useMultipart };
}
