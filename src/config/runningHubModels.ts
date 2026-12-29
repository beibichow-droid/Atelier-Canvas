import type { ApiConfig } from './api.types';
import type { CustomMediaProtocol } from './customMediaProtocol';
import catalog from './runningHubModelCatalog.json';
import { KLING_45_RUNNINGHUB_ID } from '../utils/kling45Fal';
import { RUNNINGHUB_BASE_URL_AI, isRunningHubModel } from '../utils/runningHubApi';

/** 由 scripts/runninghub/build-rh-models.mjs 从 RunningHub 标准模型 API 文档生成。 */
export type RunningHubMode = 't2i' | 'i2i' | 't2v' | 'i2v' | 'frames' | 'ref' | 'other';
export type RunningHubEndpoint = {
    mode: RunningHubMode; doc: string; title: string; path: string; body: Record<string, unknown>;
    valueOptions?: Record<string, (string | number)[]>; valueDefaults?: Record<string, string | number>;
    requiredFields?: string[]; sizes?: string[]; maxImages?: number;
};
export type RunningHubModel = {
    id: string; label: string; variant: string; type: 'Image' | 'Video' | '3D' | 'Speech' | 'Music'; brand: string;
    /** 放大 / 增强 / 分层：在对应功能面板使用，不进绘画、视频模型列表 */
    tool?: 'imageUpscale' | 'videoUpscale' | 'layer';
    ratios?: string[]; resolutions?: string[]; durations?: string[]; qualities?: string[];
    endpoints: RunningHubEndpoint[];
};

export const RUNNINGHUB_MODELS = catalog as RunningHubModel[];
const models = new Map(RUNNINGHUB_MODELS.map(model => [model.id, model]));
export const getRunningHubModel = (id?: string | null): RunningHubModel | undefined => models.get(id || '');
/** id 为文档编号，Logo / 厂商分组改用原始模型名（如 nano-banana-pro/edit-official-stable）。 */
export const getRunningHubToolModel = (id?: string | null) => models.get(id || '')?.tool;
export const listRunningHubTools = (tool: NonNullable<RunningHubModel['tool']>) => RUNNINGHUB_MODELS.filter(model => model.tool === tool);
export const resolveRunningHubBrandText = (id: string): string => models.get(id)?.brand || id;
const configs = new Map<string, ApiConfig>();
export const getRunningHubConfig = (id?: string | null): ApiConfig | undefined => configs.get(id || '');

const POLL: CustomMediaProtocol['poll'] = {
    path: '/openapi/v2/query', method: 'POST', body: { taskId: '$taskId' }, taskIdPath: 'taskId', statusPath: 'status',
    successValues: ['SUCCESS'], failureValues: ['FAILED', 'CANCEL', 'CANCELED', 'CANCELLED'],
};
function endpointProtocol(endpoint: Pick<RunningHubEndpoint, 'path' | 'body' | 'requiredFields'>): CustomMediaProtocol {
    return { version: 1, path: endpoint.path, format: 'json', auth: 'bearer', referenceMode: 'url', body: endpoint.body,
        resultPaths: ['results.*.url'], errorPath: 'errorMessage', poll: POLL,
        // 插件流字段名含 "##"，不符合字段路径校验，交由服务端校验
        ...(endpoint.requiredFields?.some(field => /^[\w.-]+$/.test(field))
            ? { requiredFields: endpoint.requiredFields.filter(field => /^[\w.-]+$/.test(field)) } : {}) };
}

/** 画布控件（首帧 / 首尾帧 / 参考、声音开关）按全部端点的字段合并判断；实际发送时再选端点。 */
function combinedProtocol(model: RunningHubModel): CustomMediaProtocol {
    const body: Record<string, unknown> = {};
    for (const endpoint of model.endpoints) for (const [key, value] of Object.entries(endpoint.body)) {
        const slot = Object.hasOwn(body, key) && body[key] !== value ? `${key}__${endpoint.mode}` : key;
        body[slot] = value;
    }
    return endpointProtocol({ path: model.endpoints[0].path, body });
}

export function createRunningHubConfigs(): ApiConfig[] {
    return RUNNINGHUB_MODELS.map(model => {
        const config: ApiConfig = {
            id: model.id, provider: `${model.label}${model.variant ? ` ${model.variant}` : ''} · RH`, modelName: model.id,
            type: model.type, key: '', url: RUNNINGHUB_BASE_URL_AI, followGlobalBaseUrl: false,
            customProtocol: combinedProtocol(model),
            ...(model.type === 'Speech' || model.type === 'Music' ? {} : {
                ratios: model.ratios?.length ? model.ratios : ['16:9', '9:16', '1:1', '4:3', '3:4'],
                resolutions: model.resolutions?.length ? model.resolutions : model.type === 'Video' ? ['720p'] : ['1K'],
            }),
            durations: model.durations || [], qualities: model.qualities || [],
        };
        configs.set(config.id, config);
        return config;
    });
}

const unit = (value: string) => value.trim().replace(/^(-?\d+(?:\.\d+)?)s$/i, '$1');
const SIZE = /^(\d{3,5})\s*[x*×]\s*(\d{3,5})$/;
function pickSize(sizes: string[], ratio: string, resolution: string): string | undefined {
    const [rw, rh] = ratio.split(':').map(Number);
    const tier = /4k/i.test(resolution) ? 2160 : /2k/i.test(resolution) ? 1440 : parseInt(resolution, 10) || 720;
    const scored = sizes.flatMap(size => {
        const match = size.match(SIZE);
        if (!match) return [];
        const w = Number(match[1]), h = Number(match[2]);
        const ratioGap = rw > 0 && rh > 0 ? Math.abs(Math.log(w / h / (rw / rh))) : 0;
        return [{ size, score: ratioGap * 10 + Math.abs(Math.min(w, h) - tier) / 1000 }];
    });
    return scored.sort((a, b) => a.score - b.score)[0]?.size;
}

