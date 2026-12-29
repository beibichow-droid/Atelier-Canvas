import { createServer, type Server } from 'node:http';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiService } from '../../services/api.service';
import { resolveSunoGenerationPlan } from './sunoGenerationAdapter';
import { executeSunoGeneration, type SunoCompletedResult } from './sunoGenerationExecution';

type Step = { method: string; path: string; body: unknown; status?: number };
type Request = { method: string; path: string; body: unknown; auth?: string; contentType?: string };
const realFetch = globalThis.fetch;
let server: Server, origin: string, steps: Step[], requests: Request[], unexpected: string[];
beforeEach(async () => {
    steps = []; requests = []; unexpected = [];
    server = createServer(async (request, response) => {
        let text = '';
        for await (const chunk of request) text += chunk;
        requests.push({ method: request.method || '', path: request.url || '', body: text ? JSON.parse(text) : null,
            auth: request.headers.authorization, contentType: request.headers['content-type'] });
        const step = steps.shift();
        if (!step || step.method !== request.method || step.path !== request.url) {
            unexpected.push(`${request.method} ${request.url}`);
            response.writeHead(500).end('回放请求顺序错误'); return;
        }
        response.writeHead(step.status || 200, { 'Content-Type': 'application/json' });
        response.end(JSON.stringify(step.body));
    });
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('回放服务器没有端口');
    origin = `http://127.0.0.1:${address.port}`;
    // 只转发测试域名到回环地址；绝不回退到真实模型网络。
    vi.stubGlobal('fetch', (input: string | URL | globalThis.Request, init?: RequestInit) => {
        const url = new URL(typeof input === 'string' || input instanceof URL ? input : input.url);
        if (!['relay.invalid', 'api.sunoapi.org'].includes(url.hostname)) throw new Error('回放阻止外部请求');
        return realFetch(`${origin}${url.pathname}${url.search}`, init);
    });
});
afterEach(async () => {
    vi.unstubAllGlobals();
    server.closeAllConnections();
    await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    expect(unexpected).toEqual([]);
    expect(steps).toEqual([]);
});

const song = (id = 'main', status = 'complete') => ({ id, title: id, status, audio_url: `https://audio.invalid/${id}.mp3` });
function plan(settings: Record<string, unknown> = {}) {
    const result = resolveSunoGenerationPlan({ prompt: '中文歌曲', settings: {
        mode: 'custom', model: 'suno-v6', lyrics: '[Verse]\n回家的路', tags: 'pop', title: '小夜曲', ...settings,
    } });
    if (!result.ok) throw new Error(result.error);
    return result.plan;
}
function harness(baseUrl = 'https://relay.invalid') {
    const queue: Array<{ delay: number; run: () => Promise<void> }> = [];
    const completed = vi.fn<(result: SunoCompletedResult) => void>(), failed = vi.fn(), progress = vi.fn();
    const submitted = vi.fn(() => ({ scheduleKey: 'suno:replay', completed, failed, progress }));
    const api = new ApiService(baseUrl, 'fixture-token');
    const services = { request: <T>(run: () => Promise<T>) => run(),
        schedule: (_key: string, delay: number, run: () => Promise<void>) => { queue.push({ delay, run }); },
        yieldToInteraction: async () => {}, isHidden: () => false };
    const start = (extra: Partial<Parameters<typeof executeSunoGeneration>[0]> = {}) => executeSunoGeneration({
        api, plan: plan(), existingRemoteTaskId: '', canSubmit: () => true, submitted, services, ...extra,
    });
    const settledPoll = () => vi.waitFor(() => expect(queue.length + completed.mock.calls.length + failed.mock.calls.length).toBeGreaterThan(0));
    const next = async () => { await settledPoll(); const entry = queue.shift(); if (!entry) throw new Error('没有待执行轮询'); await entry.run(); return entry; };
    return { api, start, queue, completed, failed, progress, submitted, services, settledPoll, next };
}

