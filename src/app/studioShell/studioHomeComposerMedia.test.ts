import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const f = vi.hoisted(() => ({ local: vi.fn(), image: vi.fn(), video: vi.fn(), globalOss: false, prefs: new Map<string, string>() }));
vi.mock('../../utils/chatLocalMedia', async importOriginal => ({
    ...await importOriginal<typeof import('../../utils/chatLocalMedia')>(),
    resolveChatFileMediaSource: f.local,
}));
vi.mock('../../utils/mediaHostingOss', async importOriginal => ({ ...await importOriginal<typeof import('../../utils/mediaHostingOss')>(), isGlobalOssUploadEnabled: () => f.globalOss }));
vi.mock('../../utils/agentAliyunOssMedia', () => ({ CHAT_API_IMAGE_COMPRESS_DEFAULTS: {}, resolveAgentImageUrlForApi: f.image, resolveChatReferenceVideoUrlForApi: f.video }));
import { resolveStudioComposerMedia, studioComposerAttachmentText } from './studioHomeComposerMedia';

const original = 'https://bucket.oss-cn-hangzhou.aliyuncs.com/canvas-materials/images/original.png';
const thumb = 'https://bucket.oss-cn-hangzhou.aliyuncs.com/canvas-materials/thumbnails/original-list.webp';
const opts = { apiKey: 'fixture', baseUrl: 'https://gateway.example.test', codex: false };

beforeEach(() => {
    vi.clearAllMocks(); f.prefs.clear(); f.globalOss = false;
    vi.stubGlobal('localStorage', { getItem: (key: string) => f.prefs.get(key) || null });
    f.local.mockImplementation(async file => file._assetId === 'saved' ? 'blob:original' : file.content || file.url || '');
    f.image.mockImplementation(async (source, config) => config.useOss && !config.imageAsBase64 ? original : 'data:image/png;base64,ORIGINAL');
    f.video.mockResolvedValue('https://gateway.example.test/v1/upload/video.mp4');
});
afterEach(() => vi.unstubAllGlobals());

it.each(['local', 'oss', 'oss-base64'])('checks all %s media before loading or uploading any file', async mode => {
    f.globalOss = mode !== 'local';
    f.prefs.set('qiaodoumayi_chat_oss_image_base64', String(mode === 'oss-base64'));
    await expect(resolveStudioComposerMedia([{ name: 'ok.png', type: 'image/png', _assetId: 'saved' }, { name: 'blocked.mp4', type: 'video/mp4' }], { ...opts, capabilities: { images: true, videos: false } })).rejects.toThrow('不支持视频');
    expect(f.local).not.toHaveBeenCalled(); expect(f.image).not.toHaveBeenCalled(); expect(f.video).not.toHaveBeenCalled();
    await expect(resolveStudioComposerMedia([{ name: 'blocked.png', type: 'image/png', _ossRemoteUrl: original }], { ...opts, capabilities: { images: false } })).rejects.toThrow('不支持图片');
});

it.each(['local', 'oss', 'oss-base64', 'global-oss'])('keeps %s transport settings and original identity through persistence', async mode => {
    f.prefs.set('qiaodoumayi_chat_use_aliyun_oss', String(mode === 'oss' || mode === 'oss-base64'));
    f.prefs.set('qiaodoumayi_chat_oss_image_base64', String(mode === 'oss-base64'));
    f.globalOss = mode === 'global-oss';
    const file = { name: 'image.png', type: 'image/png', isImage: true, _assetId: 'saved', preview: thumb, ...(mode === 'local' ? {} : { _ossRemoteUrl: original }) };
    const before = structuredClone(file);
    const media = await resolveStudioComposerMedia([file], opts);
    expect(f.image).toHaveBeenCalledWith(mode === 'local' ? 'blob:original' : original, expect.objectContaining({ useOss: mode !== 'local', imageAsBase64: mode === 'oss-base64', assetId: 'saved' }));
    expect(media.parts).toEqual([{ type: 'image_url', image_url: { url: mode === 'local' || mode === 'oss-base64' ? 'data:image/png;base64,ORIGINAL' : original } }]);
    expect(file).toEqual(before);
    expect(media.files[0]).not.toBe(file);
    const restored = JSON.parse(JSON.stringify(media.files));
    await resolveStudioComposerMedia(restored, opts);
    expect(f.image).toHaveBeenLastCalledWith(mode === 'local' ? 'blob:original' : original, expect.anything());
});

