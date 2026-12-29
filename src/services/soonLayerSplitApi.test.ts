import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { runSoonLayerSplit } from './soonLayerSplitApi';
import { fetchWithTauriProxy } from '../utils/tauriProxy';
import { generationPollScheduler } from '../utils/pollScheduler';
import { isPollingCancelledForTask } from '../hooks/useGeneration/generationTaskLifecycle';

vi.mock('../utils/tauriProxy', () => ({ fetchWithTauriProxy: vi.fn() }));
vi.mock('../utils/pollScheduler', () => ({ generationPollScheduler: { wait: vi.fn().mockResolvedValue(undefined) } }));
vi.mock('../utils/pollRequestGate', () => ({
    runGenerationPollRequestOrDemote: (_lane: unknown, run: (signal: AbortSignal) => unknown) => run(new AbortController().signal),
}));
vi.mock('../hooks/useGeneration/generationTaskLifecycle', () => ({
    API_POLL_TIMEOUT_MS: 1_200_000,
    isPollingCancelledForTask: vi.fn().mockReturnValue(false),
}));

const input = { imageUrl: 'https://cdn.example/source.png', prompt: ' 拆出人物 ', apiKey: 'sk-soon_test', baseUrl: 'https://api-hk.soonstudio.ai/v1' };
const urls = ['https://cdn.example/base.png', 'https://cdn.example/person.png'];
const response = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const request = vi.mocked(fetchWithTauriProxy);
beforeEach(() => vi.clearAllMocks());
afterEach(() => vi.restoreAllMocks());

it('submits the exact Soon contract once, waits through queued/running, and returns every completed layer', async () => {
    request.mockResolvedValueOnce(response({ task_id: 'task/1', status: 'queued' }, 202))
        .mockResolvedValueOnce(response({ status: 'running', data: [{ url: 'https://cdn.example/preview.png' }] }))
        .mockResolvedValueOnce(response({ status: 'completed', data: urls.map(url => ({ url })) }));
    const onTaskId = vi.fn();
    expect(await runSoonLayerSplit({ ...input, onTaskId })).toEqual({ taskId: 'task/1', urls });
    expect(onTaskId).toHaveBeenCalledWith('task/1');
    expect(request).toHaveBeenCalledTimes(3);
    const [endpoint, options] = request.mock.calls[0];
    expect(endpoint).toBe('https://api-hk.soonstudio.ai/v1/images/edits?async=true');
    expect(options?.method).toBe('POST');
    expect(options?.headers).toEqual({ Authorization: 'Bearer sk-soon_test', 'Content-Type': 'application/json',
        'x-studio-channel-group': 'default', 'x-studio-request-model': 'seedream-v5.5/layer-decomposition' });
    expect(JSON.parse(String(options?.body))).toEqual({ model: 'seedream-v5.5/layer-decomposition', mode: 'layer-decomposition',
        prompt: '拆出人物', image: input.imageUrl, imageUrl: input.imageUrl, resolution: 'auto', outputFormat: 'png',
        watermark: 'false', maxImages: 30, textRecognition: 'false', optimizePromptMode: 'standard', response_format: 'url' });
    expect(request.mock.calls[1][0]).toBe('https://api-hk.soonstudio.ai/v1/images/tasks/task%2F1');
    expect(request.mock.calls[1][1]?.headers).toEqual(options?.headers);
    expect(request.mock.calls.filter(([, opts]) => opts?.method === 'POST')).toHaveLength(1);
});

it('accepts synchronous results and provides an automatic split prompt when blank', async () => {
    request.mockResolvedValueOnce(response({ data: urls.map(url => ({ url })) }));
    expect((await runSoonLayerSplit({ ...input, prompt: '' })).urls).toEqual(urls);
    expect(JSON.parse(String(request.mock.calls[0][1]?.body)).prompt).toContain('独立图层');
    expect(request).toHaveBeenCalledTimes(1);
});

it('keeps the chosen Key and channel group identical on submission and polling', async () => {
    request.mockResolvedValueOnce(response({ task_id: 'vip-task', status: 'queued' }))
        .mockResolvedValueOnce(response({ status: 'completed', data: urls.map(url => ({ url })) }));
    await runSoonLayerSplit({ ...input, apiKey: 'chosen-vip-key', channelGroup: 'vip' });
    for (const [, options] of request.mock.calls) {
        expect(options?.headers).toMatchObject({ Authorization: 'Bearer chosen-vip-key', 'x-studio-channel-group': 'vip' });
    }
});

