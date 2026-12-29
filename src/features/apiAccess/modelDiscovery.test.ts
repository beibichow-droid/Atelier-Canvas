import { afterEach, expect, it, vi } from 'vitest';
import { fetchWithTauriProxy } from '../../utils/tauriProxy';
import { createProvider, providerModelsUrl } from './providerConfig';
import { fetchProviderModels, parseModelList, SUPPLEMENTAL_CATALOG_TIMEOUT_MS } from './modelDiscovery';
vi.mock('../../utils/tauriProxy', () => ({ fetchWithTauriProxy: vi.fn() }));
afterEach(() => { vi.useRealTimers(); vi.mocked(fetchWithTauriProxy).mockReset(); });

const testProvider = () => ({ ...createProvider(), url: 'https://fixture.invalid', key: 'fixture-key' });
const json = (value: unknown) => new Response(JSON.stringify(value));

it('模型目录保留 ID 中的空格，兼容对象、字符串及 models 前缀', () => {
    const rows = parseModelList({ data: [{ id: ' Nano Banana 2 ', display_name: '香蕉 2' }, { model_name: 'Nano  Banana  2' }, { name: 'models/Nano Banana Pro' }] });
    expect(rows.find((row) => row.id === 'Nano Banana 2')?.name).toBe('香蕉 2');
    expect(new Set(rows.map((row) => row.id))).toEqual(new Set(['Nano Banana 2', 'Nano  Banana  2', 'Nano Banana Pro']));
    expect(parseModelList([' Nano Banana 2 '])[0].id).toBe('Nano Banana 2');
});

it('先发布主目录；慢补充请求独立超时，不丢失已获取模型', async () => {
    vi.useFakeTimers();
    const progress = vi.fn(), warning = vi.fn();
    vi.mocked(fetchWithTauriProxy).mockImplementation(async (url, init) => {
        if (String(url).endsWith('/v1/models')) return json({ data: [{ id: 'gpt-image-2' }] });
        return new Promise<Response>((_, reject) => init!.signal!.addEventListener('abort', () => reject(init!.signal!.reason), { once: true }));
    });
    let finished = false;
    const pending = fetchProviderModels(testProvider(), '', new AbortController().signal, { onProgress: progress, onWarning: warning }).then((rows) => { finished = true; return rows; });
    await vi.advanceTimersByTimeAsync(1);
    expect(progress.mock.calls[0][0][0].id).toBe('gpt-image-2');
    expect(finished).toBe(false);
    await vi.advanceTimersByTimeAsync(SUPPLEMENTAL_CATALOG_TIMEOUT_MS);
    expect((await pending).map((m) => m.id)).toEqual(['gpt-image-2']);
    expect(warning).toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
});

it('取消会传到所有补充请求，取消后不再发布结果', async () => {
    vi.useFakeTimers();
    const progress = vi.fn(), controller = new AbortController();
    const pendingSignals: AbortSignal[] = [];
    vi.mocked(fetchWithTauriProxy).mockImplementation(async (url, init) => {
        if (String(url).endsWith('/v1/models')) return json({ data: ['gpt-test'] });
        pendingSignals.push(init!.signal!);
        return new Promise<Response>((_, reject) => init!.signal!.addEventListener('abort', () => reject(init!.signal!.reason), { once: true }));
    });
    const pending = fetchProviderModels(testProvider(), '', controller.signal, { onProgress: progress });
    const rejected = expect(pending).rejects.toBe('cancel');
    await vi.advanceTimersByTimeAsync(1);
    controller.abort('cancel');
    await rejected;
    expect(pendingSignals.length).toBeGreaterThan(0);
    expect(pendingSignals.every((signal) => signal.aborted)).toBe(true);
    expect(progress).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
});

