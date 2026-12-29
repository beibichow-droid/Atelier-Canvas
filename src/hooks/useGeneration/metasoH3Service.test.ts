import { beforeEach, expect, it, vi } from 'vitest';
import type { CanvasNode } from '../../types';

const { fetchMock, uploadMock } = vi.hoisted(() => ({ fetchMock: vi.fn(), uploadMock: vi.fn(async (url: string) => `resolved:${url}`) }));
vi.mock('../../utils/tauriProxy', () => ({ fetchWithTauriProxy: fetchMock }));
vi.mock('../../utils/agentAliyunOssMedia', () => ({ resolveMiniMaxH3MediaUrl: uploadMock, isLikelyVideoRefUrl: (url: string) => url.endsWith('.mp4') }));
vi.mock('../../config/api.manager', () => ({ apiConfigManager: {} }));
vi.mock('../../utils/nodeApiKeyResolver', () => ({ resolveNodeApiKey: vi.fn() }));
import { getMetasoTailFrameUrl, prepareMetasoH3Request, queryMetasoBalance, readMetasoResponse } from './metasoH3Service';

const connection = { baseUrl: 'https://metaso.cn/api/minimax', apiKey: 'test-key' };
const node: CanvasNode = { id: 'node-1', type: 'gen-video', x: 0, y: 0, settings: { model: 'minimax-h3-metaso', resolution: '768P', duration: '30s' } };
beforeEach(() => { fetchMock.mockReset(); uploadMock.mockClear(); });

it('reports an HTML 404 as an endpoint error even when the server declares JSON', async () => {
    const response = new Response('<!DOCTYPE html><html>Not found</html>', { status: 404, headers: { 'Content-Type': 'application/json' } });
    await expect(readMetasoResponse(response)).rejects.toThrow('秘塔接口返回了网页（HTTP 404）');
});

it.each(['', 'null', '{broken'])('reports unusable response data without leaking parser errors: %s', async (body) => {
    await expect(readMetasoResponse(new Response(body))).rejects.toThrow('秘塔接口返回的数据格式异常（HTTP 200）');
});

it('sends mixed frame/reference media once with channel settings', async () => {
    const request = await prepareMetasoH3Request({
        node: { ...node, settings: { ...node.settings, veoFramesMode: true, metasoMixedReferences: true, metasoContextIr: 'on', metasoFastMode: true } },
        prompt: 'all references', refImages: ['a.png', 'b.png', 'c.png', 'r.mp4'], startPort: 'a.png', endPort: 'b.png',
    }, connection);
    expect(request.endpoint).toBe('https://metaso.cn/api/minimax/v2/video_generation');
    expect(request.payload).toMatchObject({ duration: 30, ratio: 'adaptive', fast_mode: true, context_ir_enabled: true });
    expect(uploadMock.mock.calls.map(([url]) => url).sort()).toEqual(['a.png', 'b.png', 'c.png', 'r.mp4']);
    expect((request.payload.content as Array<{ role?: string }>).map((item) => item.role)).toEqual([undefined, 'first_frame', 'last_frame', 'reference_image', 'reference_video']);
});

it('rejects excess materials before upload instead of silently dropping them', async () => {
    await expect(prepareMetasoH3Request({ node, prompt: 'test', refImages: Array.from({ length: 10 }, (_, i) => `${i}.png`) }, connection)).rejects.toThrow('9 张图片');
    expect(uploadMock).not.toHaveBeenCalled();
});

it('preflights a task source and ignores current prompt and references', async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ task: { status: 'succeeded', model: 'MiniMax-H3', resolution: '768P', created_at: Date.now() / 1000 } })));
    const request = await prepareMetasoH3Request({ node: { ...node, settings: { metasoRegenerationMode: 'task', metasoSourceTaskId: 'source-id' } }, prompt: '', refImages: ['irrelevant.png'] }, connection);
    expect(fetchMock.mock.calls[0][0]).toBe('https://metaso.cn/api/minimax/v2/query/video_generation/source-id');
    expect(request).toMatchObject({ endpoint: 'https://metaso.cn/api/minimax/v2/video_regeneration', payload: { model: 'MiniMax-H3', source_task_id: 'source-id', resolution: '2K' } });
    expect(uploadMock).not.toHaveBeenCalled();
});

it.each(['running', 'failed'])('rejects a %s source task', async (status) => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ task: { status, model: 'MiniMax-H3', resolution: '768P' } })));
    await expect(prepareMetasoH3Request({ node: { ...node, settings: { metasoRegenerationMode: 'task', metasoSourceTaskId: 'id' } }, prompt: '', refImages: [] }, connection)).rejects.toThrow('已成功');
});

