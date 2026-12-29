import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { getJimengCliAudioModel, jimengCliAudioMaxChars, jimengCliAudioNeedsVoice, resolveJimengCliAudioScenario } from '../utils/jimengCliAudio';
import type { CanvasNode } from '../types';

const mocks = vi.hoisted(() => ({ prepare: vi.fn(), materialize: vi.fn(), write: vi.fn(), remove: vi.fn(),
    query: vi.fn(), fallback: vi.fn(), original: vi.fn(), ask: vi.fn(), message: vi.fn() }));
vi.mock('@tauri-apps/plugin-dialog', () => ({ ask: mocks.ask, message: mocks.message }));
vi.mock('../utils/modelAssetTransport', () => ({ prepareAssetForModel: mocks.prepare, materializePreparedAssetBlob: mocks.materialize }));
vi.mock('../utils/globalOssMaterial', () => ({ resolveGlobalOssThumbnailToOriginalUrl: mocks.original }));
vi.mock('../hooks/useGeneration/helpers', () => ({ getBlobFromUrl: mocks.fallback }));
vi.mock('../utils/tauriBinaryIpc', () => ({ writeBlobToFile: mocks.write }));
vi.mock('@tauri-apps/api/path', () => ({ tempDir: async () => 'C:/temp', join: async (...parts: string[]) => parts.join('/') }));
vi.mock('@tauri-apps/plugin-fs', () => ({ remove: mocks.remove }));
vi.mock('../utils/jimengCliUrl', async (importOriginal) => ({ ...await importOriginal<typeof import('../utils/jimengCliUrl')>(),
    ensureJimengCliProxy: vi.fn(), queryJimengCliMedia: mocks.query }));

import { prepareJimengCliReferenceInput, collectJimengCliReferences, refUrlToSendable, runJimengCliImageGeneration, runJimengCliVideoGeneration, runJimengCliImageUpscale, runJimengCliVideoUpscale, runJimengCliAudioGeneration, resumeJimengCliConfirmation } from './jimengCliGeneration';

const node = { id: 'gen', width: 300, height: 300, settings: { ratio: '9:16', resolution: '1.5K' } } as CanvasNode;

it('checkpoints identity before approval and coalesces refresh with the pending dialog', async () => {
    const submitId = 'canvas-generation:video:project:approval';
    const stored = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (key: string) => stored.get(key) ?? null, setItem: (key: string, value: string) => stored.set(key, value), removeItem: (key: string) => stored.delete(key) });
    let approve!: (value: boolean) => void;
    mocks.ask.mockImplementation(() => new Promise(resolve => { approve = resolve; }));
    vi.stubGlobal('fetch', vi.fn()
        .mockResolvedValueOnce(new Response(JSON.stringify({ status: 'confirmation_required', submit_id: submitId, kind: 'video', node_id: 'node_original', credit_ceiling: 80 })))
        .mockResolvedValueOnce(new Response(JSON.stringify({ status: 'pending', submit_id: submitId }))));
    mocks.query.mockResolvedValue({ status: 'succeeded', urls: ['/output/film.mp4'] });
    const onSubmitted = vi.fn(), onProgress = vi.fn();
    const result = runJimengCliVideoGeneration({ node, modelId: 'jimeng-cli-seedance2.5', prompt: 'test', referenceImages: [], onSubmitted, onProgress });
    await vi.waitFor(() => expect(mocks.ask).toHaveBeenCalledTimes(1));
    expect(onSubmitted).toHaveBeenCalledWith(submitId);
    expect(onProgress).toHaveBeenCalledWith(expect.stringContaining('尚未提交'));
    expect(stored.size).toBe(1);
    const resumed = resumeJimengCliConfirmation(submitId);
    expect(mocks.ask).toHaveBeenCalledTimes(1);
    approve(true);
    await expect(result).resolves.toHaveLength(1);
    await expect(resumed).resolves.toMatchObject({ status: 'pending', submit_id: submitId });
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(stored.size).toBe(0);
});

it('restores a saved approval with the same identity and never generates a second node', async () => {
    const data = { status: 'confirmation_required', submit_id: 'canvas-generation:video:project:restored', node_id: 'node_saved', kind: 'video', credit_ceiling: 80 };
    vi.stubGlobal('localStorage', { getItem: () => JSON.stringify(data), setItem: vi.fn(), removeItem: vi.fn() });
    mocks.ask.mockResolvedValue(true);
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ status: 'pending', submit_id: data.submit_id }))));
    await expect(resumeJimengCliConfirmation(data.submit_id)).resolves.toMatchObject({ status: 'pending' });
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch).toHaveBeenCalledWith(expect.stringContaining('/canvas/confirm'), expect.objectContaining({ body: JSON.stringify({ submit_id: data.submit_id, node_id: data.node_id, credit_ceiling: 80 }) }));
});

