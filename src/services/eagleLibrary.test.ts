import { beforeEach, expect, it, vi } from 'vitest';
import { buildEagleFilePath, getEagleFolders, getEagleItems, getEagleLibraryInfo, type EagleFolder, type EagleItem } from './eagleService';
import { eagleItemToMaterial, loadEagleLibrary, withEagleFolderCounts } from './eagleLibrary';

vi.mock('./eagleService', async importOriginal => ({
    ...await importOriginal<typeof import('./eagleService')>(),
    getEagleFolders: vi.fn(), getEagleItems: vi.fn(), getEagleLibraryInfo: vi.fn(),
}));
const folder = (id: string, children: EagleFolder[] = []): EagleFolder => ({ id, name: id, children, tags: [], description: '', modificationTime: 1, iconColor: 'red' });
const item = (id: string, ext = 'png'): EagleItem => ({ id, name: `name.${id}`, ext, folders: ['root'], tags: ['tag'], size: 123, width: 20, height: 30, modificationTime: 1 });
beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(getEagleFolders).mockResolvedValue([folder('root', [folder('child')])]);
    vi.mocked(getEagleLibraryInfo).mockResolvedValue({ library: { path: 'E:/素材.library', name: '素材' } });
});
it('reads beyond 500 items, retains every format, excludes trash and counts direct folder memberships', async () => {
    const first = Array.from({ length: 1000 }, (_, i) => item(String(i)));
    const second = ['gif', 'mp4', 'mp3', 'psd', 'pdf', 'zip', 'blend'].map(ext => item(ext, ext));
    second.push({ ...item('deleted'), isDeleted: true }, { ...item('child'), folders: ['child', 'root', 'root'] });
    vi.mocked(getEagleItems).mockResolvedValueOnce(first).mockResolvedValueOnce(second);
    const result = await loadEagleLibrary(vi.fn(), () => true);
    expect(result?.items).toHaveLength(1008);
    expect(result?.items.map(x => x.ext)).toEqual(expect.arrayContaining(['gif', 'mp4', 'mp3', 'psd', 'pdf', 'zip', 'blend']));
    expect(getEagleItems).toHaveBeenNthCalledWith(2, { limit: 1000, offset: 1, orderBy: 'CREATEDATE' });
    expect(result?.folders[0]).toMatchObject({ iconColor: 'red', imageCount: 1008, descendantImageCount: 1008, children: [{ imageCount: 1, descendantImageCount: 1 }] });
});
it('never loops forever when an older proxy repeats the same page', async () => {
    vi.mocked(getEagleItems).mockResolvedValue(Array.from({ length: 1000 }, (_, i) => item(String(i))));
    await expect(loadEagleLibrary(vi.fn(), () => true)).rejects.toThrow('分页未推进');
    expect(getEagleItems).toHaveBeenCalledTimes(2);
});
it('cancels at a page boundary and never publishes stale data', async () => {
    let current = true;
    vi.mocked(getEagleItems).mockImplementation(async () => { current = false; return [item('old')]; });
    const progress = vi.fn();
    expect(await loadEagleLibrary(progress, () => current)).toBeNull();
    expect(progress).not.toHaveBeenCalled();
});
it('preserves exact file names and metadata, and uses no-thumbnail formats as file cards', () => {
    const source = { ...item('sound', 'mp3'), name: 'v1.2.png', annotation: '说明', noThumbnail: true };
    expect(eagleItemToMaterial(source, 'E:/100%20库', new Map([['root', '音频']]))).toMatchObject({
        title: 'v1.2.png', kind: 'audio', category: '音频', annotation: '说明', noThumbnail: true,
        filePath: 'E:/100%20库/images/sound.info/v1.2.png.mp3',
    });
    expect(eagleItemToMaterial(item('design', 'psd'), 'E:/lib', new Map()).kind).toBe('file');
    expect(() => buildEagleFilePath('E:/lib', { ...item('bad'), name: '../escape' })).toThrow();
    expect(withEagleFolderCounts([folder('empty')], new Map(), new Map())[0].imageCount).toBe(0);
});
it('does not publish items if Eagle switches libraries during loading', async () => {
    vi.mocked(getEagleItems).mockResolvedValue([item('old')]);
    vi.mocked(getEagleLibraryInfo).mockResolvedValueOnce({ library: { path: 'E:/old.library', name: '旧库' } });
    await expect(loadEagleLibrary(vi.fn(), () => true)).rejects.toThrow('已切换资源库');
});
