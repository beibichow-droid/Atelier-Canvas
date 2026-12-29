import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { fetchWithTauriProxy } from '../tauriProxy';
import { cloneMinimaxVoice, resolveMinimaxCloneSource, uploadMinimaxVoiceFile } from '../minimaxSpeech';

vi.mock('../tauriProxy', () => ({ fetchWithTauriProxy: vi.fn() }));
vi.mock('../assetStore', () => ({ assetStore: { getAssetBlob: vi.fn() } }));
const request = vi.mocked(fetchWithTauriProxy);
const input = { baseUrl: 'https://soonstudio.ai', apiKey: 'test-key', file: new Blob([new Uint8Array(48000)], { type: 'audio/wav' }),
    filename: '声音.wav', purpose: 'voice_clone' as const };

beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal('window', { setTimeout, clearTimeout });
    vi.stubGlobal('document', { createElement: () => ({ duration: 12, removeAttribute() {}, load() {},
        addEventListener: (event: string, callback: () => void) => { if (event === 'loadedmetadata') queueMicrotask(callback); } }) });
});
afterEach(() => vi.unstubAllGlobals());

it('recognizes an HTTP 200 upstream website error as an upload failure', async () => {
    request.mockResolvedValue(new Response(JSON.stringify({ error: { message: 'Upstream non-JSON', body: '<!doctype html><title>API Gateway</title>' } })));
    await expect(uploadMinimaxVoiceFile(input)).rejects.toThrow(/音频上传失败.*上游网页/);
    expect(request).toHaveBeenCalledTimes(1);
});

it('keeps an upstream validation error instead of reporting a missing file id', async () => {
    request.mockResolvedValue(new Response(JSON.stringify({ base_resp: { status_code: 1004, status_msg: 'invalid api key' } })));
    await expect(uploadMinimaxVoiceFile(input)).rejects.toThrow(/invalid api key/);
});

it('rejects a non-JSON website response even when HTTP status is 200', async () => {
    request.mockResolvedValue(new Response('<!doctype html><html><title>Gateway</title></html>', { headers: { 'Content-Type': 'text/html' } }));
    await expect(uploadMinimaxVoiceFile(input)).rejects.toThrow(/音频上传失败.*上游网页/);
});

it('accepts a numeric string file id and preserves the multipart file and purpose', async () => {
    request.mockResolvedValue(new Response(JSON.stringify({ file: { file_id: '314975263994246' }, base_resp: { status_code: 0 } })));
    await expect(uploadMinimaxVoiceFile(input)).resolves.toBe(314975263994246);
    const [url, init] = request.mock.calls[0];
    expect(url).toBe('https://soonstudio.ai/minimax/v1/files/upload');
    const form = init!.body as FormData;
    expect(form.get('purpose')).toBe('voice_clone');
    expect((form.get('file') as File).size).toBe(48000);
    expect((form.get('file') as File).name).toBe('声音.wav');
});

it('reuses the pre-uploaded file id instead of uploading the cached source again', async () => {
    await expect(resolveMinimaxCloneSource({ sourceAssetId: 'cached-source', sourceFileId: 123, sourceFilename: '声音.wav' }))
        .resolves.toEqual({ fileId: 123, filename: '声音.wav' });
});

it('does not submit a paid clone request before a URL source has uploaded successfully', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(new Uint8Array(48000), { headers: { 'Content-Type': 'audio/wav' } })));
    request.mockResolvedValue(new Response(JSON.stringify({ error: { message: 'Upstream non-JSON', body: '<html>website</html>' } })));
    await expect(cloneMinimaxVoice({ baseUrl: input.baseUrl, apiKey: input.apiKey, modelId: 'speech-2.8-hd',
        sourceUrl: 'https://example.oss-cn-shanghai.aliyuncs.com/source.wav', sourceFilename: '声音.wav', voiceId: 'clone_voice_01', previewText: '试听' }))
        .rejects.toThrow(/音频上传失败/);
    expect(request).toHaveBeenCalledTimes(1);
    expect(request.mock.calls[0][0]).toContain('/files/upload');
});