it.each([true, false])('discloses the fixed V8.2 batch before submission (approve=%s)', async approve => {
    const submitId = 'canvas-generation:image:project:submit';
    const urls = Array.from({ length: 4 }, (_, i) => `/output/${i}.png`);
    vi.stubGlobal('fetch', vi.fn()
        .mockResolvedValueOnce(new Response(JSON.stringify({ status: 'confirmation_required', submit_id: submitId,
            kind: 'image', node_id: 'node_original', credit_ceiling: 20, output_count: 4 })))
        .mockResolvedValueOnce(new Response(JSON.stringify({ status: 'pending', submit_id: submitId }))));
    mocks.ask.mockResolvedValue(approve);
    mocks.query.mockResolvedValue({ status: 'succeeded', urls });
    const params = { node, modelId: 'jimeng-cli-canvas-aesthetic-v8.2', prompt: 'test', referenceImages: [] };
    if (approve) {
        await expect(runJimengCliImageGeneration(params)).resolves.toHaveLength(4);
        expect(JSON.parse(vi.mocked(fetch).mock.calls[1][1]!.body as string)).toMatchObject({ submit_id: submitId, credit_ceiling: 20 });
    } else {
        await expect(runJimengCliImageGeneration(params)).rejects.toThrow('已取消');
        expect(fetch).toHaveBeenCalledTimes(1);
        expect(mocks.query).not.toHaveBeenCalled();
    }
    expect(mocks.ask).toHaveBeenCalledWith(expect.stringContaining('4 张图片'), expect.any(Object));
    expect(mocks.ask).toHaveBeenCalledWith(expect.stringContaining('20 积分'), expect.any(Object));
});

it.each(['local', 'oss'])('routes new canvas models with twenty original references in %s mode', async mode => {
    const originals = Array.from({ length: 20 }, (_, i) => mode === 'local' ? `D:/素材/${i}.png` : `https://oss.example/${i}.png`);
    mocks.prepare.mockImplementation(async ({ assetRef }) => mode === 'local'
        ? { type: 'local-file', absolutePath: assetRef } : { type: 'url', url: assetRef });
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ status: 'succeeded', urls: ['/output/new.png'] }))));
    await runJimengCliImageGeneration({ node: { ...node, settings: { ratio: '1:1', resolution: '2K', gptImageQuality: 'xhigh' } },
        modelId: 'jimeng-cli-canvas-aesthetic-v8.2', prompt: 'test', referenceImages: originals });
    expect(JSON.parse(vi.mocked(fetch).mock.calls[0][1]!.body as string)).toMatchObject({
        model: 'canvas:jm_image_model_yc_mj82', resolution: '2K', quality: 'xhigh', reference_images: originals,
    });
    expect(mocks.ask).not.toHaveBeenCalled();
});

it.each([true, false])('requires the returned credit ceiling before continuing a canvas task (approve=%s)', async approve => {
    const submitId = 'canvas-generation:image:project:submit';
    vi.stubGlobal('fetch', vi.fn()
        .mockResolvedValueOnce(new Response(JSON.stringify({ status: 'confirmation_required', submit_id: submitId, kind: 'image', node_id: 'node_original', credit_ceiling: 120 })))
        .mockResolvedValueOnce(new Response(JSON.stringify({ status: 'pending', submit_id: submitId, jimeng_pending: true }))));
    mocks.ask.mockResolvedValue(approve);
    mocks.query.mockResolvedValue({ status: 'succeeded', urls: ['/output/new.png'] });
    const params = { node, modelId: 'jimeng-cli-canvas-seedream-5.0-flash', prompt: 'test', referenceImages: [] };
    if (approve) {
        await expect(runJimengCliImageGeneration(params)).resolves.toHaveLength(1);
        expect(JSON.parse(vi.mocked(fetch).mock.calls[1][1]!.body as string)).toEqual({ submit_id: submitId, node_id: 'node_original', credit_ceiling: 120 });
        expect(mocks.query).toHaveBeenCalledWith(submitId, 'image');
        expect(fetch).toHaveBeenCalledTimes(2);
    } else {
        await expect(runJimengCliImageGeneration(params)).rejects.toThrow('已取消');
        expect(fetch).toHaveBeenCalledTimes(1);
        expect(mocks.query).not.toHaveBeenCalled();
    }
    expect(mocks.ask).toHaveBeenCalledWith(expect.stringContaining('120 积分'), expect.any(Object));
});

it('preserves the canvas submit identity if credit confirmation loses its response', async () => {
    const submitId = 'canvas-generation:video:project:submit';
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(new Response(JSON.stringify({
        status: 'confirmation_required', submit_id: submitId, kind: 'video', node_id: 'node_original', credit_ceiling: 20,
    }))).mockRejectedValueOnce(new Error('network')));
    mocks.ask.mockResolvedValue(true);
    await expect(runJimengCliVideoGeneration({ node, modelId: 'jimeng-cli-seedance2.5', prompt: 'test', referenceImages: [] }))
        .rejects.toMatchObject({ jimengPending: true, submitId, kind: 'video' });
    expect(fetch).toHaveBeenCalledTimes(2);
});

