import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const transport = vi.hoisted(() => ({ fetch: vi.fn() }));
vi.mock('../tauriProxy', () => ({ fetchWithTauriProxy: transport.fetch }));
vi.mock('../canvasDragState', async original => ({ ...await original<typeof import('../canvasDragState')>(), awaitCanvasViewportGestureIdle: async () => {} }));
vi.mock('../pollRequestGate', () => ({
    getStablePollDelay: () => 2000,
    readGenerationPollJson: (response: Response) => response.json(),
    runGenerationPollRequestOrDemote: (_lane: unknown, run: (signal: AbortSignal) => Promise<Response>) => run(new AbortController().signal),
}));
import { pollFalUntilImages, pollFalUntilVideo } from '../falComflyApi';
import { generationPollScheduler } from '../pollScheduler';

beforeEach(() => { vi.useFakeTimers(); transport.fetch.mockReset(); });
afterEach(() => { generationPollScheduler.dispose(); vi.useRealTimers(); });

it.each([pollFalUntilImages, pollFalUntilVideo])('closing a tool removes its poll wait and prevents further network requests (%#)', async poll => {
    transport.fetch.mockImplementation(async () => new Response(JSON.stringify({ status: 'IN_PROGRESS' })));
    const controller = new AbortController();
    const task = poll({ falPrefix: 'https://test.invalid/fal', apiKey: 'fixture', modelPath: 'model', submitData: { request_id: 'job' }, signal: controller.signal });
    const rejected = expect(task).rejects.toMatchObject({ name: 'AbortError' });
    for (let i = 0; i < 20; i++) await Promise.resolve();
    expect(transport.fetch).toHaveBeenCalledOnce();
    expect(generationPollScheduler.getStatus().scheduled).toBe(1);
    controller.abort();
    await rejected;
    expect(generationPollScheduler.getStatus().scheduled).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(transport.fetch).toHaveBeenCalledOnce();
});

it('keeps the Kling draft metadata returned with a synchronous or queued video', async () => {
    const options = { falPrefix: 'https://test.invalid/fal', apiKey: 'fixture', modelPath: 'kling/v4.5-preview/text-to-video', onResult: vi.fn() };
    const result = { video: { url: 'https://cdn.invalid/video.mp4' }, draft_id: 'draft', draft_expires_at: 2700000000000 };
    expect(await pollFalUntilVideo({ ...options, submitData: result })).toBe(result.video.url);
    expect(options.onResult).toHaveBeenCalledWith(result);
    transport.fetch.mockResolvedValueOnce(Response.json({ status: 'COMPLETED' })).mockResolvedValueOnce(Response.json(result));
    const submitData = { request_id: 'job', status_url: 'https://queue.fal.run/kling/jobs/job/status', response_url: 'https://queue.fal.run/kling/jobs/job' };
    expect(await pollFalUntilVideo({ ...options, submitData })).toBe(result.video.url);
    expect(options.onResult).toHaveBeenCalledTimes(2);
    expect(options.onResult).toHaveBeenLastCalledWith(result);
    expect(transport.fetch.mock.calls.map(call => call[0])).toEqual(['https://test.invalid/fal/kling/jobs/job/status', 'https://test.invalid/fal/kling/jobs/job']);
    await expect(pollFalUntilVideo({ ...options, submitData: { ...submitData, response_url: 'https://untrusted.invalid' } })).rejects.toThrow('查询地址');
    expect(transport.fetch).toHaveBeenCalledTimes(2);
});

it('stops Kling polling immediately on a forbidden response', async () => {
    transport.fetch.mockResolvedValueOnce(Response.json({ detail: 'Access denied' }, { status: 403 }));
    await expect(pollFalUntilVideo({ falPrefix: 'https://test.invalid/fal', apiKey: 'fixture',
        modelPath: 'kling/v4.5-preview/draft-to-video', submitData: { request_id: 'job' } })).rejects.toThrow('Access denied');
    expect(transport.fetch).toHaveBeenCalledOnce();
});

it('closing during an in-flight query aborts the transport', async () => {
    let requestSignal: AbortSignal | undefined;
    transport.fetch.mockImplementation((_url, options: RequestInit) => new Promise((_resolve, reject) => {
        requestSignal = options.signal!;
        requestSignal.addEventListener('abort', () => reject(requestSignal!.reason), { once: true });
    }));
    const controller = new AbortController();
    const task = pollFalUntilImages({ falPrefix: 'https://test.invalid/fal', apiKey: 'fixture', modelPath: 'model', submitData: { request_id: 'job' }, signal: controller.signal });
    const rejected = expect(task).rejects.toMatchObject({ name: 'AbortError' });
    expect(requestSignal?.aborted).toBe(false);
    controller.abort();
    await rejected;
    expect(requestSignal?.aborted).toBe(true);
    expect(generationPollScheduler.getStatus().scheduled).toBe(0);
});
