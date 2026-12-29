import { beforeEach, expect, it, vi } from 'vitest';
import { convertFileSrc, invoke } from '@tauri-apps/api/core';
import { readLocalFileAsBlob, type PoseReferenceItem } from '../config/poseReferenceLibrary';
import { clearLocalObjectUrls } from '../utils/localObjectUrlRegistry';
import { getEagleItemFilePath } from './eagleService';
import { getEagleContentUrl } from './eagleMedia';

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn(), convertFileSrc: vi.fn(() => 'http://asset.localhost/denied') }));
vi.mock('../config/poseReferenceLibrary', () => ({ readLocalFileAsBlob: vi.fn() }));
vi.mock('./eagleService', () => ({ getEagleItemFilePath: vi.fn() }));
const item: PoseReferenceItem = {
    id: 'eagle:picture', title: '图', category: '', imageUrl: '', kind: 'image',
    filePath: 'E:/100%20素材.library/images/picture.info/图.png', modificationTime: 1,
};
beforeEach(() => {
    clearLocalObjectUrls({ force: true });
    vi.resetAllMocks();
    vi.mocked(readLocalFileAsBlob).mockResolvedValue(new Blob(['original'], { type: 'image/png' }));
    vi.mocked(convertFileSrc).mockReturnValue('http://asset.localhost/denied');
});
it('opens original images without the failing asset protocol, preserving literal percent characters', async () => {
    const url = await getEagleContentUrl(item);
    expect(url).toMatch(/^blob:/);
    expect(await (await fetch(url)).text()).toBe('original');
    expect(readLocalFileAsBlob).toHaveBeenCalledWith(item.filePath, false);
    expect(invoke).not.toHaveBeenCalled();
    expect(convertFileSrc).not.toHaveBeenCalled();
});
it('deduplicates repeated opens but reloads after Eagle updates the file', async () => {
    const [first, second] = await Promise.all([getEagleContentUrl(item), getEagleContentUrl(item)]);
    expect(first).toBe(second);
    expect(readLocalFileAsBlob).toHaveBeenCalledTimes(1);
    expect(await getEagleContentUrl({ ...item, modificationTime: 2 })).not.toBe(first);
    expect(readLocalFileAsBlob).toHaveBeenCalledTimes(2);
});
it('refreshes a renamed or moved original once when the saved path no longer exists', async () => {
    vi.mocked(readLocalFileAsBlob).mockRejectedValueOnce(new Error('not found'));
    vi.mocked(getEagleItemFilePath).mockResolvedValue('E:/new.library/images/picture.info/new.png');
    expect(await getEagleContentUrl(item)).toMatch(/^blob:/);
    expect(getEagleItemFilePath).toHaveBeenCalledWith('picture');
    expect(readLocalFileAsBlob).toHaveBeenLastCalledWith('E:/new.library/images/picture.info/new.png', false);
});
it('allows retry after an unreadable original without caching the failure', async () => {
    vi.mocked(readLocalFileAsBlob).mockRejectedValueOnce(new Error('not found'));
    vi.mocked(getEagleItemFilePath).mockResolvedValue(item.filePath!);
    await expect(getEagleContentUrl(item)).rejects.toThrow('not found');
    expect(await getEagleContentUrl(item)).toMatch(/^blob:/);
});
it.each(['video', 'audio'] as const)('keeps %s on streaming URLs instead of reading the entire file into memory', async kind => {
    expect(await getEagleContentUrl({ ...item, kind })).toBe('http://asset.localhost/denied');
    expect(invoke).toHaveBeenCalledWith('allow_asset_protocol_directory', { path: 'E:/100%20素材.library/images/picture.info' });
    expect(readLocalFileAsBlob).not.toHaveBeenCalled();
});
