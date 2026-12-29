import type { ApiConfig } from '../config/api.types';

// https://replicate.com/kwaivgi/kling-v4.5-preview
const replicateModel = 'kwaivgi/kling-v4.5-preview';
export const KLING_45_REPLICATE = {
    id: `replicate:${replicateModel}`, provider: 'Kling 4.5 Preview · Replicate', modelName: replicateModel,
    type: 'Video', key: '', url: 'https://api.replicate.com', followGlobalBaseUrl: false, requestMode: 'async',
    ratios: ['16:9', '9:16', '1:1', '21:9'], resolutions: ['480p', '1080p'],
    durations: Array.from({ length: 43 }, (_, i) => `${i + 3}s`),
    customProtocol: {
        version: 1, path: `/v1/models/${replicateModel}/predictions`, format: 'json', auth: 'bearer', referenceMode: 'url',
        body: { input: { prompt: '$prompt', duration: '$duration', resolution: '$resolution', aspect_ratio: '$ratio',
            start_image: '$firstImage', end_image: '$lastImage' } },
        requiredFields: ['input.prompt'], resultPaths: ['output'], errorPath: 'error',
        poll: { path: '/v1/predictions/{id}', method: 'GET', taskIdPath: 'id', statusPath: 'status',
            successValues: ['succeeded'], failureValues: ['failed', 'canceled', 'aborted'] },
    },
} satisfies ApiConfig;

export function isReplicateModel(model?: string | null): boolean {
    return model === KLING_45_REPLICATE.id;
}

export async function uploadReplicateFrame(blob: Blob, apiKey: string, fetcher: (url: string, init: RequestInit) => Promise<Response>) {
    if (!blob.size || blob.size > 30 * 1024 * 1024) throw new Error('请检查首尾帧图片，单张图片不能为空或超过 30 MB');
    const form = new FormData();
    const extension = blob.type.split('/')[1]?.replace('jpeg', 'jpg') || 'png';
    form.append('content', blob, `frame.${extension}`);
    const response = await fetcher(`${KLING_45_REPLICATE.url}/v1/files`, {
        method: 'POST', headers: { Authorization: `Bearer ${apiKey}` }, body: form,
    });
    const file = await response.json().catch(() => null);
    const url = file?.urls?.get;
    if (!response.ok || typeof url !== 'string' || !url.startsWith('https://')) {
        throw new Error(`Replicate 图片上传失败（HTTP ${response.status}）${file?.detail || ''}`);
    }
    return url;
}