it.each(['jimeng-cli-canvas-minimax-h3'])('rejects unavailable %s before resolving references or submitting', async modelId => {
    vi.stubGlobal('fetch', vi.fn());
    await expect(runJimengCliVideoGeneration({ node, modelId, prompt: 'test', referenceImages: [{ url: 'D:/reference.png' }] }))
        .rejects.toThrow('重新选择');
    expect(mocks.prepare).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
});
beforeEach(() => { vi.resetAllMocks(); });
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

it('passes local image/video originals as file paths without Blob reads or cleanup ownership', async () => {
    mocks.prepare.mockResolvedValue({ type: 'local-file', absolutePath: 'D:/素材/original.mp4' });
    const temps: string[] = [];
    expect(await refUrlToSendable('local-asset://video', 'video', temps, 'video')).toBe('D:/素材/original.mp4');
    expect(mocks.prepare).toHaveBeenCalledWith(expect.objectContaining({ purpose: 'video-reference', assetId: 'video', requestedTransportMode: 'direct-file' }));
    expect(temps).toEqual([]);
    expect(mocks.materialize).not.toHaveBeenCalled();
    expect(mocks.write).not.toHaveBeenCalled();
});

it('sends the mapped OSS original without thumbnail processing or fetching bytes in JS', async () => {
    mocks.original.mockReturnValue('https://bucket.oss-cn.example/images/full.png?x-oss-process=image/resize,w_256');
    mocks.prepare.mockImplementation(async ({ assetRef }) => ({ type: 'url', url: assetRef }));
    expect(await refUrlToSendable('https://bucket.oss-cn.example/thumbnails/thumb.jpg', 'image', [])).toBe('https://bucket.oss-cn.example/images/full.png');
    expect(mocks.materialize).not.toHaveBeenCalled();
});

it('keeps live edits as binary temporary files and removes them on submission failure', async () => {
    const blob = new Blob(['edited'], { type: 'image/webp' });
    mocks.prepare.mockResolvedValue({ type: 'blob', blob }); mocks.materialize.mockResolvedValue(blob);
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ error: 'invalid' }), { status: 400 })));
    await expect(runJimengCliImageGeneration({ node, modelId: 'jimeng-cli-5.0-pro', prompt: 'test', referenceImages: ['blob:live'] })).rejects.toThrow('invalid');
    const [path, written] = mocks.write.mock.calls[0];
    expect(path).toMatch(/^C:\/temp\/jimeng_canvas_ref_.*\.webp$/); expect(written).toBe(blob);
    expect(mocks.remove).toHaveBeenCalledWith(path);
    const body = JSON.parse(vi.mocked(fetch).mock.calls[0][1]!.body as string);
    expect(body).toMatchObject({ aspect_ratio: '9:16', resolution: '1.5K', reference_images: [path] });
    expect(JSON.stringify(body)).not.toContain('base64');
});

it('rejects custom outpaint dimensions before uploading or submitting to canvas', async () => {
    vi.stubGlobal('fetch', vi.fn());
    await expect(runJimengCliImageGeneration({ node, modelId: 'jimeng-cli-5.0-pro',
        prompt: 'expand', referenceImages: ['D:/original.png'], forceSize: true })).rejects.toThrow('不支持自定义扩图尺寸');
    expect(mocks.prepare).not.toHaveBeenCalled(); expect(fetch).not.toHaveBeenCalled();
});

it.each(['local', 'oss'])('preserves Auto and the original reference for native sizing in %s mode', async (mode) => {
    const original = mode === 'local' ? 'D:/素材/square.png' : 'https://bucket.oss-cn.example/full.png';
    mocks.prepare.mockResolvedValue(mode === 'local'
        ? { type: 'local-file', absolutePath: original } : { type: 'url', url: original });
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({
        status: 'succeeded', urls: ['https://cdn.example/result.png'],
    }))));
    await runJimengCliImageGeneration({
        node: { ...node, width: 1920, height: 1080, settings: { ratio: 'Auto', resolution: '1.5K' } },
        modelId: 'jimeng-cli-5.0-pro', prompt: 'test', referenceImages: [original],
    });
    const body = JSON.parse(vi.mocked(fetch).mock.calls[0][1]!.body as string);
    expect(body).toMatchObject({ aspect_ratio: 'Auto', resolution: '1.5K',
        reference_images: [original] });
    expect(mocks.materialize).not.toHaveBeenCalled();
    expect(mocks.write).not.toHaveBeenCalled();
});

it('discloses sample expiry before submission and on delivery, with a 480P default', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ status: 'succeeded', urls: ['https://cdn.example/sample.mp4'] }))));
    await runJimengCliVideoGeneration({ node: { ...node, settings: { ratio: '16:9' } }, modelId: 'jimeng-cli-canvas-seedance2.5-draft', prompt: 'test', referenceImages: [] });
    expect(mocks.message).toHaveBeenCalledTimes(2);
    expect(mocks.message.mock.calls[0][0]).toContain('14 天');
    expect(mocks.message.mock.calls[0][0]).toContain('视频节点上方工具栏');
    expect(mocks.message.mock.calls[1][0]).toContain('视频节点上方工具栏');
    expect(mocks.message.mock.calls.flat().join('')).not.toContain('即梦工作台 → 样片转正');
    expect(mocks.message.mock.invocationCallOrder[0]).toBeLessThan(vi.mocked(fetch).mock.invocationCallOrder[0]);
    expect(JSON.parse(vi.mocked(fetch).mock.calls[0][1]!.body as string)).toMatchObject({ model: 'canvas:seedance_2.5_draft', resolution: '480P' });
});

