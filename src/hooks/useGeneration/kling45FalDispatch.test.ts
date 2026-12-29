import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useGeneration } from './useGeneration';
import { useApiTesting } from '../useApiTesting';
import { fetchWithTauriProxy } from '../../utils/tauriProxy';
import type { CanvasNode, HistoryItem } from '../../types';
import { KLING_45_REPLICATE } from '../../utils/replicate';
import { KLING_45_COMFLY_ID as comfly45, KLING_45_FAL, KLING_45_RUNWARE_ID as runware, KLING_45_RUNNINGHUB_ID as rh } from '../../utils/kling45Fal';
import { buildRunwareMediaTask } from '../../utils/runwareMedia';
import { DEFAULT_API_CONFIGS } from '../../config/api.constants';
import { getRunwareModel, runwareSchemaError } from '../../config/runwareModels';

vi.mock('../../utils/tauriProxy', () => ({ fetchWithTauriProxy: vi.fn(), canFetchJsonWithNativeProxy: () => false }));
vi.mock('../../utils/nodeApiKeyResolver', () => ({ resolveNodeApiKey: () => 'fixture' }));
vi.mock('../../app/generation/generationCanvasEffects', async original => ({
    ...await original<typeof import('../../app/generation/generationCanvasEffects')>(), setGenerationNodeVisual: vi.fn(),
}));

const request = vi.mocked(fetchWithTauriProxy);
beforeEach(() => {
    vi.stubGlobal('alert', vi.fn());
    vi.stubGlobal('window', { setTimeout, dispatchEvent: vi.fn(), location: { hostname: 'localhost', protocol: 'http:' } });
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => setTimeout(cb, 0));
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('Unexpected request')));
    request.mockReset().mockRejectedValue(new Error('connection lost'));
});
afterEach(() => vi.unstubAllGlobals());

async function dispatch(prompt: string, settings: CanvasNode['settings'], images: string[] = [], endOnly = false) {
    const node = { id: 'target', type: 'gen-video', prompt, settings: { model: KLING_45_FAL.id, ...settings } } as CanvasNode;
    let history: HistoryItem[] = [];
    let nodes = [node];
    let generate!: ReturnType<typeof useGeneration>['generate'];
    function Host() {
        generate = useGeneration({
            apiConfigs: [DEFAULT_API_CONFIGS.find(c => c.id === node.settings!.model)!],
            globalApiKey: 'fixture', connections: [], nodes: [node], nodesMap: new Map([[node.id, node]]),
            canvasBackground: false, updateNode: vi.fn(),
            setNodes: next => { nodes = typeof next === 'function' ? next(nodes) : next; },
            setHistory: next => { history = typeof next === 'function' ? next(history) : next; },
            generateId: () => crypto.randomUUID(), getConnectedInputImages: () => images,
            getConnectedImageForInput: (_, port) => endOnly && port === 'veo_end' ? images[0] : null,
        }).generate;
        return null;
    }
    renderToStaticMarkup(createElement(Host));
    await generate(node);
    return { current: () => nodes[0], get history() { return history; } };
}

it('stores the returned draft and task separately on completion', async () => {
    request.mockResolvedValueOnce(Response.json({ request_id: 'job' }))
        .mockResolvedValueOnce(Response.json({ status: 'COMPLETED' }))
        .mockResolvedValueOnce(Response.json({ draft_id: 'draft', draft_expires_at: 2700000000000, video: { url: 'https://cdn.invalid/result.mp4' } }));
    const { history, current } = await dispatch('小溪', { resolution: '480p' });
    const kling45FalDraft = { id: 'draft', expiresAt: 2700000000000 };
    expect(history[0]).toMatchObject({ status: 'completed', remoteTaskId: 'job', kling45FalDraft, falModelPath: 'kling/v4.5-preview/text-to-video' });
    await vi.waitFor(() => expect(current().settings?.kling45FalDraft).toEqual(kling45FalDraft));
});

