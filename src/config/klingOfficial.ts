import type { ApiConfig } from './api.types';
import type { CustomMediaProtocol } from './customMediaProtocol';
import { KLING_45_COMFLY_ID, KLING_45_FAL } from '../utils/kling45Fal';

// Official API schemas checked 2026-10-28 (API limits take precedence over the web app).
// https://kling.ai/document-api/api/video/4-0/video-omni
// https://kling.ai/document-api/api/video/3-0-omni/text-to-video
// https://kling.ai/document-api/api/image/3-0-omni/image-omni
export const KLING_OFFICIAL_BASE_URL = 'https://api-beijing.klingai.com';
type KlingKind = 'video' | 'omni' | 'motion' | 'image' | 'imageOmni';
export type KlingOfficialModel = ApiConfig & {
    klingKind: KlingKind;
    frames: boolean;
    nativeAudio?: boolean;
    multiShot?: boolean;
    /** 中转网关：请求体与官方一致，只换域名并加路径前缀（Comfly 为 /kling）。 */
    gateway?: 'comfly';
    pathPrefix?: string;
};
const ratios = ['Auto', '16:9', '9:16', '1:1'];
const imageRatios = [...ratios, '4:3', '3:4', '3:2', '2:3', '21:9'];
const seconds = (max: number) => Array.from({ length: max - 2 }, (_, i) => `${i + 3}s`);

function protocol(path: string, image = false, prefix = ''): CustomMediaProtocol {
    return {
        version: 1, path: `${prefix}${path}`, format: 'json', body: { prompt: '$prompt' }, referenceMode: 'url', auth: 'bearer',
        resultPaths: [image ? 'data.task_result.images.*.url' : 'data.0.outputs.*.url'],
        errorPath: image ? 'data.task_status_msg' : 'data.0.message',
        poll: {
            path: `${prefix}${image ? `${path}/{id}` : '/tasks?task_ids={id}'}`, method: 'GET',
            taskIdPath: image ? 'data.task_id' : 'data.id',
            statusPath: image ? 'data.task_status' : 'data.0.status',
            successValues: image ? ['succeed'] : ['succeeded'], failureValues: ['failed'],
        },
    };
}

const definitions: Array<{
    id: string; label: string; model: string; kind: KlingKind; resolutions: string[];
    durations?: string[]; frames?: boolean; nativeAudio?: boolean; multiShot?: boolean;
}> = [
    { id: 'kling-4.0-official', label: 'Kling 4.0', model: 'kling-4.0', kind: 'omni', resolutions: ['720p', '1080p'], durations: seconds(30), frames: true },
    { id: 'kling-4.0-flash-official', label: 'Kling 4.0 Flash', model: 'kling-4.0-flash', kind: 'omni', resolutions: ['720p'], durations: seconds(20) },
    { id: 'kling-3.0-official', label: 'Kling 3.0', model: 'kling-3.0', kind: 'video', resolutions: ['720p', '1080p', '4K'], durations: seconds(15), frames: true, nativeAudio: true, multiShot: true },
    { id: 'kling-3.0-omni-official', label: 'Kling 3.0 Omni', model: 'kling-3.0-omni', kind: 'omni', resolutions: ['720p', '1080p', '4K'], durations: seconds(15), frames: true, nativeAudio: true, multiShot: true },
    { id: 'kling-3.0-turbo-official', label: 'Kling 3.0 Turbo', model: 'kling-3.0-turbo', kind: 'video', resolutions: ['720p', '1080p'], durations: seconds(15), frames: true },
    { id: 'kling-2.6-official', label: 'Kling 2.6', model: 'kling-2.6', kind: 'video', resolutions: ['720p', '1080p'], durations: ['5s', '10s'], frames: true, nativeAudio: true },
    { id: 'kling-2.5-turbo-official', label: 'Kling 2.5 Turbo', model: 'kling-2.5-turbo', kind: 'video', resolutions: ['720p', '1080p'], durations: ['5s', '10s'], frames: true },
    { id: 'kling-video-o1-official', label: 'Kling O1', model: 'kling-o1', kind: 'omni', resolutions: ['720p', '1080p'], durations: seconds(10), frames: true },
    { id: 'kling-3.0-motion-official', label: 'Kling 3.0 动作控制', model: 'kling-3.0', kind: 'motion', resolutions: ['720p', '1080p'] },
    { id: 'kling-2.6-motion-official', label: 'Kling 2.6 动作控制', model: 'kling-2.6', kind: 'motion', resolutions: ['720p', '1080p'] },
    { id: 'kling-image-3.0-omni-official', label: 'Kling Image 3.0 Omni', model: 'kling-v3-omni', kind: 'imageOmni', resolutions: ['1K', '2K', '4K'] },
    { id: 'kling-image-o1-official', label: 'Kling Image O1', model: 'kling-image-o1', kind: 'imageOmni', resolutions: ['1K', '2K'] },
    { id: 'kling-image-3.0-official', label: 'Kling Image 3.0', model: 'kling-v3', kind: 'image', resolutions: ['1K', '2K'] },
    { id: 'kling-image-2.1-official', label: 'Kling Image 2.1', model: 'kling-v2-1', kind: 'image', resolutions: ['1K', '2K'] },
];