it('不能取消的原生代理也不阻挡超时，迟到结果不重新写入目录', async () => {
    vi.useFakeTimers();
    const progress = vi.fn();
    let finish: (response: Response) => void = () => {};
    vi.mocked(fetchWithTauriProxy).mockImplementation(async (url) => {
        if (String(url).endsWith('/v1/models')) return json({ data: ['gpt-test'] });
        if (String(url).endsWith('/api/pricing')) return new Promise<Response>((resolve) => { finish = resolve; });
        return new Response('', { status: 404 });
    });
    const pending = fetchProviderModels(testProvider(), '', new AbortController().signal, { onProgress: progress });
    await vi.advanceTimersByTimeAsync(SUPPLEMENTAL_CATALOG_TIMEOUT_MS + 1);
    expect((await pending).map((row) => row.id)).toEqual(['gpt-test']);
    finish(json({ data: ['late-model'] }));
    await vi.advanceTimersByTimeAsync(1);
    expect(progress).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
});

it('标准目录 404 时尝试同源备用路径，401/403/429 不做备用探测', async () => {
    const mock = vi.mocked(fetchWithTauriProxy), warning = vi.fn();
    mock.mockImplementation(async (url) => String(url).endsWith('/proxy/models') ? json({ data: ['gpt-test'] }) : new Response('', { status: 404 }));
    const rows = await fetchProviderModels({ ...testProvider(), url: 'https://fixture.invalid/proxy/v1' }, '', new AbortController().signal, { onWarning: warning, includeSupplemental: false });
    expect(rows[0].id).toBe('gpt-test');
    expect(mock.mock.calls.map(([url]) => url)).toEqual(['https://fixture.invalid/proxy/v1/models', 'https://fixture.invalid/proxy/models']);
    expect(warning).toHaveBeenCalled();
    for (const status of [401, 403, 429]) {
        mock.mockReset().mockResolvedValue(new Response('', { status }));
        await expect(fetchProviderModels(testProvider(), '', new AbortController().signal)).rejects.toThrow(String(status));
        expect(mock).toHaveBeenCalledTimes(1);
    }
});

it('New API 主目录不存在时从已知同源目录发现模型', async () => {
    const mock = vi.mocked(fetchWithTauriProxy);
    mock.mockImplementation(async (url) => String(url).endsWith('/api/models') ? json({ data: ['gpt-test'] }) : new Response('', { status: 404 }));
    const rows = await fetchProviderModels({ ...testProvider(), kind: 'new-api' }, '', new AbortController().signal, { includeSupplemental: false });
    expect(rows[0]).toMatchObject({ id: 'gpt-test', catalogSource: 'primary' });
    expect(mock.mock.calls.every(([url]) => new URL(String(url)).origin === 'https://fixture.invalid')).toBe(true);
});

it('后续分页失败保留第一批并提示不完整，不发送生成请求', async () => {
    const mock = vi.mocked(fetchWithTauriProxy), warning = vi.fn(), progress = vi.fn();
    mock.mockImplementation(async (url) => String(url).includes('page_no=') ? new Response('', { status: 503 }) : json({ data: ['gpt-test'], total: 2, page_size: 1 }));
    const rows = await fetchProviderModels(testProvider(), '', new AbortController().signal, { onWarning: warning, onProgress: progress, includeSupplemental: false });
    expect(rows).toHaveLength(1);
    expect(progress).toHaveBeenCalled(); expect(warning).toHaveBeenCalled();
    expect(mock.mock.calls.every(([, init]) => init?.method === 'GET')).toBe(true);
});

it('读取目录不把全局 Key 发送给独立地址，公开目录也不带 Key', async () => {
    const mock = vi.mocked(fetchWithTauriProxy);
    mock.mockImplementation(async () => json({ data: [] }));
    await fetchProviderModels({ ...testProvider(), key: '' }, 'global-fixture', new AbortController().signal, { globalBaseUrl: 'https://other.invalid', includeSupplemental: false });
    expect(mock.mock.calls[0][1]?.headers).not.toHaveProperty('Authorization');
    mock.mockClear();
    await fetchProviderModels({ ...testProvider(), key: '' }, 'global-fixture', new AbortController().signal, { globalBaseUrl: 'https://fixture.invalid/v1', includeSupplemental: false });
    expect(mock.mock.calls[0][1]?.headers).toHaveProperty('Authorization', 'Bearer global-fixture');
});