it('reads the Soon nested task envelope, including wrapped OpenAI image results', async () => {
    request.mockResolvedValueOnce(response({ data: 'nested-task' }, 202))
        .mockResolvedValueOnce(response({ data: { status: 'SUCCESS', data: { data: urls.map(url => ({ url })) } } }));
    expect(await runSoonLayerSplit(input)).toEqual({ taskId: 'nested-task', urls });
});

it('reads all four layers from the real Soon SUCCESS data.urls response, not only its cover url', async () => {
    const layers = Array.from({ length: 4 }, (_, index) => `https://cdn.example/layer-${index}.png`);
    request.mockResolvedValueOnce(response({ task_id: 'completed-layer-task', status: 'queued' }))
        .mockResolvedValueOnce(response({ task_id: 'completed-layer-task', status: 'SUCCESS',
            data: { url: layers[0], urls: layers }, error: null, status_label: 'Success', language: 'en' }));
    expect(await runSoonLayerSplit(input)).toEqual({ taskId: 'completed-layer-task', urls: layers });
    expect(request.mock.calls.filter(([, options]) => options?.method === 'POST')).toHaveLength(1);
});

it('reports Soon FAILURE and nested fail_reason immediately', async () => {
    request.mockResolvedValueOnce(response({ data: { task_id: 'failed-task', status: 'FAILURE', fail_reason: '图片不可访问' } }));
    await expect(runSoonLayerSplit(input)).rejects.toThrow('图片不可访问');
    expect(request).toHaveBeenCalledTimes(1);
});

it.each(['data:image/png;base64,AA', 'http://cdn.example/a.png', 'https://localhost/a.png'])(
    'rejects non-public HTTPS input before submission: %s', async imageUrl => {
        await expect(runSoonLayerSplit({ ...input, imageUrl })).rejects.toThrow('公网 HTTPS');
        expect(request).not.toHaveBeenCalled();
    },
);

it('reports provider failure without resubmitting or downloading preview images', async () => {
    request.mockResolvedValueOnce(response({ task_id: 'failed-task', status: 'queued' }))
        .mockResolvedValueOnce(response({ status: 'failed', error: { message: '额度不足' }, data: [{ url: urls[0] }] }));
    await expect(runSoonLayerSplit(input)).rejects.toThrow('额度不足');
    expect(request).toHaveBeenCalledTimes(2);
});

it('rejects completed tasks without images and sanitizes HTML responses', async () => {
    request.mockResolvedValueOnce(response({ status: 'completed', task_id: 'empty' }));
    await expect(runSoonLayerSplit(input)).rejects.toThrow('未返回图片');
    request.mockResolvedValueOnce(new Response('<html>bad gateway</html>', { status: 502 }));
    await expect(runSoonLayerSplit(input)).rejects.toThrow('无效 JSON（HTTP 502）');
});

it('stops polling on cancellation and retains the remote task ID', async () => {
    request.mockResolvedValueOnce(response({ task_id: 'cancel-task', status: 'queued' }));
    vi.mocked(isPollingCancelledForTask).mockReturnValueOnce(true);
    const onTaskId = vi.fn();
    await expect(runSoonLayerSplit({ ...input, historyId: 'history-1', onTaskId })).rejects.toThrow('已停止查询');
    expect(onTaskId).toHaveBeenCalledWith('cancel-task');
    expect(request).toHaveBeenCalledTimes(1);
});

it('times out without creating another paid job', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(0);
    vi.mocked(generationPollScheduler.wait).mockImplementationOnce(async () => { vi.mocked(Date.now).mockReturnValue(1_200_001); });
    request.mockImplementation(async () => response({ task_id: 'slow-task', status: 'processing' }));
    await expect(runSoonLayerSplit(input)).rejects.toThrow('slow-task 可能仍在运行');
    expect(request.mock.calls.filter(([, opts]) => opts?.method === 'POST')).toHaveLength(1);
});