export const KLING_OFFICIAL_CONFIGS: KlingOfficialModel[] = definitions.map(d => {
    const image = d.kind === 'image' || d.kind === 'imageOmni';
    const path = image ? `/v1/images/${d.kind === 'imageOmni' ? 'omni-image' : 'generations'}`
        : `/${d.kind === 'motion' ? 'motion-control' : d.kind === 'omni' ? 'omni-video' : 'text-to-video'}/${d.model}`;
    return {
        id: d.id, provider: `${d.label} 官`, modelName: d.model, type: image ? 'Image' : 'Video',
        key: '', url: KLING_OFFICIAL_BASE_URL, followGlobalBaseUrl: false, requestMode: 'async',
        klingKind: d.kind, frames: !!d.frames, nativeAudio: d.nativeAudio, multiShot: d.multiShot,
        ratios: image ? d.kind === 'image' ? imageRatios.filter(r => r !== 'Auto') : imageRatios : d.kind === 'motion' ? [] : d.model.startsWith('kling-4.') ? [...ratios, '21:9'] : ratios,
        resolutions: d.resolutions, durations: d.durations || [], customProtocol: protocol(path, image),
    };
});

// Comfly / T8Star 可灵 4.0 / 4.0 Flash / 4.5 Preview：
// https://ai.comfly.org/cn/models/detail?key=kling-video-4.0(-flash)
// https://ai.comfly.org/cn/models/detail?key=kling-4.5-preview
// https://kling.ai/document-api/api/video/4-5-preview/text-to-video
// 参数对齐官方，跟随当前共享网关域名并加 /kling 前缀，任务查询走 /kling/tasks?task_ids=。
export const KLING_COMFLY_BASE_URL = 'https://ai.comfly.org';
export const KLING_45_COMFLY_MODEL = 'kling-4.5-preview';
const KLING_45_COMFLY_CONFIG: KlingOfficialModel = {
    id: KLING_45_COMFLY_ID,
    provider: 'Kling 4.5 Preview - Comfly',
    modelName: KLING_45_COMFLY_MODEL,
    type: 'Video',
    key: '',
    url: KLING_COMFLY_BASE_URL,
    requestMode: 'async',
    klingKind: 'video',
    frames: true,
    gateway: 'comfly',
    pathPrefix: '/kling',
    ratios: [...KLING_45_FAL.ratios],
    resolutions: [...KLING_45_FAL.resolutions],
    durations: [...KLING_45_FAL.durations],
    customProtocol: protocol(`/text-to-video/${KLING_45_COMFLY_MODEL}`, false, '/kling'),
};
export const KLING_COMFLY_CONFIGS: KlingOfficialModel[] = [
    KLING_45_COMFLY_CONFIG,
    ...KLING_OFFICIAL_CONFIGS
        .filter(c => c.id === 'kling-4.0-official' || c.id === 'kling-4.0-flash-official')
        .map(({ followGlobalBaseUrl: _followGlobalBaseUrl, ...c }) => ({
            ...c, id: c.id.replace(/-official$/, '-comfly'), provider: c.provider.replace(/ 官$/, ' - Comfly'),
            url: KLING_COMFLY_BASE_URL, gateway: 'comfly' as const, pathPrefix: '/kling',
            customProtocol: protocol(c.customProtocol!.path, false, '/kling'),
        })),
];

export const getKlingOfficialModel = (id: string | undefined | null) =>
    KLING_OFFICIAL_CONFIGS.find(c => c.id === id) || KLING_COMFLY_CONFIGS.find(c => c.id === id);
export const isKlingOfficialModel = (id: string | undefined | null) => !!getKlingOfficialModel(id);
/** 只认可灵官方直连（不含 Comfly 等中转），用于官方 Key / 地址 / 鉴权测试。 */
export const isKlingNativeOfficialModel = (id: string | undefined | null) => KLING_OFFICIAL_CONFIGS.some(c => c.id === id);
export const isKlingComflyModel = (id: string | undefined | null) => KLING_COMFLY_CONFIGS.some(c => c.id === id);
export function normalizeKlingOfficialBaseUrl(url: string): string {
    return (url.trim() || KLING_OFFICIAL_BASE_URL).replace(/\/+$/, '').replace(/\/v1$/, '');
}

export function klingOfficialModeOptions(id: string): Array<{ value: string; label: string }> {
    const model = getKlingOfficialModel(id);
    if (!model || model.type !== 'Video' || model.klingKind === 'motion') return [];
    return [{ value: 't2v', label: '常规生产' }, ...(model.frames ? [{ value: 'frames', label: '首尾帧' }] : []),
        ...(model.klingKind === 'omni' ? [{ value: 'r2v', label: '参考生视频' }, { value: 'edit', label: '视频编辑' }] : [])];
}

export function resolveKlingOfficialMode(id: string, settings: Record<string, unknown>): string {
    const mode = settings.veoFramesMode ? 'frames' : String(settings.klingV4FalWorkflowMode || 't2v');
    return klingOfficialModeOptions(id).some(o => o.value === mode) ? mode : 't2v';
}
