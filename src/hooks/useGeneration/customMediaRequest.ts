import { computeCustomMediaPixelSize, customMediaUrl, mapCustomMediaBody, validateCustomMediaProtocol, type CustomMediaProtocol } from '../../config/customMediaProtocol';
import { isGptImage26Model, isGptImage2OfficialSizeUiModel, resolveGptImage2OfficialApiSizeFromNodeSettings, resolveGptImageFamilyApiQuality } from '../../utils/gptImage2OfficialSize';
import { applyCustomVideoControls, resolveCustomVideoControls } from '../../config/customVideoControls';
import { getRunwareModel } from '../../config/runwareModels';
import { buildRunwareMediaTask } from '../../utils/runwareMedia';
import { getRunningHubModel, routeRunningHubRequest } from '../../config/runningHubModels';
import { isLocalCanvasDisplayUrl } from '../../utils/canvasStorageMode';

const IMAGE_TOKEN = /"\$(images|firstImage|lastImage|imageParts)"/;
const OPENAI_IMAGE_MODEL = /gpt-image|dall-e|gpt-4o-image|image-g-v|chatgpt-image/i;
const GENERATIONS_PATH = /\/images\/generations(?=\?|$)/;

type ImageEditRoute = 'edits' | 'generations';

/** 当前协议在连了 refCount 张参考图时实际要走的接口；null 表示与 generations / edits 无关。 */
export function resolveOpenAiImageRoute(protocol: CustomMediaProtocol, modelName: string, refCount: number, canvasUiTemplateId?: string): ImageEditRoute | null {
    if (!refCount || !GENERATIONS_PATH.test(protocol.path)) return null;
    const tokens = JSON.stringify(protocol.body);
    if (tokens.includes('"$imageParts"')) return null;
    if (protocol.imageEditRoute === 'edits' || protocol.imageEditRoute === 'generations') return protocol.imageEditRoute;
    // 自动：GPT Image / DALL·E 类模型（按模型 ID 或画布模板识别）改走 edits；
    // 其余（Seedream 等在 generations JSON 里传图）保持原接口，网关明确要求 edits 时再由 retryCustomImageRoute 改走一次。
    if (OPENAI_IMAGE_MODEL.test(modelName) || OPENAI_IMAGE_MODEL.test(canvasUiTemplateId || '')) return 'edits';
    return 'generations';
}

/** 把 generations 协议改成 edits：multipart，参考图统一放顶层 image 文件字段，保留 ?async=true 等查询参数和轮询配置。 */
export function toOpenAiImageEditsProtocol(protocol: CustomMediaProtocol): CustomMediaProtocol {
    const body = Object.fromEntries(Object.entries(protocol.body).filter(([, value]) => !IMAGE_TOKEN.test(JSON.stringify(value) ?? '')));
    return { ...protocol, path: protocol.path.replace(GENERATIONS_PATH, '/images/edits'), format: 'multipart', body: { ...body, image: '$images' } };
}

/**
 * OpenAI 兼容图像接口：配置的是 /v1/images/generations，但连了参考图时按 imageEditRoute 改走 /v1/images/edits（multipart，image 文件字段），
 * 与内置渠道「有参考图就走 edits」一致。
 */
export function routeOpenAiImageEdits(protocol: CustomMediaProtocol, modelName: string, refCount: number, canvasUiTemplateId?: string): CustomMediaProtocol {
    return resolveOpenAiImageRoute(protocol, modelName, refCount, canvasUiTemplateId) === 'edits' ? toOpenAiImageEditsProtocol(protocol) : protocol;
}

/** 网关提示「请改用 /v1/images/edits」：generations 不接受参考图。 */
const NEEDS_EDITS_ERROR = /\/images\/edits/i;
/** 网关按 JSON 解析了 multipart 请求体：该上游的 edits 不收文件表单。 */
const NEEDS_JSON_ERROR = /不是有效的\s*json|无效的\s*json|invalid\s+json|not\s+(?:a\s+)?valid\s+json|cannot\s+unmarshal|unmarshal|json\s*(?:parse|decode|syntax)|(?:parse|decode)\w*\s+json|unexpected\s+(?:token|character)|expected\s+json/i;

