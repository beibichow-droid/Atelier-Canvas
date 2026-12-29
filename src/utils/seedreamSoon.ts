import { mapSeedream55Background } from '../config/api.constants';
import { sharedEndpointId } from '../config/endpointConnections';
import { appendGptImage2TransparentPromptHint } from './gptImage2OfficialSize';
import { getSeedream55PixelSize } from './seedream55Fal';
import { SEEDREAM_55_SOON_MODEL_ID, SEEDREAM_SOON_RESOLUTIONS, isSeedreamSoonModel } from './seedreamSoonIds';
import { resolveSoonVideoApiKey, soonVideoApiOrigin } from './soonVideoApi';

/** 旧节点保留通用模型 ID，发往 Soon 时按 Soon 的异步协议发送和轮询。 */
export function resolveSeedreamGatewayModel(model: string, baseUrl: string | undefined): string {
    return model === 'seedream-5.5-api' && sharedEndpointId(baseUrl || '') === 'soonstudio' ? SEEDREAM_55_SOON_MODEL_ID : model;
}

/** Soon Playground 文生图和图生图共用 generations?async=true，参考图字段为 images。 */
export function planSeedreamSoonRequest(params: {
    currentModel: string;
    apiKey?: string;
    prompt: string;
    ratio?: string;
    resolution?: string;
    seedreamBackground?: unknown;
    images?: string[];
    hasMask?: boolean;
}) {
    if (!isSeedreamSoonModel(params.currentModel)) throw new Error('不是 Soon Seedream 模型');
    const apiKey = resolveSoonVideoApiKey(params.apiKey, 'Seedream 走 Soon，请先在 Soon 端点配置 API Key');
    if (params.hasMask) throw new Error('Soon Seedream 不支持蒙版编辑');
    const images = params.images || [];
    if (images.length > 10) throw new Error('Soon Seedream 最多支持 10 张参考图');
    if (images.some(url => !/^https:\/\//i.test(url))) throw new Error('Soon Seedream 参考图需要公网 HTTPS 地址');
    const is55 = params.currentModel === SEEDREAM_55_SOON_MODEL_ID;
    const model = is55 ? 'seedream-v5.5' : 'Dola-Seedream-5.0-Flash';
    const requested = String(params.resolution || '2K').toUpperCase();
    const resolution = SEEDREAM_SOON_RESOLUTIONS.includes(requested) ? requested : '2K';
    const pixels = is55 ? getSeedream55PixelSize(params.ratio, resolution) : undefined;
    const background = is55 ? mapSeedream55Background(params.seedreamBackground) : undefined;
    return {
        endpoint: `${soonVideoApiOrigin()}/v1/images/generations?async=true`,
        apiKey,
        headers: {
            Authorization: `Bearer ${apiKey}`,
            'Content-Type': 'application/json',
            'x-studio-channel-group': is55 ? 'default' : 'sd-global',
            'x-studio-request-model': model,
        },
        payload: {
            model,
            prompt: background === 'transparent' ? appendGptImage2TransparentPromptHint(params.prompt) : params.prompt.trim(),
            ...(pixels ?? { resolution: is55 ? resolution : resolution.toLowerCase() }),
            outputFormat: is55 && background !== 'opaque' ? 'png' : 'jpeg',
            response_format: 'url',
            ...(is55 ? {
                mode: images.length ? 'image-to-image' : 'text-to-image',
                watermark: 'false',
                background,
                optimizePromptMode: 'standard',
            } : {}),
            ...(images.length ? { images } : {}),
        },
    };
}