it('retains submit ID if the first result query fails', async () => {
    const onSubmitted = vi.fn();
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ jimeng_pending: true, submit_id: 'accepted' }))));
    mocks.query.mockRejectedValue(new Error('network unavailable'));
    await expect(runJimengCliVideoGeneration({ node, modelId: 'jimeng-cli-seedance2.5', prompt: 'test', referenceImages: [], onSubmitted }))
        .rejects.toMatchObject({ jimengPending: true, submitId: 'accepted', kind: 'video' });
    expect(onSubmitted).toHaveBeenCalledWith('accepted');
});

it('surfaces the canvas service rejection without submitting the accepted task again', async () => {
    const submitId = 'canvas-generation:image:project:submit';
    const error = '即梦任务失败：invalid request（官方错误码：2）\n官方查询编号：request-123';
    const onSubmitted = vi.fn();
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({
        status: 'pending', jimeng_pending: true, submit_id: submitId,
    }))));
    mocks.query.mockResolvedValue({ status: 'failed', submit_id: submitId, error });
    await expect(runJimengCliImageGeneration({ node: { ...node, settings: { ratio: '16:9', resolution: '2K' } },
        modelId: 'jimeng-cli-canvas-aesthetic-v8.2', prompt: 'test', referenceImages: [], onSubmitted }))
        .rejects.toThrow(error);
    expect(onSubmitted).toHaveBeenCalledWith(submitId);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(mocks.query).toHaveBeenCalledTimes(1);
});

it('polls accepted tasks without resubmitting and returns only terminal result URLs', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ jimeng_pending: true, submit_id: 'queued' }))));
    const onProgress = vi.fn();
    mocks.query.mockResolvedValueOnce({ status: 'pending', message: '云端生成中 · 已完成 1/2 项', urls: ['https://cdn.example/input.png'] })
        .mockResolvedValueOnce({ status: 'succeeded', urls: ['https://cdn.example/output.png'] });
    const result = runJimengCliImageGeneration({ node, modelId: 'jimeng-cli-5.0-pro', prompt: 'test', referenceImages: [], onProgress });
    await vi.advanceTimersByTimeAsync(10_000);
    expect(await result).toEqual(['https://cdn.example/output.png']);
    expect(onProgress).toHaveBeenCalledWith('云端生成中 · 已完成 1/2 项');
    expect(fetch).toHaveBeenCalledTimes(1); expect(mocks.query).toHaveBeenCalledTimes(2);
});

it('keeps reference strip order and classifies opaque video/audio URLs using connection metadata', () => {
    const refs = collectJimengCliReferences(['blob:img2', 'blob:video', 'blob:img1'], new Map([
        ['blob:img1', { type: 'image' }], ['blob:video', { type: 'video' }], ['blob:audio', { type: 'audio' }],
    ]));
    expect(refs).toEqual({ images: [{ url: 'blob:img2' }, { url: 'blob:img1' }], videos: ['blob:video'], audios: [] });
    expect(collectJimengCliReferences([], new Map(), { first: 'first', last: 'last' }).images)
        .toEqual([{ url: 'first', role: 'first_frame' }, { url: 'last', role: 'last_frame' }]);
    expect(() => collectJimengCliReferences([], new Map(), { last: 'last' })).toThrow('首帧');
});

it.each(['2K', '4K', '8K'])('submits CLI upscale at %s with the original local path and only the selected quality', async (resolution) => {
    mocks.prepare.mockResolvedValue({ type: 'local-file', absolutePath: 'D:/原图/a,b.png' });
    const onSubmitted = vi.fn();
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({
        status: 'succeeded', submit_id: 'upscale', urls: ['https://cdn.example/upscaled.png'],
    }))));
    await expect(runJimengCliImageUpscale({ image: 'local-asset://original', assetId: 'original', resolution, onSubmitted }))
        .resolves.toEqual(['https://cdn.example/upscaled.png']);
    expect(fetch).toHaveBeenCalledWith('http://127.0.0.1:9531/api/jimeng/upscale/image', expect.objectContaining({
        body: JSON.stringify({ image: 'D:/原图/a,b.png', resolution: resolution.toLowerCase() }),
    }));
    expect(mocks.prepare).toHaveBeenCalledWith(expect.objectContaining({ assetId: 'original', requestedTransportMode: 'direct-file' }));
    expect(onSubmitted).toHaveBeenCalledWith('upscale');
    expect(mocks.materialize).not.toHaveBeenCalled();
    expect(mocks.remove).not.toHaveBeenCalled();
});