it('rejects empty text generation before submitting a billable request', async () => {
    const { history } = await dispatch('', {});
    expect(request).not.toHaveBeenCalled();
    expect(history[0]).toMatchObject({ status: 'failed', errorMsg: expect.stringContaining('提示词') });
});

it.each([
    ['text-to-video', '河边', { resolution: '480p', duration: '45s' }, [], { prompt: '河边', resolution: '480p', duration: 45, aspect_ratio: '16:9' }],
    ['image-to-video', '', {}, ['https://image.invalid/frame.jpg'], { start_image_url: 'https://image.invalid/frame.jpg', resolution: '1080p', duration: 10 }],
    ['draft-to-video', '', { kling45FalDraftMode: true, kling45FalDraft: { id: 'draft' } }, [], { draft_id: 'draft' }],
] as const)('submits %s once even if the connection drops', async (mode, prompt, settings, images, payload) => {
    await dispatch(prompt, settings, [...images]);
    expect(request).toHaveBeenCalledTimes(1);
    const [url, init] = request.mock.calls[0];
    expect(url).toBe('https://ai.comfly.org/fal/kling/v4.5-preview/' + mode);
    expect(JSON.parse(String(init?.body))).toEqual(payload);
});

const rhApi = 'https://www.runninghub.ai/openapi/v2';
const rwApi = 'https://api.runware.ai/v1';
it('preserves both Runware sizes for every ratio and sends only resolution on Auto', async () => {
    const model = getRunwareModel(runware)!;
    const assets = { getBlob: vi.fn(), toDataUrl: vi.fn(), toRemoteUrl: vi.fn() };
    for (const resolution of KLING_45_FAL.resolutions) {
        for (const ratio of KLING_45_FAL.ratios) {
            const task = await buildRunwareMediaTask({ modelName: model.air, prompt: '河面', ratio, resolution,
                duration: '3s', refImages: [] }, assets);
            expect(runwareSchemaError(model.request, task)).toBeUndefined();
            if (ratio === 'Auto') {
                expect(task.resolution).toBe(resolution);
                expect(task).not.toHaveProperty('width');
            } else {
                const [w, h] = ratio.split(':').map(Number);
                const width = Number(task.width), height = Number(task.height);
                expect(Math.abs(width / height - w / h)).toBeLessThan(0.04);
                expect(Math.max(width, height) < 1000).toBe(resolution === '480p');
            }
        }
    }
});

const first = 'https://image.invalid/first.jpg';
const last = 'https://image.invalid/last.jpg';
const video = 'https://cdn.invalid/out.mp4';

it.each([
    [runware, rwApi, { task_id: 'job', status: 'processing' },
        { status: 'success', data: [{ videoURL: video, outputs: { draftId: 'rw-draft' } }] }, 'rw-draft'],
    [rh, rhApi + '/query', { taskId: 'job', status: 'RUNNING' },
        { status: 'SUCCESS', results: [{ url: video }] }, 'job'],
] as const)('polls and stores the correct 480p identifier for %s', async (model, poll, receipt, result, id) => {
    request.mockResolvedValueOnce(Response.json(receipt)).mockResolvedValueOnce(Response.json(result));
    const draft = await dispatch('湖水', { model, resolution: '480p', duration: '45s', ratio: '4:3' });
    await vi.waitFor(() => expect(draft.current().settings?.kling45FalDraft).toEqual({ model, id }), { timeout: 2200 });
    expect(request.mock.calls[1][0]).toEqual(poll);
    expect(draft.history[0]).toMatchObject({ status: 'completed', remoteTaskId: 'job', kling45FalDraft: { model, id } });
    const body = JSON.parse(String(request.mock.calls[0][1]?.body));
    if (model === runware) {
        expect(body).toMatchObject({ model: 'klingai:kling-video@4.5-preview', width: 720, height: 544, duration: 45 });
        expect(body).not.toHaveProperty('resolution');
        expect(runwareSchemaError(getRunwareModel(model)!.request, body)).toBeUndefined();
    } else {
        expect(request.mock.calls[0][0]).toBe(rhApi + '/kling-v4.5-preview/text-to-video');
        expect(body).toEqual({ prompt: '湖水', resolution: '480p', duration: '45', aspectRatio: '4:3' });
    }
    request.mockClear();
    await dispatch('', { ...draft.current().settings, kling45FalDraftMode: true }, [video]);
    expect(request).toHaveBeenCalledTimes(1);
    const [url, init] = request.mock.calls[0];
    const upscale = JSON.parse(String(init?.body));
    if (model === runware) {
        expect(url).toBe(rwApi);
        expect(upscale).toMatchObject({ inputs: { draftId: id }, resolution: '1080p' });
        expect(runwareSchemaError(getRunwareModel(model)!.request, upscale)).toBeUndefined();
    } else {
        expect(url).toBe(rhApi + '/kling-v4.5-preview/draft-to-video');
        expect(upscale).toEqual({ taskId: id });
    }
});