it.each([
    { name: 'text', settings: {}, refs: [], roles: ['base_video'] },
    { name: 'image', settings: { veoFramesMode: true }, refs: ['first.png'], roles: ['first_frame', 'base_video'] },
    { name: 'multi', settings: {}, refs: ['ref.png', 'ref.mp4', 'ref.mp3'], roles: ['reference_image', 'reference_video', 'reference_audio', 'base_video'] },
])('preserves $name source prompt and materials for regeneration', async ({ settings, refs, roles }) => {
    const request = await prepareMetasoH3Request({ node: { ...node, settings: { ...settings, metasoRegenerationMode: 'video', metasoBaseVideo: 'source.mp4', metasoFastMode: true } }, prompt: 'original prompt', refImages: refs }, connection);
    const content = request.payload.content as Array<{ role?: string; text?: string }>;
    expect(content[0].text).toBe('original prompt');
    expect(content.slice(1).map((item) => item.role)).toEqual(roles);
    expect(request.payload).not.toHaveProperty('fast_mode');
    expect(request.payload).not.toHaveProperty('duration');
    expect(request.payload).not.toHaveProperty('source_task_id');
});

it.each([{ refs: [] }, { refs: ['first.png'] }, { refs: ['ref.mp4', 'ref.mp3'] }])('builds IR content without video generation controls: $refs', async ({ refs }) => {
    const request = await prepareMetasoH3Request({ node: { ...node, settings: { ...node.settings, veoFramesMode: refs[0] === 'first.png', metasoFastMode: true } }, prompt: 'draft', refImages: refs }, connection, 'context-ir');
    expect(request.endpoint).toBe('https://metaso.cn/api/minimax/v2/h3_context_ir');
    expect(request.payload).not.toHaveProperty('resolution');
    expect(request.payload).not.toHaveProperty('fast_mode');
    expect(request.payload).not.toHaveProperty('context_ir_enabled');
    expect(request.payload.content).toBeDefined();
});

it('coalesces concurrent balance queries, preserves zero, and permits retry after an error', async () => {
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ balance: 0 })));
    const first = queryMetasoBalance(connection), second = queryMetasoBalance(connection);
    expect(first).toBe(second);
    expect(await first).toBe(0);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ error: { message: 'expired key' } }), { status: 401 }));
    await expect(queryMetasoBalance(connection)).rejects.toThrow('秘塔 Key 验证失败');
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ base_resp: { status_code: 1004, status_msg: 'login fail: Please carry a valid API key in the Authorization header' } })));
    await expect(queryMetasoBalance(connection)).rejects.toThrow('秘塔 Key 验证失败');
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ balance: 12.34 })));
    expect(await queryMetasoBalance(connection)).toBe(12.34);
});


it.each([
    ['seedance-2.0-mini', 15, '720p'], ['seedance-2.0-fast', 15, '720p'],
    ['seedance-2.0', 15, '4k'], ['seedance-2.5', 30, '1080p'],
])('prepares %s with its own model, resolution and no H3 priority/IR controls', async (model, duration, resolution) => {
    const request = await prepareMetasoH3Request({
        node: { ...node, settings: { model: `${model}-metaso`, resolution: String(resolution), duration: '30s', metasoFastMode: true, metasoContextIr: 'on' } },
        prompt: 'reference motion', refImages: ['ref.png', 'ref.mp4', 'ref.mp3'],
    }, { ...connection, modelName: String(model) });
    expect(request).toMatchObject({ endpoint: `${connection.baseUrl}/v2/video_generation`, payload: { model, duration, resolution, context_ir_enabled: false } });
    expect(request.payload).not.toHaveProperty('fast_mode');
    expect((request.payload.content as Array<{ role?: string }>).slice(1).map(item => item.role)).toEqual(['reference_image', 'reference_video', 'reference_audio']);
});

const happyWan = { ...node, settings: { model: 'happywan-metaso', metasoFastMode: true, metasoContextIr: 'on' as const } };

it('submits HappyWan text with adaptive ratio and the documented defaults, omitting H3 fields', async () => {
    const request = await prepareMetasoH3Request({ node: happyWan, prompt: 'dawn', refImages: [] }, connection);
    expect(request).toEqual({ endpoint: `${connection.baseUrl}/v2/video_generation`, useMultipart: false, payload: {
        model: 'happywan', content: [{ type: 'text', text: 'dawn' }], ratio: 'adaptive', resolution: '720p', duration: 5,
        model_parameters: { generate_audio: true, output_format: 'mp4' }, aigc_watermark: false, generate_tail_frame: false,
    } });
});

it('allows only the last frame without duplicating it as the first, and keeps a fixed ratio and seed zero', async () => {
    const settings = { ...happyWan.settings, veoFramesMode: true, ratio: '21:9', duration: '2s', resolution: '1080P',
        wanAudio: false, wanWatermark: true, metasoGenerateTailFrame: true, seed: 0 };
    const request = await prepareMetasoH3Request({
        node: { ...node, settings }, prompt: 'finish', refImages: ['end.png'], endPort: 'end.png',
    }, connection);
    expect(request.payload).toMatchObject({ duration: 2, resolution: '1080p', ratio: '21:9', aigc_watermark: true, generate_tail_frame: true,
        model_parameters: { generate_audio: false, seed: 0 }, content: [
            { type: 'text', text: 'finish' }, { type: 'image_url', role: 'last_frame', image_url: { url: 'resolved:end.png' } },
        ] });
    expect(uploadMock).toHaveBeenCalledTimes(1);
});