it('upscales the OSS original and retains an accepted task when querying is interrupted', async () => {
    mocks.original.mockReturnValue('https://oss.example/original.png?x-oss-process=image/resize,w_256');
    mocks.prepare.mockImplementation(async ({ assetRef }) => ({ type: 'url', url: assetRef }));
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({
        jimeng_pending: true, submit_id: 'upscale-queued', urls: ['https://oss.example/input.png'],
    }), { status: 202 })));
    mocks.query.mockRejectedValue(new Error('network unavailable'));
    await expect(runJimengCliImageUpscale({ image: 'https://oss.example/thumb.jpg', resolution: '4K' }))
        .rejects.toMatchObject({ jimengPending: true, submitId: 'upscale-queued', kind: 'image' });
    expect(JSON.parse(vi.mocked(fetch).mock.calls[0][1]!.body as string).image).toBe('https://oss.example/original.png');
    expect(fetch).toHaveBeenCalledTimes(1);
});

it('cleans up live edit files when upscale submission fails', async () => {
    const blob = new Blob(['edited'], { type: 'image/png' });
    mocks.prepare.mockResolvedValue({ type: 'blob', blob }); mocks.materialize.mockResolvedValue(blob);
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ error: 'rejected' }), { status: 400 })));
    await expect(runJimengCliImageUpscale({ image: 'blob:edit', resolution: '4K' })).rejects.toThrow('rejected');
    expect(mocks.remove).toHaveBeenCalledWith(mocks.write.mock.calls[0][0]);
});

it('rejects unsupported upscale quality before preparing or submitting an image', async () => {
    vi.stubGlobal('fetch', vi.fn());
    await expect(runJimengCliImageUpscale({ image: 'original', resolution: '16K' })).rejects.toThrow('2K、4K、8K');
    expect(mocks.prepare).not.toHaveBeenCalled(); expect(fetch).not.toHaveBeenCalled();
});

it.each(['2K', '4K'])('upscales the local video original at %s without a third-party upload', async resolution => {
    mocks.prepare.mockResolvedValue({ type: 'local-file', absolutePath: 'D:/素材/original.mp4' });
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ status: 'pending', submit_id: 'canvas-video-upscale:project:submit' }, { status: 202 })));
    mocks.query.mockResolvedValue({ status: 'succeeded', urls: ['/output/upscaled.mp4'] });
    const onSubmitted = vi.fn();
    await expect(runJimengCliVideoUpscale({ video: 'local-asset://video', assetId: 'video', resolution, onSubmitted }))
        .resolves.toEqual(['http://127.0.0.1:9531/output/upscaled.mp4']);
    expect(fetch).toHaveBeenCalledExactlyOnceWith('http://127.0.0.1:9531/api/jimeng/upscale/video', expect.objectContaining({
        body: JSON.stringify({ video: 'D:/素材/original.mp4', resolution: resolution.toLowerCase() }),
    }));
    expect(mocks.prepare).toHaveBeenCalledWith(expect.objectContaining({ assetId: 'video', purpose: 'video-reference', requestedTransportMode: 'direct-file' }));
    expect(mocks.materialize).not.toHaveBeenCalled();
    expect(onSubmitted).toHaveBeenCalledWith('canvas-video-upscale:project:submit');
    expect(mocks.query).toHaveBeenCalledWith('canvas-video-upscale:project:submit', 'video');
});

it.each([true, false])('preserves video upscale identity and quality across credit approval (approve=%s)', async approve => {
    const submitId = 'canvas-video-upscale:project:submit';
    mocks.prepare.mockResolvedValue({ type: 'url', url: 'https://oss.example/original.mp4' });
    mocks.ask.mockResolvedValue(approve);
    vi.stubGlobal('fetch', vi.fn()
        .mockResolvedValueOnce(Response.json({ status: 'confirmation_required', submit_id: submitId, node_id: 'node_original', kind: 'video', credit_ceiling: 12, resolution: '4K' }))
        .mockResolvedValueOnce(Response.json({ status: 'pending', submit_id: submitId })));
    mocks.query.mockResolvedValue({ status: 'succeeded', urls: ['/output/upscaled.mp4'] });
    const result = runJimengCliVideoUpscale({ video: 'https://oss.example/original.mp4', resolution: '4K' });
    if (approve) {
        await expect(result).resolves.toHaveLength(1);
        expect(fetch).toHaveBeenCalledTimes(2);
        expect(JSON.parse(vi.mocked(fetch).mock.calls[1][1]!.body as string)).toEqual({ submit_id: submitId, node_id: 'node_original', credit_ceiling: 12, resolution: '4K' });
    } else {
        await expect(result).rejects.toThrow('已取消');
        expect(fetch).toHaveBeenCalledTimes(1);
        expect(mocks.query).not.toHaveBeenCalled();
    }
});