it('reads a saved original before considering an OSS display thumbnail', async () => {
    await resolveStudioComposerMedia([{ name: 'image.png', type: 'image/png', _assetId: 'saved', preview: thumb }], opts);
    expect(f.image).toHaveBeenCalledWith('blob:original', expect.anything());
});

it('does not mistake an unrelated server folder name for an OSS derivative', async () => {
    const url = 'https://example.test/thumbnails/user-original.png';
    await resolveStudioComposerMedia([{ name: 'user-original.png', type: 'image/png', url }], opts);
    expect(f.image).toHaveBeenCalledWith(url, expect.anything());
});

it.each([
    { _assetId: 'missing', preview: 'data:image/webp;base64,PREVIEW' },
    { _assetId: 'missing', preview: thumb },
    { url: thumb },
    { _ossRemoteUrl: original.replace('original.png', 'original-list.webp') },
    { url: `${original}?x-oss-process=image/resize,w_256` },
])('refuses a lost or derivative original: %j', async metadata => {
    await expect(resolveStudioComposerMedia([{ name: 'lost.png', type: 'image/png', ...metadata }], opts)).rejects.toThrow('无法读取');
    expect(f.image).not.toHaveBeenCalled();
});

it('does not mutate earlier attachments when a later attachment fails', async () => {
    f.globalOss = true;
    const file = Object.freeze({ name: 'first.png', type: 'image/png', _assetId: 'saved' });
    await expect(resolveStudioComposerMedia([file, { name: 'lost.png', type: 'image/png', _assetId: 'missing' }], opts)).rejects.toThrow('lost.png');
    expect(file).not.toHaveProperty('_ossRemoteUrl');
    expect(f.image).toHaveBeenCalledOnce();
});

it('uses the original video rather than its poster and preserves the uploaded URL', async () => {
    const file = { name: 'video.mp4', type: 'video/mp4', isVideo: true, _assetId: 'saved', preview: thumb };
    const media = await resolveStudioComposerMedia([file], opts);
    expect(f.video).toHaveBeenCalledWith('blob:original', expect.objectContaining({ useOss: false, assetId: 'saved' }));
    expect(media.files[0]).toMatchObject({ url: 'https://gateway.example.test/v1/upload/video.mp4' });
    expect(file).not.toHaveProperty('_ossRemoteUrl');
});

it('keeps inline media out of the text prompt while retaining document text', () => {
    const text = studioComposerAttachmentText([
        { name: 'photo.png', type: 'image/png', content: 'data:image/png;base64,PIXELS' },
        { name: 'movie.mp4', type: 'video/mp4', content: 'data:video/mp4;base64,FRAMES' },
        { name: 'clip', type: '', isImage: true, content: 'data:image/png;base64,PIXELS' },
        { name: 'brief.txt', type: 'text/plain', content: ' 用户简报 ' },
        { name: 'report.pdf', displayName: '报告', type: 'application/pdf', content: '抽取的正文' },
    ]);
    expect(text).toBe('【附件 brief.txt】\n 用户简报 \n\n【附件 报告】\n抽取的正文');
});

it('passes inline image content to Codex and preserves native File metadata', async () => {
    f.globalOss = true;
    const file = Object.assign(new File(['pixels'], 'native.png', { type: 'image/png' }), { content: 'data:image/png;base64,PIXELS' });
    const media = await resolveStudioComposerMedia([file], { ...opts, codex: true });
    expect(media.parts).toEqual([{ type: 'image_url', image_url: { url: file.content } }]);
    expect(media.files[0]).toMatchObject({ name: 'native.png', type: 'image/png', size: file.size });
    expect(f.image).not.toHaveBeenCalled();
    expect(file).not.toHaveProperty('url');
});

it('rejects unsupported Codex media before returning any partial prompt', async () => {
    await expect(resolveStudioComposerMedia([{ name: 'video.mp4', type: 'video/mp4' }], { ...opts, codex: true })).rejects.toThrow('暂不支持视频');
    expect(f.video).not.toHaveBeenCalled();
});