/**
 * 按画布输入选择端点，并把比例 / 分辨率 / 时长转为该端点接受的值；
 * 合并模型的选项是各端点的并集，选中值不受当前端点支持时回落到该端点默认值，不报错。
 */
export function routeRunningHubRequest(modelId: string, input: {
    images: number; videos: number; audios: number; mode?: string; ratio: string; resolution: string; duration?: string;
    draftId?: string; endOnly?: boolean;
}): { protocol: CustomMediaProtocol; endpoint: RunningHubEndpoint } {
    const model = getRunningHubModel(modelId);
    if (!model) throw new Error('未知的 RunningHub 模型');
    if (modelId === KLING_45_RUNNINGHUB_ID && input.draftId) {
        const endpoint = model.endpoints.find(e => e.mode === 'other')!;
        return { endpoint, protocol: endpointProtocol({ ...endpoint, body: { taskId: input.draftId } }) };
    }
    const tokens = (endpoint: RunningHubEndpoint) => JSON.stringify(endpoint.body);
    // 按画布选择排出模式优先级，再取第一个能接收全部已连接素材的端点
    // 3D 与图片同样只有文生 / 图生两种端点
    const order: RunningHubMode[] = model.type !== 'Video'
        ? input.images ? ['i2i', 'other', 't2i'] : ['t2i', 'i2i', 'other']
        : input.mode === 'reference' || input.videos ? ['ref', 'other', 'i2v', 'frames', 't2v']
            : input.mode === 'frames' || (!input.mode && input.images >= 2 && !model.endpoints.some(e => e.mode === 'ref')) ? ['frames', 'i2v', 'ref', 'other', 't2v']
                : input.images ? ['i2v', 'frames', 'ref', 'other', 't2v'] : ['t2v', 'i2v', 'frames', 'ref', 'other'];
    const candidates = order.flatMap(mode => model.endpoints.filter(endpoint => endpoint.mode === mode));
    const accepts = (endpoint: RunningHubEndpoint) => {
        const body = tokens(endpoint);
        return (!input.images || /"\$(images|firstImage|lastImage)"/.test(body)) && (!input.videos || /"\$(videos|firstVideo)"/.test(body))
            && (!input.audios || /"\$(audios|firstAudio)"/.test(body));
    };
    const endpoint = candidates.find(accepts) || candidates[0] || model.endpoints[0];
    const body = tokens(endpoint);
    if (input.images && !/"\$(images|firstImage|lastImage)"/.test(body)) throw new Error('当前 RunningHub 模型不支持参考图，请断开参考图或换用其它模型');
    if (input.videos && !/"\$(videos|firstVideo)"/.test(body)) throw new Error('当前 RunningHub 模型不支持参考视频');
    if (input.audios && !/"\$(audios|firstAudio)"/.test(body)) throw new Error('当前 RunningHub 模型不支持参考音频');
    if (endpoint.mode === 'frames' && input.images < 2) throw new Error('首尾帧模式需要连接首帧和尾帧两张图片');

    const resolved: Record<string, unknown> = {};
    const options = endpoint.valueOptions || {};
    const defaults = endpoint.valueDefaults || {};
    const match = (key: string, value: string | undefined) => {
        const list = options[key];
        if (value === undefined || value === '') return defaults[key];
        if (!list) return value;
        return list.find(option => String(option).toLowerCase() === value.toLowerCase()) ?? defaults[key];
    };
    for (const [key, token] of Object.entries(endpoint.body)) {
        let value: unknown = token;
        if (token === '$ratio') value = match(key, input.ratio === 'Auto' ? undefined : input.ratio);
        else if (token === '$resolution') value = match(key, input.resolution);
        else if (token === '$durationText') value = match(key, input.duration && unit(input.duration));
        else if (token === '$duration') {
            const number = Number(input.duration && unit(input.duration));
            const list = options[key];
            value = Number.isFinite(number) && number > 0 && (!list || list.map(Number).includes(number)) ? number : defaults[key];
        } else if (token === '$quality') value = options[key] ? '$quality' : token;
        else if (token === '$size') value = pickSize(endpoint.sizes || [], input.ratio, input.resolution) ?? defaults[key];
        else if (token === '$lastImage' && endpoint.mode !== 'frames' && (input.images < 2 || input.mode === 'first')) value = undefined;
        if (value !== undefined) resolved[key] = value;
    }
    if (modelId === KLING_45_RUNNINGHUB_ID) {
        if (input.duration === '自适应') delete resolved.duration;
        if (input.endOnly) {
            delete resolved.firstImageUrl;
            resolved.lastImageUrl = '$firstImage';
        }
    }
    const valueOptions = Object.fromEntries(Object.entries(options).filter(([key]) => resolved[key] === '$quality'));
    return { endpoint, protocol: { ...endpointProtocol({ ...endpoint, body: resolved }),
        ...(Object.keys(valueOptions).length ? { valueOptions } : {}) } };
}

export { isRunningHubModel };
