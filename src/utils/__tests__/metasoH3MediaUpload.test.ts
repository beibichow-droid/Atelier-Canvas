import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const { upload, prepare, materialize, readAsset, display, getContent, uploadAudio } = vi.hoisted(() => ({
    upload: vi.fn(), prepare: vi.fn(), materialize: vi.fn(), readAsset: vi.fn(),
    display: vi.fn(), getContent: vi.fn(), uploadAudio: vi.fn(),
}));
vi.mock('../tauriProxy', () => ({ fetchWithTauriProxy: upload }));
vi.mock('../modelAssetTransport', () => ({ prepareAssetForModel: prepare, materializePreparedAssetBlob: materialize }));
vi.mock('../../hooks/useCacheDirectory', () => ({ localCacheManager: {
    ensureRestored: vi.fn(), isAvailable: () => true, hasAsset: () => true, readAsset,
} }));
vi.mock('../contentStore', () => ({ contentStore: {
    isContentRef: (url: string) => url.startsWith('content_ref:'), init: vi.fn(),
    extractId: (url: string) => url.slice('content_ref:'.length), get: getContent,
} }));
vi.mock('../ossUrlLocalCache', () => ({ resolveOssPublicUrlForDisplay: display, releaseOssDisplayUrl: vi.fn() }));
vi.mock('../audioUploader', () => ({ uploadAudioFile: uploadAudio }));
vi.mock('../../config/api.manager', () => ({ apiConfigManager: {} }));
import { resolveMiniMaxH3MediaUrl } from '../agentAliyunOssMedia';
import { prepareMetasoH3Request } from '../../hooks/useGeneration/metasoH3Service';

const connection = { baseUrl: 'https://metaso.cn/api/minimax', apiKey: 'test-key' };
const options = { ...connection, perNodeOss: false, metasoFileUpload: true, mediaType: 'audio' as const };

beforeEach(() => {
    vi.resetAllMocks();
    upload.mockImplementation(async () => new Response(JSON.stringify({ file: { file_id: 'audio-file' }, base_resp: { status_code: 0 } })));
    display.mockResolvedValue('blob:cached-audio');
    getContent.mockResolvedValue('data:audio/wav;base64,YXVkaW8=');
});
afterEach(() => vi.unstubAllGlobals());

it.each([
    { source: 'blob:audio', mime: 'audio/mpeg', ext: 'mp3' },
    { source: 'data:audio/wav;base64,YXVkaW8=', mime: 'audio/wav', ext: 'wav' },
    { source: 'content_ref:audio', mime: 'audio/wav', ext: 'wav' },
    { source: 'local-asset://audio', mime: 'audio/mpeg', ext: 'mp3' },
    { source: 'https://bucket.oss-cn-hangzhou.aliyuncs.com/music/ref.wav', mime: 'application/octet-stream', ext: 'wav' },
    { source: 'blob:video', mime: 'video/mp4', ext: 'mp4' },
    { source: 'http://asset.localhost/E%3A%5Ccache%5Cref.mp4', mime: 'video/mp4', ext: 'mp4' },
    { source: 'https://asset.localhost/E%3A/cache/ref.mp4', mime: 'video/mp4', ext: 'mp4' },
])('uploads $source as .$ext without changing its bytes', async ({ source, mime, ext }) => {
    const blob = new Blob(['audio'], { type: mime });
    vi.stubGlobal('fetch', vi.fn(async () => new Response(blob)));
    materialize.mockResolvedValue(blob);
    expect(await resolveMiniMaxH3MediaUrl(source, { ...options, mediaType: ext === 'mp4' ? 'video' : 'audio' })).toBe('mm_file://audio-file');
    expect(upload).toHaveBeenCalledTimes(1);
    const [endpoint, request] = upload.mock.calls[0];
    expect(endpoint).toBe(`${connection.baseUrl}/v1/files/upload`);
    expect(request.headers.Authorization).toBe('Bearer test-key');
    expect(request.body.get('purpose')).toBe('video_generation_input');
    const file = request.body.get('file') as File;
    expect(file.name).toMatch(new RegExp(`\\.${ext}$`));
    expect(file.type).toBe(mime === 'application/octet-stream' ? 'audio/wav' : mime);
    expect(await file.text()).toBe('audio');
});

it.each([
    ['480p', 35], ['720p', 45], ['1080p', 35], ['1080p', 45],
] as const)('identifies HappyWan during reference upload and keeps %s at %is', async (resolution, duration) => {
    materialize.mockResolvedValue(new Blob(['video'], { type: 'video/mp4' }));
    upload.mockResolvedValueOnce(Response.json({ file: { file_id: 'video-file' } }));
    const request = await prepareMetasoH3Request({
        node: { id: 'wan', type: 'gen-video', x: 0, y: 0, settings: { model: 'happywan-metaso', resolution, duration: `${duration}s` } },
        prompt: '参考视频1', refImages: [], videoPort: 'local-asset://video',
    }, connection);
    expect(upload).toHaveBeenCalledTimes(1);
    const [endpoint, { body }] = upload.mock.calls[0];
    expect(endpoint).toBe(`${connection.baseUrl}/v1/files/upload`);
    expect(body.get('model')).toBe('happywan');
    expect(body.get('purpose')).toBe('video_generation_input');
    expect(request.payload).toMatchObject({ model: 'happywan', resolution, duration });
    expect(request.payload.content).toContainEqual({ type: 'video_url', video_url: { url: 'mm_file://video-file' }, role: 'reference_video' });
});

it('preserves audio when local cache reading falls back from the prepared asset', async () => {
    materialize.mockResolvedValue(null);
    readAsset.mockResolvedValue({ blob: new Blob(['cached'], { type: 'audio/wav' }) });
    await resolveMiniMaxH3MediaUrl('local-asset://audio', options);
    expect(readAsset).toHaveBeenCalledWith('audio', { allowVideoBlob: true });
    const file = upload.mock.calls[0][1].body.get('file') as File;
    expect(file.type).toBe('audio/wav');
    expect(file.name).toMatch(/\.wav$/);
});

it('keeps the uploaded audio reference in the generation payload', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(new Blob(['audio'], { type: 'audio/mpeg' }))));
    const request = await prepareMetasoH3Request({
        node: { id: 'h3', type: 'gen-video', x: 0, y: 0, settings: { model: 'minimax-h3-metaso' } },
        prompt: 'Use Audio 1', refImages: ['https://example.test/ref.png', 'blob:audio'],
        refMetaByRawUrl: new Map([['blob:audio', { type: 'audio' }]]),
    }, connection);
    expect(request.payload.content).toContainEqual({ type: 'audio_url', audio_url: { url: 'mm_file://audio-file' }, role: 'reference_audio' });
    expect(upload.mock.calls[0][1].body.has('model')).toBe(false);
    expect((upload.mock.calls[0][1].body.get('file') as File).type).toBe('audio/mpeg');
});

it('also preserves audio for the shared gateway upload path', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(new Blob(['audio'], { type: 'audio/wav' }))));
    uploadAudio.mockResolvedValue('https://example.test/upload.wav');
    await resolveMiniMaxH3MediaUrl('blob:audio', { ...options, metasoFileUpload: false });
    expect(uploadAudio.mock.calls[0][0].type).toBe('audio/wav');
    expect(uploadAudio.mock.calls[0][0].name).toMatch(/\.wav$/);
});