export type CustomRouteFallback = { from: ImageEditRoute; build: () => Promise<{ endpoint: string; payload: FormData | Record<string, unknown>; useMultipart: boolean }> };

/**
 * 自动模式下按网关报错改走另一个接口，最多一次。只在请求失败且报错明确指向接口选错时重发：
 * 这些请求被网关直接拒绝、未创建任务，不会重复计费。重发请求不再带 fallback，不会来回切换。
 */
export async function retryCustomImageRoute(input: { response: Response; fallback?: CustomRouteFallback; headers: Record<string, string> },
    send: (endpoint: string, init: { method: 'POST'; headers: Record<string, string>; body: FormData | string }) => Promise<Response>): Promise<Response> {
    const { response, fallback } = input;
    if (!fallback || response.ok || response.status < 400) return response;
    const text = await response.clone().text().catch(() => '');
    if (!(fallback.from === 'generations' ? NEEDS_EDITS_ERROR : NEEDS_JSON_ERROR).test(text)) return response;
    const next = await fallback.build();
    console.warn(`[Generation] 自定义渠道按网关提示改走 ${next.endpoint}`);
    const headers = Object.fromEntries(Object.entries(input.headers).filter(([key]) => key.toLowerCase() !== 'content-type'));
    if (!next.useMultipart) headers['Content-Type'] = 'application/json';
    return send(next.endpoint, { method: 'POST', headers, body: next.payload instanceof FormData ? next.payload : JSON.stringify(next.payload) });
}

