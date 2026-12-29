import { expect, it, vi } from 'vitest';
import { customMediaPollRequest, normalizeCustomMediaResponse } from '../customMediaProtocol';
import { buildMetasoImageRequest, METASO_IMAGE_MODEL_ID, METASO_IMAGE_PROTOCOL } from '../metasoImage';
import { prepareGenModelSelection } from '../../components/nodes/genImageVideo/prepareGenModelSelection';
import { getRatiosForModel, getResolutionsForModel } from '../api.constants';

const input = { baseUrl: 'https://metaso.cn/api/minimax/', prompt: '纸船', ratio: '9:16', resolution: '4K', refImages: [] as string[] };

it('builds text and reference jobs with the selected dimensions and reference order', async () => {
    const resolve = vi.fn(async (url: string) => url === 'blob:local' ? 'mm_file://local' : url);
    const text = await buildMetasoImageRequest(input, resolve);
    expect(text.endpoint).toBe('https://metaso.cn/api/minimax/v2/image_generation');
    expect(text.payload).toEqual({ model: 'MiniMax-H3-Image', prompt: '纸船', size: '3072x5472', enhance_prompt: true });
    const dataUri = 'data:image/png;base64,aGVsbG8=';
    const edited = await buildMetasoImageRequest({ ...input, prompt: '保留@图片1，参考@2和图片3', ratio: '3:1', resolution: '1K',
        refImages: ['https://example.org/ref.png', 'blob:local', dataUri], promptExtend: false }, resolve);
    expect(edited.payload).toEqual({ model: 'MiniMax-H3-Image', prompt: '保留<Picture 1>，参考<Picture 2>和<Picture 3>', size: '1728x576',
        enhance_prompt: false, images: [{ image_url: 'https://example.org/ref.png' }, { image_url: 'mm_file://local' }, { image_url: dataUri }] });
});

it('rejects invalid input before transferring references', async () => {
    const resolve = vi.fn();
    for (const prompt of ['   ', '字'.repeat(2001)]) {
        await expect(buildMetasoImageRequest({ ...input, prompt, refImages: ['blob:local'] }, resolve)).rejects.toThrow('2000');
    }
    await expect(buildMetasoImageRequest({ ...input, refImages: ['1', '2', '3', '4'] }, resolve)).rejects.toThrow('3 张');
    expect(resolve).not.toHaveBeenCalled();
});

it('offers the documented sizes and defaults when switching from an incompatible model', () => {
    expect(getRatiosForModel(METASO_IMAGE_MODEL_ID)).toHaveLength(10);
    expect(getResolutionsForModel(METASO_IMAGE_MODEL_ID)).toEqual(['2K', '1K', '4K']);
    expect(prepareGenModelSelection('gen-image', { ratio: 'Auto', resolution: 'HD' }, METASO_IMAGE_MODEL_ID))
        .toMatchObject({ ratio: '16:9', resolution: '2K', promptExtend: true });
});

it('uses the image query endpoint and returns the signed result or provider failure to the canvas', () => {
    const protocol = METASO_IMAGE_PROTOCOL;
    expect(normalizeCustomMediaResponse({ task_id: 'job-1' }, protocol).task_id).toBe('job-1');
    const request = customMediaPollRequest(protocol, input.baseUrl, 'fixture-key', 'job-1');
    expect(request.url).toBe('https://metaso.cn/api/minimax/v2/query/image_generation/job-1');
    expect(request.options).toMatchObject({ method: 'GET', headers: { Authorization: 'Bearer fixture-key' } });
    const url = 'https://files.example.org/content?signature=fixture';
    for (const status of ['queued', 'running']) {
        expect(normalizeCustomMediaResponse({ task: { status } }, protocol, true).status).toBe('PROCESSING');
    }
    expect(normalizeCustomMediaResponse({ task: { status: 'succeeded', content: { url } } }, protocol, true))
        .toEqual({ status: 'SUCCESS', data: [{ url }] });
    expect(normalizeCustomMediaResponse({ task: { status: 'failed', error_message: '图片格式无效' } }, protocol, true))
        .toEqual({ status: 'FAILED', error: { message: '图片格式无效' } });
});