it('keeps the selected Volcengine model and 8K resolution through credit confirmation', async () => {
    const model = 'video_upscale_mediakit_professional';
    const submit_id = 'canvas-video-upscale:project:submit';
    mocks.prepare.mockResolvedValue({ type: 'url', url: 'https://oss.example/original.mp4' });
    mocks.ask.mockResolvedValue(true);
    vi.stubGlobal('fetch', vi.fn()
        .mockResolvedValueOnce(Response.json({ status: 'confirmation_required', submit_id, node_id: 'node_source', kind: 'video', credit_ceiling: 10, resolution: '8K', model }))
        .mockResolvedValueOnce(Response.json({ status: 'succeeded', urls: ['/output/up.mp4'] })));
    await runJimengCliVideoUpscale({ video: 'original.mp4', resolution: '8K', model });
    expect(JSON.parse(vi.mocked(fetch).mock.calls[0][1]!.body as string)).toMatchObject({ model, resolution: '8k' });
    expect(JSON.parse(vi.mocked(fetch).mock.calls[1][1]!.body as string)).toMatchObject({ model, resolution: '8K', submit_id });
});

it('keeps an accepted video upscale recoverable when polling fails', async () => {
    mocks.prepare.mockResolvedValue({ type: 'url', url: 'https://oss.example/original.mp4' });
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ status: 'pending', submit_id: 'canvas-video-upscale:project:submit' }, { status: 202 })));
    mocks.query.mockRejectedValue(new Error('offline'));
    await expect(runJimengCliVideoUpscale({ video: 'https://oss.example/original.mp4', resolution: '2K' }))
        .rejects.toMatchObject({ jimengPending: true, submitId: 'canvas-video-upscale:project:submit', kind: 'video' });
    expect(fetch).toHaveBeenCalledTimes(1);
});

it.each(['8K', '1080P'])('rejects unsupported default video upscale quality %s before upload', async resolution => {
    vi.stubGlobal('fetch', vi.fn());
    await expect(runJimengCliVideoUpscale({ video: 'original.mp4', resolution })).rejects.toThrow('仅支持 2K、4K');
    expect(mocks.prepare).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
});


it.each(['local', 'oss'])('keeps visible image order, removes mirrored refs and expands pills in %s mode', async (mode) => {
    const a = mode === 'local' ? 'local-asset://a' : 'https://oss.example/images/a.png?x-oss-process=image/resize,w_256';
    const b = mode === 'local' ? 'local-asset://b' : 'https://oss.example/images/b.png?x-oss-process=image/resize,w_256';
    const aliases = mode === 'local' ? ['@asset:a', '@asset:b'] : ['https://oss.example/images/a.png', 'https://oss.example/images/b.png'];
    const input = prepareJimengCliReferenceInput({
        node: { ...node, settings: { referenceImages: aliases, inputImageOrder: [b, a] } },
        modelId: 'jimeng-cli-5.0-pro', connectedUrls: [a, b], prompt: '@1和@图片2的人物在草原上pk',
        metadata: new Map([[a, { type: 'image', assetId: 'a' }], [b, { type: 'image', assetId: 'b' }]]),
    });
    expect(input.images).toEqual([{ url: b }, { url: a }]);
    expect(input.prompt).toBe('图片1和图片2的人物在草原上pk');
    const sent: string[] = [];
    mocks.prepare.mockImplementation(async ({ assetId }) => {
        sent.push(assetId);
        return mode === 'local' ? { type: 'local-file', absolutePath: `D:/原图/${assetId}.png` }
            : { type: 'url', url: `https://oss.example/images/${assetId}.png` };
    });
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ status:'succeeded', urls:['https://result.example/image.png'] }))));
    await runJimengCliImageGeneration({ node, modelId:'jimeng-cli-5.0-pro', prompt:input.prompt,
        referenceImages:input.images.map(r=>r.url), referenceAssetIds:input.referenceAssetIds });
    const body = JSON.parse(vi.mocked(fetch).mock.calls[0][1]!.body as string);
    expect(body.prompt).toBe(input.prompt);
    expect(body.reference_images).toEqual(mode === 'local' ? ['D:/原图/b.png', 'D:/原图/a.png']
        : ['https://oss.example/images/b.png', 'https://oss.example/images/a.png']);
    expect(sent).toEqual(['b', 'a']);
});