it.each([runware, rh])('sends two frames with auto duration and no text via %s', async model => {
    await dispatch('', { model, veoFramesMode: true, duration: '自适应' }, [first, last]);
    expect(request).toHaveBeenCalledTimes(1);
    const [url, init] = request.mock.calls[0];
    const body = JSON.parse(String(init?.body));
    if (model === runware) {
        expect(url).toBe(rwApi);
        expect(body).toMatchObject({ inputs: { frameImages: [first, last] }, resolution: '1080p', duration: 'auto' });
        expect(runwareSchemaError(getRunwareModel(model)!.request, body)).toBeUndefined();
    } else {
        expect(url).toBe(rhApi + '/kling-v4.5-preview/image-to-video');
        expect(body).toEqual({ firstImageUrl: first, lastImageUrl: last, resolution: '1080p', prompt: '' });
    }
});

it('uses Runware frame references in the submitted prompt', async () => {
    await dispatch('从@图片1 到@img2', { model: runware }, [first, last]);
    expect(JSON.parse(String(request.mock.calls[0][1]?.body)).positivePrompt).toBe('从<<<image_1>>> 到<<<image_2>>>');
});

it('saves an immediate RunningHub result and only sends an adaptive ratio for text', async () => {
    request.mockResolvedValueOnce(Response.json({ taskId: 'rh-job', status: 'SUCCESS', results: [{ url: video }] }));
    const draft = await dispatch('静湖', { model: rh, ratio: 'Auto', resolution: '480p', duration: '自适应' });
    expect(JSON.parse(String(request.mock.calls[0][1]?.body))).toEqual({ prompt: '静湖', resolution: '480p', aspectRatio: 'adaptive' });
    await vi.waitFor(() => expect(draft.current().settings?.kling45FalDraft).toEqual({ model: rh, id: 'rh-job' }));
    expect(draft.history[0]).toMatchObject({ status: 'completed', remoteTaskId: 'rh-job' });
});

it('only sends an end frame by itself to a provider that accepts it', async () => {
    await dispatch('', { model: runware, veoFramesMode: true }, [last], true);
    expect(request).not.toHaveBeenCalled();
    await dispatch('', { model: rh, veoFramesMode: true }, [last], true);
    expect(JSON.parse(String(request.mock.calls[0][1]?.body))).toEqual({ prompt: '', lastImageUrl: last, resolution: '1080p', duration: '10' });
});

it('refuses a saved Fal draft on a different channel', async () => {
    const { history } = await dispatch('', { model: rh, kling45FalDraftMode: true, kling45FalDraft: { id: 'fal' } });
    expect(request).not.toHaveBeenCalled();
    expect(history[0].errorMsg).toContain('同一渠道');
});

const replicate = KLING_45_REPLICATE.id;
const predictions = 'https://api.replicate.com/v1/models/kwaivgi/kling-v4.5-preview/predictions';