describe('Suno 执行层真实 HTTP 协议回放', () => {
    it('官方 JSON 字段、鉴权和中间态不变，乱序双曲原样交给发布层选择主曲', async () => {
        steps.push({ method: 'POST', path: '/api/v1/generate', body: { code: 200, data: { taskId: 'official-task' } } },
            { method: 'GET', path: '/api/v1/generate/record-info?taskId=official-task', body: { code: 200, data: { status: 'FIRST_SUCCESS', response: { sunoData: [song()] } } } },
            { method: 'GET', path: '/api/v1/generate/record-info?taskId=official-task', body: { code: 200, data: { status: 'SUCCESS', response: { sunoData: [{ ...song('alternate'), batch_index: 1 }, { ...song(), batch_index: 0 }] } } } });
        const h = harness('https://api.sunoapi.org');
        await h.start({ plan: plan() }); await h.settledPoll();
        expect(h.completed).not.toHaveBeenCalled(); expect(h.progress).toHaveBeenCalledWith(70);
        const scheduled = await h.next();
        expect(scheduled.delay).toBeGreaterThan(0);
        expect(h.completed).toHaveBeenCalledWith({ kind: 'songs', songs: [expect.objectContaining({ id: 'alternate' }), expect.objectContaining({ id: 'main' })] });
        expect(requests[0]).toMatchObject({ method: 'POST', path: '/api/v1/generate', auth: 'Bearer fixture-token', contentType: 'application/json',
            body: { customMode: true, instrumental: false, model: 'V6', prompt: '[Verse]\n回家的路', style: 'pop', title: '小夜曲' } });
        expect(Object.keys(requests[0].body as object).sort()).toEqual(['callBackUrl', 'customMode', 'instrumental', 'model', 'prompt', 'style', 'title'].sort());
        await scheduled.run(); expect(h.completed).toHaveBeenCalledTimes(1); expect(requests).toHaveLength(3);
    });

    it.each(['GENERATE_AUDIO_FAILED', 'SENSITIVE_WORD_ERROR', 'FAILED'])('失败态 %s 带残余 URL 也只失败一次', async status => {
        steps.push({ method: 'POST', path: '/suno/generate', body: { data: 'failed-task' } },
            { method: 'GET', path: '/suno/fetch/failed-task', body: { data: { status, fail_reason: '供应商拒绝', data: [song()] } } });
        const h = harness(); await h.start(); await h.settledPoll();
        expect(h.failed).toHaveBeenCalledWith('供应商拒绝'); expect(h.completed).not.toHaveBeenCalled(); expect(h.queue).toHaveLength(0);
    });

    it('查询 HTTP 失败只重试 GET，成功但无可播放 URL 继续等待，收费 POST 只有一次', async () => {
        steps.push({ method: 'POST', path: '/suno/generate', body: { data: 'retry-task' } },
            { method: 'GET', path: '/suno/fetch/retry-task', status: 503, body: { message: '稍后重试' } },
            { method: 'GET', path: '/suno/fetch/retry-task', body: { data: { status: 'SUCCESS', data: [{ id: 'empty', status: 'complete' }] } } },
            { method: 'GET', path: '/suno/fetch/retry-task', body: { data: { status: 'SUCCESS', data: [song()] } } });
        const h = harness(); await h.start(); await h.next(); expect(h.completed).not.toHaveBeenCalled();
        await h.next(); expect(h.completed).toHaveBeenCalledTimes(1);
        expect(requests.filter(request => request.method === 'POST')).toHaveLength(1);
        expect(requests[0].body).toEqual({ prompt: '[Verse]\n回家的路', mv: 'chirp-hawk', title: '小夜曲', tags: 'pop', make_instrumental: false });
    });

    it.each([
        ['suno-v6', 'chirp-hawk'],
        ['suno-v6-wild', 'chirp-hawk-wild'],
        ['suno-v6-mini', 'chirp-goose'],
        ['suno-v5.5', 'chirp-hawk'],
    ])('第三方 %s 只改 mv=%s，其余 /suno/generate 字段不变', async (model, mv) => {
        steps.push({ method: 'POST', path: '/suno/generate', body: { data: 'mv-task' } },
            { method: 'GET', path: '/suno/fetch/mv-task', body: { data: { status: 'SUCCESS', data: [song()] } } });
        const h = harness();
        await h.start({ plan: plan({ model }) }); await h.settledPoll();
        expect(requests[0].body).toEqual({ prompt: '[Verse]\n回家的路', mv, title: '小夜曲', tags: 'pop', make_instrumental: false });
        expect(h.completed).toHaveBeenCalledTimes(1);
    });

    it.each(['SUCCESS', 'FAILED'])('终态 %s 发布同步异常后仍可重查恢复，不重发创建请求', async status => {
        const result = { data: { status, fail_reason: '供应商失败', data: [song()] } };
        steps.push({ method: 'POST', path: '/suno/generate', body: { data: 'publish-retry' } },
            { method: 'GET', path: '/suno/fetch/publish-retry', body: result },
            { method: 'GET', path: '/suno/fetch/publish-retry', body: result });
        const h = harness();
        const observer = status === 'SUCCESS' ? h.completed : h.failed;
        observer.mockImplementationOnce(() => { throw new Error('发布暂时失败'); });
        await h.start();
        await vi.waitFor(() => expect(h.queue).toHaveLength(1));
        const scheduled = await h.next();
        expect(observer).toHaveBeenCalledTimes(2);
        await scheduled.run();
        expect(observer).toHaveBeenCalledTimes(2);
        expect(requests.filter(request => request.method === 'POST')).toHaveLength(1);
        expect(h.queue).toHaveLength(0);
    });

    it('续写已提交任务只查询，保留官方任务 ID 编码', async () => {
        steps.push({ method: 'GET', path: '/api/v1/generate/record-info?taskId=old%2Ftask', body: { data: { status: 'SUCCESS', data: [song()] } } });
        const h = harness('https://api.sunoapi.org');
        await h.start({ plan: plan({ mode: 'extend', continueClipId: 'source' }), existingRemoteTaskId: 'old/task' }); await h.settledPoll();
        expect(h.completed).toHaveBeenCalledTimes(1); expect(requests.map(request => request.method)).toEqual(['GET']);
    });

    it.each([
        ['https://relay.invalid', '/suno/submit/music', { task: 'extend', continue_clip_id: 'source', continue_at: 35 }],
        ['https://api.sunoapi.org', '/api/v1/generate/extend', { audioId: 'source', continueAt: 35, defaultParamFlag: true }],
    ])('续写 %s 保留原提交端点与字段', async (base, path, fields) => {
        const poll = base.includes('sunoapi') ? '/api/v1/generate/record-info?taskId=extended' : '/suno/fetch/extended';
        steps.push({ method: 'POST', path, body: { data: 'extended' } }, { method: 'GET', path: poll, body: { data: { status: 'SUCCESS', data: [song()] } } });
        const h = harness(base); await h.start({ plan: plan({ mode: 'extend', continueClipId: 'source', continueAt: 35 }) }); await h.settledPoll();
        expect(requests[0].body).toMatchObject(fields); expect(h.completed).toHaveBeenCalledTimes(1);
    });

    it.each([
        ['https://relay.invalid', '/suno/generate', { task: 'cover', cover_clip_id: 'source' }],
        ['https://api.sunoapi.org', '/api/v1/generate/upload-cover', { uploadUrl: 'https://audio.invalid/reference.wav', customMode: true }],
    ])('翻唱 %s 保留素材引用及参数', async (base, path, fields) => {
        const poll = base.includes('sunoapi') ? '/api/v1/generate/record-info?taskId=covered' : '/suno/fetch/covered';
        steps.push({ method: 'POST', path, body: { data: 'covered' } }, { method: 'GET', path: poll, body: { data: { status: 'SUCCESS', data: [song()] } } });
        const h = harness(base); await h.start({ plan: plan({ refAudioUsage: 'cover', continueClipId: 'source', continueAudioPublicUrl: 'https://audio.invalid/reference.wav' }) }); await h.settledPoll();
        expect(requests[0].body).toMatchObject(fields); expect(h.completed).toHaveBeenCalledTimes(1);
    });

    it('直接 clip 列表走 feed，部分歌曲就绪保持旧行为且不把流式片段发布为完成', async () => {
        steps.push({ method: 'POST', path: '/suno/generate', body: { clips: [{ id: 'a' }, { id: 'b' }] } },
            { method: 'GET', path: '/suno/feed/a,b', body: [song('a', 'streaming'), song('b')] });
        const h = harness(); await h.start(); await h.settledPoll();
        expect(h.completed).toHaveBeenCalledWith({ kind: 'songs', songs: [song('b')] });
        expect(h.submitted).toHaveBeenCalledWith({ clipIds: ['a', 'b'] });
    });

    it('feed 分离等待两条 complete，保留人声与伴奏识别及查询顺序', async () => {
        steps.push({ method: 'POST', path: '/suno/generate', body: { clips: [{ id: 'i' }, { id: 'v' }] } },
            { method: 'GET', path: '/suno/feed/i,v', body: [song('Instrumental'), song('Vocals', 'streaming')] },
            { method: 'GET', path: '/suno/feed/i,v', body: [song('Instrumental'), song('Vocals')] });
        const h = harness(); await h.start(); await h.next();
        expect(h.completed).toHaveBeenCalledWith({ kind: 'stems', source: 'feed', vocals: song('Vocals'), instrumental: song('Instrumental') });
    });

    it('后台分离走 v1/tasks，按 metadata 识别分组', async () => {
        const vocals = { ...song('a'), metadata: { stem_type_group_name: 'Vocals' } };
        const instrumental = { ...song('b'), metadata: { stem_type_group_name: 'Instrumental' } };
        steps.push({ method: 'GET', path: '/v1/tasks/split', body: { status: 'SUCCESS', progress: '100%', data: [instrumental, vocals] } });
        const h = harness(); await h.start({ plan: plan({ mode: 'extend', continueClipId: 'source' }), existingRemoteTaskId: 'split', splitTaskId: 'split' }); await h.settledPoll();
        expect(h.completed).toHaveBeenCalledWith({ kind: 'stems', source: 'record', vocals, instrumental });
    });

    it('派发前失效不联网，创建请求失败不自动重发', async () => {
        const h = harness(); await h.start({ canSubmit: () => false }); expect(requests).toHaveLength(0);
        steps.push({ method: 'POST', path: '/suno/generate', status: 503, body: { error: '创建失败' } });
        await expect(h.start()).rejects.toThrow('HTTP 503'); expect(requests).toHaveLength(1);
        expect(h.queue).toHaveLength(0); expect(h.submitted).not.toHaveBeenCalled();
    });

    it('120 次未完成后超时，仅重试查询', async () => {
        steps.push({ method: 'POST', path: '/suno/generate', body: { data: 'pending' } });
        for (let index = 0; index < 120; index++) steps.push({ method: 'GET', path: '/suno/fetch/pending', body: { data: { status: 'PENDING' } } });
        const h = harness(); await h.start();
        for (let index = 0; index < 120; index++) await h.next();
        expect(h.failed).toHaveBeenCalledWith('生成超时'); expect(h.queue).toHaveLength(0);
        expect(requests.filter(request => request.method === 'POST')).toHaveLength(1);
    });
});