it.each(['local', 'oss'])('binds mixed-media pills to each upload sequence in %s mode', async (mode) => {
    const refs = ['i1', 'v1', 'i2', 'a1'].map(id => mode === 'local' ? `local-asset://${id}` : `https://oss.example/${id}?cached=1`);
    const metadata = new Map(refs.map((url, i) => [url, { type: (['image','video','image','audio'] as const)[i], assetId:['i1','v1','i2','a1'][i] }]));
    const input = prepareJimengCliReferenceInput({ node:{ ...node, type:'gen-video', settings:{ inputImageOrder:refs } },
        modelId:'jimeng-cli-seedance2.5', connectedUrls:refs, metadata, prompt:'@img3参照@视频1运镜，@音频1配乐，@1出场' });
    expect(input.prompt).toBe('图片2参照第1段参考视频运镜，第1段参考音频配乐，图片1出场');
    const extensions: Record<string, string> = {i1:'png',i2:'png',v1:'mp4',a1:'wav'};
    mocks.prepare.mockImplementation(async ({assetId}) => mode === 'local'
        ? {type:'local-file',absolutePath:`D:/原素材/${assetId}.${extensions[assetId]}`}
        : {type:'url',url:`https://oss.example/${assetId}.${extensions[assetId]}`});
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ status:'succeeded', urls:['https://result.example/video.mp4'] }))));
    await runJimengCliVideoGeneration({ node, modelId:'jimeng-cli-seedance2.5', prompt:input.prompt,
        referenceImages:input.images, videoUrls:input.videos, audioUrls:input.audios, referenceAssetIds:input.referenceAssetIds });
    const body = JSON.parse(vi.mocked(fetch).mock.calls[0][1]!.body as string);
    const base = mode === 'local' ? 'D:/原素材' : 'https://oss.example';
    expect(body).toMatchObject({ prompt: input.prompt, images:[{url:`${base}/i1.png`},{url:`${base}/i2.png`}],
        videos:[`${base}/v1.mp4`], audios:[`${base}/a1.wav`] });
    expect(mocks.write).not.toHaveBeenCalled();
});

it('uses the visible strip identity rules for old local path mirrors and query aliases', () => {
    const metadata = new Map([['local-asset://a',{type:'image' as const,assetId:'a'}],['local-asset://b',{type:'image' as const,assetId:'b'}]]);
    const input = prepareJimengCliReferenceInput({ node:{...node,settings:{referenceImages:['blob:old-a','blob:old-b']}},
        modelId:'jimeng-cli-5.0-pro', connectedUrls:[...metadata.keys()], metadata, prompt:'@1 @2' });
    expect(input.images.map(r=>r.url)).toEqual(['local-asset://a','local-asset://b']);
    const alias = collectJimengCliReferences(['https://oss.example/ref?new=1'], new Map([
        ['https://oss.example/ref?old=1',{type:'video'}], ['blob:hidden',{type:'audio'}],
    ]));
    expect(alias).toEqual({images:[],videos:['https://oss.example/ref?new=1'],audios:[]});
});

it('keeps explicit first/last frames separate from all-around references', () => {
    const input = prepareJimengCliReferenceInput({ node,modelId:'jimeng-cli-seedance2.5',connectedUrls:['unused.mp4'],metadata:new Map(),
        frames:{first:'start.png',last:'end.png'},prompt:'从@1过渡到@2' });
    expect(input.images).toEqual([{url:'start.png',role:'first_frame'},{url:'end.png',role:'last_frame'}]);
    expect(input.videos).toEqual([]); expect(input.prompt).toBe('从图片1过渡到图片2');
});

it('rejects stale pills and too many references before resolving media', () => {
    const plan = {node,modelId:'jimeng-cli-5.0-pro',connectedUrls:['a.png'],metadata:new Map(),prompt:'@2'};
    expect(()=>prepareJimengCliReferenceInput(plan)).toThrow('没有对应素材');
    expect(()=>prepareJimengCliReferenceInput({...plan,prompt:'',connectedUrls:Array.from({length:11},(_,i)=>`${i}.png`)})).toThrow('最多支持 10');
    expect(()=>prepareJimengCliReferenceInput({...plan,modelId:'jimeng-cli-seedance2.0-vip',prompt:'',connectedUrls:Array.from({length:10},(_,i)=>`${i}.png`)})).toThrow('9 张图');
    expect(prepareJimengCliReferenceInput({...plan,modelId:'jimeng-cli-seedance2.5',prompt:'',connectedUrls:Array.from({length:30},(_,i)=>`${i}.png`)}).images).toHaveLength(30);
    expect(mocks.prepare).not.toHaveBeenCalled();
});

it.each([true, false])('uses the canvas upscale quote and preserves its original operation (approve=%s)', async approve => {
    const id = 'canvas-upscale:project:submit';
    mocks.prepare.mockResolvedValue({type:'local-file',absolutePath:'D:/original.png'});
    mocks.ask.mockResolvedValue(approve);
    vi.stubGlobal('fetch',vi.fn()
        .mockResolvedValueOnce(new Response(JSON.stringify({status:'confirmation_required',submit_id:id,node_id:'node_source',resolution:'4K',credit_ceiling:8,kind:'image'})))
        .mockResolvedValueOnce(new Response(JSON.stringify({status:'pending',submit_id:id,jimeng_pending:true}))));
    mocks.query.mockResolvedValue({status:'succeeded',urls:['/output/upscaled.png']});
    const result = runJimengCliImageUpscale({image:'D:/original.png',resolution:'4K'});
    if (!approve) {
        await expect(result).rejects.toThrow('已取消');
        expect(fetch).toHaveBeenCalledTimes(1);
        expect(mocks.query).not.toHaveBeenCalled();
    } else {
        expect(await result).toEqual(['http://127.0.0.1:9531/output/upscaled.png']);
        expect(JSON.parse(vi.mocked(fetch).mock.calls[1][1]!.body as string)).toEqual({submit_id:id,node_id:'node_source',resolution:'4K',credit_ceiling:8});
        expect(mocks.query).toHaveBeenCalledWith(id,'image');
    }
});