it('checks Replicate credentials using a read-only model lookup', async () => {
    let api!: ReturnType<typeof useApiTesting>;
    function Host() {
        api = useApiTesting({ apiConfigs: [KLING_45_REPLICATE], globalApiKey: '' });
        return null;
    }
    renderToStaticMarkup(createElement(Host));
    request.mockResolvedValueOnce(Response.json({ name: 'kling-v4.5-preview' }));
    await api.testApiConnection(replicate);
    expect(request).toHaveBeenCalledTimes(1);
    expect(request).toHaveBeenCalledWith('https://api.replicate.com/v1/models/kwaivgi/kling-v4.5-preview',
        { method: 'GET', headers: { Authorization: 'Bearer fixture' } });
    expect(api.apiTestProgress.getSnapshot().apiTestHints[replicate]).toContain('查询成功');
});

it('submits and polls a Replicate prediction and saves its MP4 without a draft handle', async () => {
    request.mockResolvedValueOnce(Response.json({ id: 'rep-job', status: 'starting', output: null }, { status: 201 }))
        .mockResolvedValueOnce(Response.json({ id: 'rep-job', status: 'succeeded', output: video }));
    const job = await dispatch('滑过水面', { model: replicate, ratio: '21:9', duration: '45s', resolution: '480p' });
    await vi.waitFor(() => expect(job.history[0]).toMatchObject({ remoteTaskId: 'rep-job', status: 'completed' }), { timeout: 2200 });
    expect(job.current().settings?.kling45FalDraft).toBeUndefined();
    expect(job.history[0].url).toBe(video);
    const [[url, init], [pollUrl, poll]] = request.mock.calls;
    expect(url).toBe(predictions);
    expect(JSON.parse(String(init?.body))).toEqual({ input: {
        prompt: '滑过水面', duration: 45, resolution: '480p', aspect_ratio: '21:9',
    } });
    expect(pollUrl).toBe('https://api.replicate.com/v1/predictions/rep-job');
    expect(poll?.method).toBe('GET');
    for (const options of [init, poll]) expect(new Headers(options?.headers).get('Authorization')).toBe('Bearer fixture');
});

it.each([
    [[first], { start_image: first }],
    [[first, last], { start_image: first, end_image: last }],
] as const)('maps Replicate frames once and leaves aspect ratio to the image %j', async (frames, expected) => {
    await dispatch('@图片1 抬头', { model: replicate, veoFramesMode: true, duration: '3s', ratio: '9:16' }, [...frames]);
    expect(request).toHaveBeenCalledTimes(1);
    expect(request.mock.calls[0][0]).toBe(predictions);
    expect(JSON.parse(String(request.mock.calls[0][1]?.body))).toEqual({ input: {
        prompt: '@image_1 抬头', duration: 3, resolution: '1080p', ...expected,
    } });
});

it('sends local frames to Replicate Files ahead of the prediction', async () => {
    const uploaded = 'https://api.replicate.com/v1/files/ref';
    request.mockResolvedValueOnce(Response.json({ urls: { get: uploaded } }, { status: 201 }));
    await dispatch('小溪', { model: replicate }, ['data:image/png;base64,iVBORw0KGgo=']);
    expect(request.mock.calls.map(call => call[0])).toEqual(['https://api.replicate.com/v1/files', predictions]);
    const upload = request.mock.calls[0][1]!;
    expect(new Headers(upload.headers).get('Authorization')).toBe('Bearer fixture');
    expect((upload.body as FormData).get('content')).toBeInstanceOf(Blob);
    expect(JSON.parse(String(request.mock.calls[1][1]?.body))).toEqual({ input: {
        prompt: '小溪', start_image: uploaded, duration: 5, resolution: '1080p',
    } });
});

it('does not create a Replicate prediction if the frame upload fails', async () => {
    request.mockResolvedValueOnce(Response.json({ detail: 'Upload rejected' }, { status: 422 }));
    const job = await dispatch('溪流', { model: replicate }, ['data:image/png;base64,iVBORw0KGgo=']);
    expect(request.mock.calls.map(call => call[0])).toEqual(['https://api.replicate.com/v1/files']);
    expect(job.history[0].errorMsg).toContain('Replicate 图片上传失败');
});