it('图片输入不等于图片生成；输出类型、明确生成能力和手动类别优先', () => {
    const rows = parseModelList({ data: [
        { id: 'gpt-vision', modalities: ['text', 'image'], capabilities: { vision: true, image_generation: false }, output_modalities: ['text'] },
        { id: 'unfamiliar', modalities: ['image'] },
        { id: 'custom-drawing', capabilities: { image_generation: true } },
        { id: 'image-named-chat', output_modalities: ['text'] },
        { id: 'explicit', primaryType: 'image', output_modalities: ['text'] },
    ] });
    expect(Object.fromEntries(rows.map((row) => [row.id, row.kind]))).toEqual({ 'gpt-vision': 'Chat', unfamiliar: 'Unknown', 'custom-drawing': 'Image', 'image-named-chat': 'Chat', explicit: 'Image' });
});
it('原生目录去掉 models 前缀，按元数据分类并保留未知类别', () => {
    expect(parseModelList({ models: [{ name: 'models/gemini-image', supportedGenerationMethods: ['generateContent'] }, { name: 'models/gemini-text', supportedGenerationMethods: ['generateContent'] }, { name: 'strange' }] }).map((m) => [m.id, m.kind])).toEqual([['gemini-image', 'Image'], ['gemini-text', 'Chat'], ['strange', 'Unknown']]);
    expect(parseModelList({ data: [{ id: 'vendor/x', architecture: { output_modalities: ['video'] } }] })[0]).toMatchObject({ kind: 'Video', group: 'vendor' });
});
it('识别 New API、百炼和对象目录，以及 model_name 字段', () => {
    expect(parseModelList({ data: { models: [{ model_name: 'gpt-4o' }, { model: 'claude-3' }] } }).map((m) => m.id)).toEqual(['claude-3', 'gpt-4o']);
    expect(parseModelList({ output: { models: [{ id: 'qwen-plus' }], total: 1 } }).map((m) => m.id)).toEqual(['qwen-plus']);
    expect(parseModelList({ models: { 'gpt-image': { displayName: 'GPT Image' } } })[0]).toMatchObject({ id: 'gpt-image', name: 'GPT Image', kind: 'Image' });
});
it('从公开目录覆盖和定价映射里取出模型', () => {
    const rows = parseModelList({
        customModels: [{ id: 'glm-5.2', name: 'GLM 5.2', maker: 'Zhipu', primaryType: 'text' }],
        modelGroups: { o1: ['default'], 'glm-5.2': ['default'], gone: ['default'] },
        deletedModels: { gone: true },
        pricing: { models: { 'kling-v3': { quotaType: 1 } } },
        model_ratio: { 'gpt-4o': 15 },
    });
    expect(rows.find((m) => m.id === 'glm-5.2')).toMatchObject({ name: 'GLM 5.2', kind: 'Chat', group: 'Zhipu', channelGroups: ['default'] });
    expect(rows.find((m) => m.id === 'o1')?.channelGroups).toEqual(['default']);
    expect(rows.map((m) => m.id).sort()).toEqual(['glm-5.2', 'gpt-4o', 'kling-v3', 'o1']);
});
it('原生版本根地址不重复拼接', () => {
    expect(providerModelsUrl({ ...createProvider(), url: 'https://fixture.invalid/v1beta', modelsPath: '/v1beta/models' })).toBe('https://fixture.invalid/v1beta/models');
    expect(providerModelsUrl({ ...createProvider(), url: 'https://fixture.invalid/openai/v1', modelsPath: '/openai/v1/models' })).toBe('https://fixture.invalid/openai/v1/models');
});
it('Gemini 和 Anthropic 目录使用原生鉴权，并读取下一页去重', async () => {
    for (const kind of ['gemini', 'anthropic'] as const) {
        const mock = vi.mocked(fetchWithTauriProxy); mock.mockReset();
        mock.mockResolvedValueOnce(new Response(JSON.stringify({ data: [{ id: 'first' }], ...(kind === 'gemini' ? { nextPageToken: 'next' } : { has_more: true, last_id: 'first' }) })));
        mock.mockResolvedValueOnce(new Response(JSON.stringify({ data: [{ id: 'first' }, { id: 'second' }] })));
        const signal = new AbortController().signal;
        const rows = await fetchProviderModels({ ...createProvider(), kind, url: 'https://fixture.invalid', key: 'fixture-key' }, '', signal);
        expect(rows).toHaveLength(2); expect(mock.mock.calls[1][0]).toContain(kind === 'gemini' ? 'pageToken=next' : 'after_id=first');
        expect(mock.mock.calls[0][1]?.headers).toHaveProperty(kind === 'gemini' ? 'x-goog-api-key' : 'x-api-key', 'fixture-key');
        expect(mock.mock.calls[1][1]?.signal?.aborted).toBe(false);
    }
});
it('OpenAI 兼容目录按 page_no 拉完，并合并定价表多出的模型', async () => {
    const mock = vi.mocked(fetchWithTauriProxy); mock.mockReset();
    mock.mockResolvedValue(new Response('no', { status: 404 }));
    mock.mockResolvedValueOnce(new Response(JSON.stringify({ data: { models: [{ id: 'a' }, { id: 'b' }], total: 4, page_no: 1, page_size: 2 } })));
    mock.mockResolvedValueOnce(new Response(JSON.stringify({ data: { models: [{ id: 'c' }, { id: 'd' }], total: 4, page_no: 2, page_size: 2 } })));
    mock.mockResolvedValueOnce(new Response(JSON.stringify({ data: [{ model_name: 'e' }, { model_name: 'a' }] })));
    const rows = await fetchProviderModels({ ...createProvider(), url: 'https://fixture.invalid', key: 'fixture-key' }, '', new AbortController().signal);
    expect(rows.map((m) => m.id)).toEqual(['a', 'b', 'c', 'd', 'e']);
    expect(mock.mock.calls[1][0]).toContain('page_no=2');
    expect(mock.mock.calls[2][0]).toBe('https://fixture.invalid/api/pricing');
});
it('定价表失败时仍保留已拉取的模型', async () => {
    const mock = vi.mocked(fetchWithTauriProxy); mock.mockReset();
    mock.mockResolvedValue(new Response('no', { status: 404 }));
    mock.mockResolvedValueOnce(new Response(JSON.stringify({ data: [{ id: 'kept' }] })));
    const rows = await fetchProviderModels({ ...createProvider(), kind: 'new-api', url: 'https://fixture.invalid', key: 'k' }, '', new AbortController().signal);
    expect(rows).toEqual([{ id: 'kept', name: 'kept', kind: 'Unknown', group: '其他', catalogSource: 'primary' }]);
});
it('api 子域会合并网站公开目录覆盖', async () => {
    const mock = vi.mocked(fetchWithTauriProxy); mock.mockReset();
    mock.mockImplementation(async (url) => {
        if (String(url).endsWith('/v1/models')) return new Response(JSON.stringify({ data: [{ id: 'gpt-image-2' }] }));
        if (String(url).includes('/api/web/catalog-overrides')) return new Response(JSON.stringify({ customModels: [{ id: 'kling-v3', name: 'Kling 3', maker: 'Kling', primaryType: 'video' }], modelGroups: { 'gpt-5.2': ['default'] } }));
        return new Response('no', { status: 404 });
    });
    const rows = await fetchProviderModels({ ...createProvider(), url: 'https://api.fixture.invalid', key: 'k' }, '', new AbortController().signal);
    expect(rows.map((m) => m.id).sort()).toEqual(['gpt-5.2', 'gpt-image-2', 'kling-v3']);
    expect(rows.find((m) => m.id === 'gpt-image-2')?.catalogSource).toBe('primary');
    expect(rows.find((m) => m.id === 'kling-v3')).toMatchObject({ kind: 'Video', group: 'Kling', catalogSource: 'public' });
    expect(rows.find((m) => m.id === 'gpt-5.2')?.catalogSource).toBe('public');
    expect(mock.mock.calls.some(([url, init]) => String(url).includes('/api/web/catalog-overrides') && !(init?.headers as Record<string, string>)?.Authorization)).toBe(true);
});
