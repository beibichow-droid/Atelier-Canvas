import { beforeEach, expect, it, vi } from 'vitest';

const fixture = vi.hoisted(() => ({ local: vi.fn(), remote: vi.fn(), encode: vi.fn(), prefs: new Map<string, string>() }));
vi.mock('../../utils/chatLocalMedia', () => ({ resolveChatFileMediaSource: fixture.local, pickTrustedChatPublicUrl: fixture.remote }));
vi.mock('../../utils/mediaHostingOss', async importOriginal => ({ ...await importOriginal<typeof import('../../utils/mediaHostingOss')>(), isGlobalOssUploadEnabled: () => false }));
vi.mock('../../utils/agentAliyunOssMedia', () => ({ CHAT_API_IMAGE_COMPRESS_DEFAULTS: {}, resolveAgentImageUrlForApi: fixture.encode, resolveChatReferenceVideoUrlForApi: vi.fn() }));
import { readHarnessImageReferences } from './studioHarnessImages';

beforeEach(() => {
    vi.clearAllMocks(); fixture.prefs.clear();
    vi.stubGlobal('localStorage', { getItem: (key: string) => fixture.prefs.get(key) || null });
    fixture.remote.mockImplementation(file => file._ossRemoteUrl);
    fixture.local.mockImplementation(async file => file._assetId ? 'blob:restored-original' : file.content || file.url || '');
    fixture.encode.mockImplementation(async (source, opts) => opts.useOss && !opts.imageAsBase64 ? source : 'data:image/png;base64,ORIGINAL');
});

it.each(['local', 'oss', 'oss-base64'])('resolves %s references through the Canvas transport and never substitutes display thumbnails', async mode => {
    fixture.prefs.set('qiaodoumayi_chat_use_aliyun_oss', String(mode !== 'local'));
    fixture.prefs.set('qiaodoumayi_chat_oss_image_base64', String(mode === 'oss-base64'));
    const file = { name: 'reference.png', isImage: true, _assetId: mode === 'local' ? 'original-asset' : undefined, _ossRemoteUrl: mode === 'local' ? undefined : 'https://oss.example.test/original.png', preview: 'https://oss.example.test/thumb.png' };
    const before = structuredClone(file);
    const parts = await readHarnessImageReferences({ scope: 'bot', messageId: 'run', files: [file], prefs: { auto: true }, onCreated: async () => {} }, { apiKey: 'fixture-key', baseUrl: 'https://gateway.example.test', codex: false });
    expect(parts[1]).toEqual({ type: 'image_url', image_url: { url: mode === 'oss' ? file._ossRemoteUrl : 'data:image/png;base64,ORIGINAL' } });
    expect(fixture.encode).toHaveBeenCalledWith(mode === 'local' ? 'blob:restored-original' : file._ossRemoteUrl, expect.objectContaining({ useOss: mode !== 'local', imageAsBase64: mode === 'oss-base64', assetId: file._assetId, purpose: 'chat' }));
    expect(file).toEqual(before);
});

it('preserves inline image content and errors on a lost original instead of sending its thumbnail', async () => {
    const context = { scope: 'bot', messageId: 'run', files: [{ name: 'inline.png', isImage: true, content: 'data:image/png;base64,INLINE' }], prefs: { auto: true }, onCreated: async () => {} };
    await readHarnessImageReferences(context, { apiKey: '', baseUrl: '', codex: false });
    expect(fixture.encode).toHaveBeenCalledWith('data:image/png;base64,INLINE', expect.anything());
    fixture.local.mockResolvedValue('');
    await expect(readHarnessImageReferences({ ...context, files: [{ name: 'lost.png', isImage: true, _assetId: 'missing', preview: 'https://example.test/thumb.png' }] }, { apiKey: '', baseUrl: '', codex: false })).rejects.toThrow('无法读取');
});
it('batches visual inputs without dropping or renumbering the rest of the generation references', async () => {
    const files = Array.from({ length: 11 }, (_, index) => ({ name: `图${index + 1}.png`, isImage: true, _ossRemoteUrl: `https://oss.example.test/${index + 1}.png` }));
    const context = { scope: 'bot', messageId: 'run', files, prefs: { auto: true }, onCreated: async () => {} };
    const first = await readHarnessImageReferences(context, { apiKey: '', baseUrl: '', codex: false, limit: 4 });
    expect(first.filter(part => part.type === 'image_url')).toHaveLength(4);
    expect(first[0]).toMatchObject({ text: expect.stringContaining('共有 11 张') });
    const last = await readHarnessImageReferences(context, { apiKey: '', baseUrl: '', codex: false, reference: 11 });
    expect(last[0]).toMatchObject({ text: expect.stringContaining('@图片11') });
    expect(context.files).toHaveLength(11);
});
