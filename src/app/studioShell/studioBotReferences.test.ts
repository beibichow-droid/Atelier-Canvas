import { beforeEach, expect, it, vi } from 'vitest';
const f = vi.hoisted(() => ({ local: vi.fn(), download: vi.fn(), save: vi.fn() }));
vi.mock('../../utils/assetStore', () => ({ assetStore: { getAssetBlob: f.local } }));
vi.mock('../../utils/chatLocalMedia', async original => ({ ...await original<typeof import('../../utils/chatLocalMedia')>(), fetchMediaUrlAsBlobForChat: f.download }));
vi.mock('../../utils/harnessWorkspaceArtifacts', () => ({ saveHarnessReferenceImage: f.save }));
import { prepareBotReferenceFiles } from './studioBotReferences';
import { localSkillImageInput } from '../../utils/localSkillImageInput';
beforeEach(() => {
    vi.clearAllMocks(); f.local.mockRejectedValue(new Error('local cache unavailable'));
    f.download.mockResolvedValue(new Blob(['ORIGINAL'], { type: 'image/png' }));
    f.save.mockImplementation(async (_root, id) => `inputs/bot-references/${id}.png`);
});
it('keeps all eleven OSS originals in attachment order and gives scripts real file paths after a stale local cache', async () => {
    const files = Array.from({ length: 11 }, (_, index) => ({ name: `${index + 1}.png`, isImage: true, _assetId: `gone-${index}`, _ossRemoteUrl: `https://oss.example.test/original-${index}.png`, url: 'blob:expired', preview: `https://oss.example.test/thumb-${index}.webp` }));
    const snapshot = structuredClone(files), result = await prepareBotReferenceFiles('C:/workspace', files, new AbortController().signal);
    expect(result.map(file => file.index)).toEqual(Array.from({ length: 11 }, (_, index) => index + 1));
    expect(result.every(file => file.path?.startsWith('inputs/bot-references/'))).toBe(true);
    expect(f.download.mock.calls.map(([url]) => url).sort()).toEqual(files.map(file => file._ossRemoteUrl).sort());
    expect(f.save).toHaveBeenCalledTimes(11);
    for (const [root, id, blob] of f.save.mock.calls) { expect(root).toBe('C:/workspace'); expect(id).toMatch(/^[a-f0-9]{24}$/); expect(await blob.text()).toBe('ORIGINAL'); }
    expect(files).toEqual(snapshot);
    expect(await localSkillImageInput({ ...files[0], type: 'image/png' })).toBe(files[0]._ossRemoteUrl);
});
it('does not replace a missing original with a thumbnail and retains the remaining successful copies', async () => {
    const result = await prepareBotReferenceFiles('C:/workspace', [{ name: 'lost.png', isImage: true, preview: 'https://oss.example.test/thumb.png' }, { name: 'valid.png', isImage: true, _ossRemoteUrl: 'https://oss.example.test/original.png' }], new AbortController().signal);
    expect(result[0]).toMatchObject({ index: 1, error: expect.stringContaining('原图') });
    expect(result[1].path).toBeTruthy(); expect(f.download).toHaveBeenCalledOnce();
});
it.each([
    { preview: 'https://bucket.oss-cn-hangzhou.aliyuncs.com/canvas-materials/thumbnails/1.webp' },
    { url: 'https://bucket.oss-cn-hangzhou.aliyuncs.com/canvas-materials/thumbnails/1.webp' },
    { _ossRemoteUrl: 'https://bucket.oss-cn-hangzhou.aliyuncs.com/canvas-materials/images/1-list.webp' },
    { url: 'https://bucket.oss-cn-hangzhou.aliyuncs.com/canvas-materials/images/1.png?x-oss-process=image/resize,w_256' },
])('does not present an OSS display derivative as a workspace original: %j', async source => {
    const [result] = await prepareBotReferenceFiles('C:/workspace', [{ name: '原图.png', isImage: true, ...source }], new AbortController().signal);
    expect(result.error).toContain('原图'); expect(f.download).not.toHaveBeenCalled(); expect(f.save).not.toHaveBeenCalled();
});
it('does not save a delayed download after cancellation', async () => {
    let finish!: (blob: Blob) => void;
    f.download.mockReturnValueOnce(new Promise<Blob>(resolve => { finish = resolve; }));
    const controller = new AbortController(), pending = prepareBotReferenceFiles('C:/workspace', [{ name: 'image.png', isImage: true, _ossRemoteUrl: 'https://oss.example.test/original.png' }], controller.signal);
    await vi.waitFor(() => expect(f.download).toHaveBeenCalledOnce()); controller.abort(); finish(new Blob(['ORIGINAL']));
    await expect(pending).rejects.toThrow(); expect(f.save).not.toHaveBeenCalled();
});