it('allows audio alone and enforces the HappyWan reference limits before uploading', async () => {
    const input = { node: { ...happyWan, settings: { ...happyWan.settings, duration: '45s' } }, prompt: 'listen', refImages: ['a.mp3'] };
    expect((await prepareMetasoH3Request(input, connection)).payload).toMatchObject({
        duration: 45, content: [{ type: 'text' }, { role: 'reference_audio' }],
    });
    const refs = (type: string, count: number) => Array.from({ length: count }, (_, i) => `${i}.${type}`);
    const refImages = [...refs('png', 50), ...refs('mp4', 10), ...refs('mp3', 10)];
    const request = await prepareMetasoH3Request({ ...input, refImages }, connection);
    expect(request.payload.content).toHaveLength(71);
    uploadMock.mockClear();
    for (const extra of ['extra.png', 'extra.mp4', 'extra.mp3']) {
        await expect(prepareMetasoH3Request({ ...input, refImages: [...refImages, extra] }, connection)).rejects.toThrow('50 张图片');
    }
    expect(uploadMock).not.toHaveBeenCalled();
});

it('rejects unsupported HappyWan combinations and invalid seeds before upload', async () => {
    const input = { node: happyWan, prompt: 'test', refImages: ['ref.png'] };
    for (const invalid of [{ metasoMixedReferences: true }, { metasoRegenerationMode: 'task' as const },
        { seed: -1 }, { seed: 2147483648 }, { seed: 0.5 }]) {
        await expect(prepareMetasoH3Request({ ...input, node: { ...node, settings: { ...happyWan.settings, ...invalid } } }, connection)).rejects.toThrow('HappyWan');
    }
    await expect(prepareMetasoH3Request(input, connection, 'context-ir')).rejects.toThrow('不支持');
    const frames = { ...happyWan, settings: { ...happyWan.settings, veoFramesMode: true } };
    await expect(prepareMetasoH3Request({ ...input, node: frames, startPort: 'first.png', audioPort: 'a.mp3' }, connection)).rejects.toThrow('混用');
    expect(uploadMock).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
});

it('uses a fresh signed HappyWan URL for JPEG downloads without changing the signature', async () => {
    const base = `${connection.baseUrl}/v2/video_generation/123`;
    const signature = '?expires=9999&signature=a%2Bb%3D';
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ task: { status: 'succeeded', content: { url: base + '/content' + signature } } })));
    expect(await getMetasoTailFrameUrl(connection, '123')).toBe(base + '/last-frame' + signature);
    expect(fetchMock.mock.calls[0][0]).toBe(`${connection.baseUrl}/v2/query/video_generation/123`);
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ task: { status: 'running' } })));
    await expect(getMetasoTailFrameUrl(connection, '123')).rejects.toThrow('尾帧');
});

it('preserves frame order and accepts the largest seed for Metaso HappyWan', async () => {
    const settings = { ...happyWan.settings, veoFramesMode: true, duration: '60s', seed: 2147483647, resolution: '480p' };
    const request = await prepareMetasoH3Request({
        node: { ...node, settings }, prompt: 'motion', refImages: [], startPort: 'first.png', endPort: 'last.png',
    }, connection);
    expect(request.payload).toMatchObject({ duration: 45, resolution: '480p', ratio: 'adaptive', model_parameters: { seed: 2147483647 },
        content: [{ type: 'text' }, { role: 'first_frame' }, { role: 'last_frame' }] });
});

it('accepts 30 images for Seedance 2.5 and rejects the 31st before uploading', async () => {
    const input = { node: { ...node, settings: { model: 'seedance-2.5-metaso' } }, prompt: 'test', refImages: Array.from({ length: 30 }, (_, i) => `${i}.png`) };
    const request = await prepareMetasoH3Request(input, connection);
    expect(request.payload.content).toHaveLength(31);
    uploadMock.mockClear();
    await expect(prepareMetasoH3Request({ ...input, refImages: [...input.refImages, 'extra.png'] }, connection)).rejects.toThrow('30 张图片');
    expect(uploadMock).not.toHaveBeenCalled();
});

it('rejects H3-only operations for Seedance before submitting or uploading', async () => {
    const input = { node: { ...node, settings: { model: 'seedance-2.0-metaso', metasoRegenerationMode: 'task' as const } }, prompt: 'test', refImages: ['ref.png'] };
    await expect(prepareMetasoH3Request(input, connection)).rejects.toThrow('不支持');
    expect(fetchMock).not.toHaveBeenCalled();
    expect(uploadMock).not.toHaveBeenCalled();
});