it.each([
    ['', {}, [first], false, '提示词'],
    ['湖面', { veoFramesMode: true }, [last], true, '首帧'],
    ['湖面', { kling45FalDraftMode: true }, [], false, '草稿转高清'],
] as const)('blocks invalid Replicate input before upload or generation %s %j', async (text, settings, refs, endOnly, message) => {
    const job = await dispatch(text, { model: replicate, ...settings }, [...refs], endOnly);
    expect(request).not.toHaveBeenCalled();
    expect(job.history[0].errorMsg).toContain(message);
});

it('submits, polls, saves outputs[].id + expires_at, and upscales a Comfly Kling 4.5 480p draft', async () => {
    const expiresAt = 2700000000000;
    request
        .mockResolvedValueOnce(Response.json({ code: 0, data: { id: 'cf-task-1', status: 'submitted' } }))
        .mockResolvedValueOnce(Response.json({
            code: 0,
            data: [{ id: 'cf-task-1', status: 'succeeded', outputs: [{ type: 'video', id: 'cf-out-1', url: video, expires_at: expiresAt }] }],
        }));
    const draft = await dispatch('湖面微风', { model: comfly45, resolution: '480p', duration: '自适应', ratio: 'Auto' });
    await vi.waitFor(() => expect(draft.current().settings?.kling45FalDraft).toEqual({ model: comfly45, id: 'cf-out-1', expiresAt }), { timeout: 2200 });
    expect(request.mock.calls[0][0]).toBe('https://ai.comfly.org/kling/text-to-video/kling-4.5-preview');
    expect(JSON.parse(String(request.mock.calls[0][1]?.body))).toEqual({
        prompt: '湖面微风',
        settings: { resolution: '480p', aspect_ratio: 'adaptive' },
        options: { watermark_info: { enabled: false } },
    });
    expect(request.mock.calls[1][0]).toBe('https://ai.comfly.org/kling/tasks?task_ids=cf-task-1');
    expect(draft.history[0]).toMatchObject({ status: 'completed', remoteTaskId: 'cf-task-1', kling45FalDraft: { model: comfly45, id: 'cf-out-1', expiresAt } });

    request.mockClear();
    await dispatch('', { ...draft.current().settings, kling45FalDraftMode: true }, [video]);
    expect(request).toHaveBeenCalledTimes(1);
    expect(request.mock.calls[0][0]).toBe('https://ai.comfly.org/kling/draft-to-video/kling-4.5-preview');
    expect(JSON.parse(String(request.mock.calls[0][1]?.body))).toEqual({
        draft_id: 'cf-out-1',
        settings: { resolution: '1080p' },
        options: { watermark_info: { enabled: false } },
    });
});

it('strips data URL prefix for Comfly Kling 4.5 frames and rejects empty prompt, end-only, and cross-channel drafts', async () => {
    await dispatch('从@图片1 到@图片2', { model: comfly45, veoFramesMode: true, duration: '12s' }, ['data:image/png;base64,iVBORw0KGgo=', last]);
    expect(request).toHaveBeenCalledTimes(1);
    expect(request.mock.calls[0][0]).toBe('https://ai.comfly.org/kling/image-to-video/kling-4.5-preview');
    expect(JSON.parse(String(request.mock.calls[0][1]?.body))).toEqual({
        contents: [
            { type: 'prompt', text: '从@image_1 到@image_2' },
            { type: 'first_frame', url: 'iVBORw0KGgo=', id: 'image_1' },
            { type: 'last_frame', url: last, id: 'image_2' },
        ],
        settings: { resolution: '1080p', duration: 12 },
        options: { watermark_info: { enabled: false } },
    });

    request.mockClear();
    for (const [text, settings, refs, endOnly, message] of [
        ['', {}, [], false, '提示词'],
        ['', {}, [first], false, '提示词'],
        ['湖面', { veoFramesMode: true }, [last], true, '首帧'],
        ['', { kling45FalDraftMode: true, kling45FalDraft: { id: 'fal-draft' } }, [], false, '同一渠道'],
    ] as const) {
        const job = await dispatch(text, { model: comfly45, ...settings }, [...refs], endOnly);
        expect(request).not.toHaveBeenCalled();
        expect(job.history[0].errorMsg).toContain(message);
    }
});
