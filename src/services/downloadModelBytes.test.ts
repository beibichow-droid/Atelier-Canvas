import { afterEach, expect, it, vi } from 'vitest';
import { downloadModelBytes } from './downloadModelBytes';
import { fetchStreamingWithTauriProxy } from '../utils/tauriProxy';
import { beginModelDownload, modelDownloadSnapshot } from './modelDownloadProgress';

vi.mock('../utils/tauriProxy', () => ({ fetchStreamingWithTauriProxy: vi.fn() }));
afterEach(() => vi.clearAllMocks());

it('reports actual byte counts, including when the server omits the total', async () => {
    for (const known of [true, false]) {
        vi.mocked(fetchStreamingWithTauriProxy).mockResolvedValue(new Response(new Uint8Array([1, 2, 3]), { headers: known ? { 'content-length': '3' } : {} }));
        const report = vi.fn();
        expect(await downloadModelBytes('https://model.test/file', new AbortController().signal, report)).toEqual(new Uint8Array([1, 2, 3]));
        expect(report).toHaveBeenLastCalledWith(3, known ? 3 : 0);
    }
});

it('aborts an in-flight body read and rejects instead of returning partial model bytes', async () => {
    const cancel = vi.fn();
    vi.mocked(fetchStreamingWithTauriProxy).mockResolvedValue(new Response(new ReadableStream({ cancel })));
    const controller = new AbortController();
    const report = vi.fn(() => controller.abort(new Error('stopped')));
    await expect(downloadModelBytes('https://model.test/file', controller.signal, report)).rejects.toThrow('stopped');
    expect(cancel).toHaveBeenCalledOnce();
});

it('rejects a truncated file so it cannot be cached as a complete model', async () => {
    vi.mocked(fetchStreamingWithTauriProxy).mockResolvedValue(new Response(new Uint8Array([1]), { headers: { 'content-length': '2' } }));
    await expect(downloadModelBytes('https://model.test/file', new AbortController().signal, vi.fn())).rejects.toThrow('不完整');
});

it('keeps simultaneous downloads separate and ignores late progress after completion', () => {
    const first = beginModelDownload('first'), second = beginModelDownload('second');
    const progress = { phase: 'downloading', message: 'model', receivedBytes: 1, totalBytes: 2 };
    first.update(progress); second.update(progress);
    first.close(); first.update(progress);
    expect(modelDownloadSnapshot().map(item => item.title)).toEqual(['second']);
    second.close();
    expect(modelDownloadSnapshot()).toEqual([]);
});