it.each([['kling-4.5-preview', '1080P'], ['kling-4.5-preview-draft', '480P']])('uses the only valid default resolution for %s', async (id, resolution) => {
    const request = vi.fn().mockResolvedValue(Response.json({ status: 'succeeded', urls: ['/output/movie.mp4'] }));
    vi.stubGlobal('fetch', request);
    await runJimengCliVideoGeneration({ node: { ...node, settings: {} }, modelId: 'jimeng-cli-canvas-' + id, prompt: '测试', referenceImages: [] });
    expect(JSON.parse(request.mock.calls[0][1].body)).toMatchObject({ resolution });
});

it('applies Seed Audio 1.5 scenario limits and sends both video and audio references', async () => {
    const modelId = 'jimeng-canvas-audio-seedaudio-1.5';
    const model = getJimengCliAudioModel(modelId)!;
    expect(resolveJimengCliAudioScenario(modelId, undefined)).toBe('omni-dubbing');
    expect(jimengCliAudioMaxChars(model, 'text-reading')).toBe(300);
    expect(jimengCliAudioMaxChars(model, 'omni-dubbing')).toBe(10000);
    expect(jimengCliAudioNeedsVoice(modelId, 'text-reading')).toBe(true);
    expect(jimengCliAudioNeedsVoice(modelId, 'omni-dubbing')).toBe(false);
    expect(jimengCliAudioNeedsVoice('jimeng-canvas-audio-seed-tts-3.0', undefined)).toBe(true);
    expect(jimengCliAudioNeedsVoice('jimeng-canvas-audio-labs-v3', undefined)).toBe(true);
    expect(jimengCliAudioNeedsVoice('jimeng-canvas-audio-labs-v4', undefined)).toBe(true);
    expect(getJimengCliAudioModel('jimeng-canvas-audio-labs-v3')?.maxChars).toBe(2000);
    expect(getJimengCliAudioModel('jimeng-canvas-audio-labs-v4')?.maxChars).toBe(10000);
    const request = vi.fn().mockResolvedValue(Response.json({ status: 'succeeded', urls: ['/output/audio.mp3'] }));
    vi.stubGlobal('fetch', request);
    mocks.prepare.mockImplementation(async ({ assetRef }) => ({ type: 'url', url: assetRef }));
    await runJimengCliAudioGeneration({ modelId, scenario: 'omni-dubbing', prompt: '配音', videoUrls: ['v.mp4'], audioUrls: ['a.wav'] });
    expect(JSON.parse(request.mock.calls[0][1].body)).toMatchObject({ model: 'canvas:seed_audio_v1_5', videos: ['v.mp4'], audios: ['a.wav'] });
});

it('submits a selected MiniMax voice by ID even when voices share its label', async () => {
    const request = vi.fn().mockResolvedValue(new Response(JSON.stringify({ status: 'succeeded', urls: ['/output/speech.mp3'] })));
    vi.stubGlobal('fetch', request);
    await runJimengCliAudioGeneration({ modelId: 'jimeng-canvas-audio-minimax-speech-2.8-hd', prompt: '你好', voiceName: '旁白', voiceId: 'voice-2' });
    expect(JSON.parse(request.mock.calls[0][1].body)).toMatchObject({ model: 'canvas:minimax_speech_2.8_hd', voice_id: 'voice-2' });
    expect(request).toHaveBeenCalledTimes(1);
});

it.each([true, false])('migrates a saved voice name only when unique (unique=%s)', async unique => {
    const voices = [{ voiceName: '旁白', voiceId: 'voice-1' }];
    if (!unique) voices.push({ voiceName: '旁白', voiceId: 'voice-2' });
    const request = vi.fn().mockResolvedValueOnce(new Response(JSON.stringify({ voices })))
        .mockResolvedValueOnce(new Response(JSON.stringify({ status: 'succeeded', urls: ['/output/speech.mp3'] })));
    vi.stubGlobal('fetch', request);
    const result = runJimengCliAudioGeneration({ modelId: unique ? 'jimeng-canvas-audio-seed-tts' : 'jimeng-canvas-audio-seedaudio-1.0', prompt: '你好', voiceName: '旁白' });
    if (unique) {
        await result;
        expect(JSON.parse(request.mock.calls[1][1].body).voice_id).toBe('voice-1');
    } else {
        await expect(result).rejects.toThrow('重新选择音色');
        expect(request).toHaveBeenCalledTimes(1);
    }
});

it('never submits a retired model to any generation endpoint', async () => {
    vi.stubGlobal('fetch',vi.fn());
    await expect(runJimengCliImageGeneration({node,modelId:'jimeng-cli-5.0',prompt:'test',referenceImages:[]})).rejects.toThrow('重新选择');
    expect(fetch).not.toHaveBeenCalled(); expect(mocks.prepare).not.toHaveBeenCalled();
});