export async function buildCustomMediaRequest(input: {
    protocol: CustomMediaProtocol; baseUrl: string; modelName: string; prompt: string; ratio: string;
    resolution: string; duration?: string; seed?: number; refImages: string[]; mask?: string;
    refVideos?: string[]; refAudios?: string[]; draftId?: string; endOnly?: boolean;
    localImagesAsDataUrl?: boolean;
    canvasUiTemplateId?: string; settings?: Record<string, unknown>; quality?: string;
}, assets: { getBlob: (url: string) => Promise<Blob>; toDataUrl: (blob: Blob) => Promise<string>; toRemoteUrl: (url: string, type?: 'image' | 'video' | 'audio') => Promise<string> }): Promise<{
    endpoint: string; payload: FormData | Record<string, unknown>; useMultipart: boolean; customRouteFallback?: CustomRouteFallback }> {
    const originalInput = input;
    if (getRunwareModel(input.modelName)) return { endpoint: customMediaUrl(input.baseUrl, '/v1'),
        payload: await buildRunwareMediaTask(input, assets), useMultipart: false };
    const rhModel = getRunningHubModel(input.modelName);
    if (rhModel) {
        // 合并模型：先按首帧 / 首尾帧 / 参考与已连接素材选出实际端点
        const controls = resolveCustomVideoControls(input.protocol, input.settings);
        const routed = routeRunningHubRequest(rhModel.id, { images: input.refImages.length, videos: input.refVideos?.length || 0,
            audios: input.refAudios?.length || 0, mode: rhModel.type === 'Video' && input.settings?.customVideoMode ? controls.mode : undefined,
            ratio: input.ratio, resolution: input.resolution, duration: input.duration, draftId: input.draftId, endOnly: input.endOnly });
        const max = routed.endpoint.maxImages;
        input = { ...input, protocol: routed.protocol, settings: { ...input.settings, customVideoMode: undefined },
            refImages: max ? input.refImages.slice(0, max) : input.refImages };
    }
    const error = validateCustomMediaProtocol(input.protocol); if (error) throw new Error(error);
    let fallback: CustomRouteFallback | undefined;
    if (!rhModel) {
        const configured = input.protocol;
        const route = resolveOpenAiImageRoute(configured, input.modelName, input.refImages.length, input.canvasUiTemplateId);
        if (route && (configured.imageEditRoute || 'auto') === 'auto') {
            const other: ImageEditRoute = route === 'edits' ? 'generations' : 'edits';
            // 另一条路必须能放下参考图：generations 需要请求体里本来就有参考图字段
            if (other === 'edits' || IMAGE_TOKEN.test(JSON.stringify(configured.body))) fallback = { from: route,
                build: () => buildCustomMediaRequest({ ...originalInput, protocol: { ...configured, imageEditRoute: other } }, assets) };
        }
        input = { ...input, protocol: route === 'edits' ? toOpenAiImageEditsProtocol(configured) : configured };
    }
    const protocol = applyCustomVideoControls(input.protocol, input.settings);
    const controls = resolveCustomVideoControls(protocol, input.settings);
    if (!rhModel && input.settings?.customVideoMode && controls.options.length && controls.mode !== 'reference') {
        if (!input.refImages.length) throw new Error('首帧模式需要连接首帧图片');
        if (controls.mode === 'frames' && input.refImages.length < 2) throw new Error('首尾帧模式需要连接首帧和尾帧两张图片');
        input = { ...input, refImages: input.refImages.slice(0, controls.mode === 'first' ? 1 : 2), refVideos: [], refAudios: [] };
    }
    const tokens = JSON.stringify(protocol.body);
    const imageParts = tokens.includes('"$imageParts"');
    if (input.refImages.length && !/"\$(images|firstImage|lastImage|imageParts)"/.test(tokens)) throw new Error('此接口未配置参考图，请在 API 接入中编辑模型并补充参考图映射');
    if (input.refVideos?.length && !/"\$(videos|firstVideo)"/.test(tokens)) throw new Error('此接口未配置参考视频，请粘贴包含 reference_video 的接口示例');
    if (input.refAudios?.length && !/"\$(audios|firstAudio)"/.test(tokens)) throw new Error('此接口未配置参考音频，请粘贴包含 reference_audio 的接口示例');
    const checkFrames = (value: unknown): void => {
        if (Array.isArray(value)) value.forEach(checkFrames);
        else if (value && typeof value === 'object') {
            const item = value as Record<string, unknown>;
            if (item.type === 'first_frame' && item.url === '$firstImage' && !input.refImages.length) throw new Error('首帧模式需要连接首帧图片');
            if (item.type === 'last_frame' && item.url === '$lastImage' && input.refImages.length < 2) throw new Error('首尾帧模式需要连接首帧和尾帧两张图片');
            Object.values(item).forEach(checkFrames);
        }
    };
    checkFrames(protocol.body);
    if (input.mask && !tokens.includes('$mask')) throw new Error('当前自定义接口未映射蒙版字段');
    const convert = async (url: string) => protocol.format === 'multipart' ? assets.getBlob(url)
        : protocol.referenceMode === 'dataUrl' || imageParts || (input.localImagesAsDataUrl && !rhModel && isLocalCanvasDisplayUrl(url))
            ? assets.toDataUrl(await assets.getBlob(url)) : assets.toRemoteUrl(url);
    const images = await Promise.all(input.refImages.map(convert));
    const videos = await Promise.all((input.refVideos || []).map(url => assets.toRemoteUrl(url, 'video')));
    const audios = await Promise.all((input.refAudios || []).map(url => assets.toRemoteUrl(url, 'audio')));
    const settings = input.settings || {};
    const gptUi = isGptImage2OfficialSizeUiModel(input.canvasUiTemplateId);
    const durationText = input.duration?.trim().replace(/^(-?\d+(?:\.\d+)?)s$/i, '$1') || undefined;
    const durationNumber = Number(durationText);
    const resolution = /^wan3\.0-video(?:-prime)?$/i.test(input.modelName.trim())
        ? input.resolution.replace(/(?:（极速版）|-prime)$/i, '') : input.resolution;
    const values = { '$model': input.modelName, '$prompt': input.prompt,
        '$ratio': imageParts && input.ratio === 'Auto' ? undefined : gptUi ? settings.gptImage2AspectRatio || input.ratio : input.ratio,
        '$resolution': imageParts ? resolution.toUpperCase() : gptUi ? settings.gptImage2Resolution || resolution : resolution,
        '$quality': input.quality || settings.gptImageQuality || settings.grokImageQuality || (gptUi ? resolveGptImageFamilyApiQuality(input.canvasUiTemplateId, undefined) : undefined),
        '$background': settings.gptImageBackground || (gptUi ? 'auto' : undefined), '$outputFormat': (isGptImage26Model(input.canvasUiTemplateId) ? settings.gptImage26OutputFormat : undefined) || settings.gptImageOutputFormat || (gptUi ? 'png' : undefined),
        '$duration': Number.isFinite(durationNumber) ? durationNumber : durationText, '$durationText': durationText,
        '$count': 1, '$seed': input.seed, '$size': gptUi ? resolveGptImage2OfficialApiSizeFromNodeSettings(settings, input.ratio) : computeCustomMediaPixelSize(input.ratio, resolution),
        '$images': images.length ? images : undefined, '$firstImage': images[0], '$lastImage': images.length ? images[images.length - 1] : undefined,
        '$videos': videos.length ? videos : undefined, '$audios': audios.length ? audios : undefined,
        '$firstVideo': videos[0], '$firstAudio': audios[0],
        '$imageParts': imageParts ? images.map((image) => {
            const match = typeof image === 'string' && /^data:(image\/[\w.+-]+);base64,([\s\S]+)$/.exec(image);
            if (!match) throw new Error('无法读取参考图的 Base64 图片数据');
            return { inlineData: { mimeType: match[1], data: match[2] } };
        }) : undefined,
        '$mask': input.mask ? await convert(input.mask) : undefined };
    const mapped = mapCustomMediaBody(protocol.body, values) as Record<string, unknown>;
    for (const path of protocol.requiredFields || []) {
        const value = path.split('.').reduce<any>((object, key) => object?.[key], mapped);
        if (value === undefined || value === null || value === '' || (Array.isArray(value) && !value.length)) throw new Error(`请补充必填参数 ${path}`);
    }
    for (const [path, options] of Object.entries(protocol.valueOptions || {})) {
        const keys = path.split('.'); const key = keys.pop()!;
        const parent = keys.reduce<any>((value, part) => value?.[part], mapped);
        if (!parent || parent[key] === undefined) continue;
        const exact = options.find((v) => v === parent[key]);
        const token = keys.reduce<any>((value, part) => value?.[part], protocol.body)?.[key];
        const durationOption = token === '$duration' || token === '$durationText'
            ? options.find((v) => String(v).toLowerCase() === input.duration?.trim().toLowerCase()) : undefined;
        const canonical = exact ?? durationOption ?? options.find((v) => String(v).toLowerCase() === String(parent[key]).toLowerCase());
        if (canonical === undefined) throw new Error(`参数 ${path} 不支持 ${String(parent[key])}，请选择：${options.join('、')}`);
        parent[key] = canonical;
    }
    let payload: FormData | Record<string, unknown> = mapped;
    if (protocol.format === 'multipart') {
        const form = new FormData();
        const containsBlob = (value: unknown): boolean => value instanceof Blob || Boolean(value && typeof value === 'object' && Object.values(value).some(containsBlob));
        for (const [key, value] of Object.entries(mapped)) {
            const items = Array.isArray(value) ? value : [value];
            for (const item of items) {
                if (item instanceof Blob) { if (!item.size) throw new Error('参考图文件为空'); form.append(key, item, `reference.${item.type === 'image/jpeg' ? 'jpg' : 'png'}`); }
                else {
                    if (containsBlob(item)) throw new Error('文件表单的参考图须绑定到顶层字段，不能放在嵌套 JSON 中');
                    form.append(key, typeof item === 'object' ? JSON.stringify(item) : String(item));
                }
            }
        }
        payload = form;
    }
    return { endpoint: customMediaUrl(input.baseUrl, protocol.path, undefined, input.modelName), payload, useMultipart: protocol.format === 'multipart',
        ...(fallback ? { customRouteFallback: fallback } : {}) };
}
