import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ save: vi.fn(), write: vi.fn() }));
vi.mock('../../utils/environment', () => ({ isTauriApp: () => true }));
vi.mock('@tauri-apps/plugin-dialog', () => ({ save: mocks.save }));
vi.mock('@tauri-apps/plugin-fs', () => ({ writeFile: mocks.write }));
import { savePhotoCraftExport } from './exportFile';

beforeEach(() => { vi.clearAllMocks(); mocks.write.mockResolvedValue(undefined); });
describe('PS export destination', () => {
    it.each(['png', 'jpg', 'webp', 'psd'])('writes %s bytes only to the user-selected path', async extension => {
        const path = `D:\\用户选的文件夹\\修改后的名字.${extension}`;
        mocks.save.mockResolvedValue(path);
        const bytes = new Uint8Array([1, 2, 3, 255]);
        expect(await savePhotoCraftExport(bytes, `作品.${extension}`, 'image/png')).toContain(path);
        expect(mocks.save).toHaveBeenCalledWith(expect.objectContaining({ defaultPath: `作品.${extension}`,
            filters: [{ name: extension.toUpperCase(), extensions: [extension] }] }));
        expect(mocks.write).toHaveBeenCalledExactlyOnceWith(path, bytes);
    });
    it('does not write or fall back to downloads when the picker is cancelled', async () => {
        mocks.save.mockResolvedValue(null);
        expect(await savePhotoCraftExport(new Uint8Array([1]), '作品.png', 'image/png')).toBeNull();
        expect(mocks.write).not.toHaveBeenCalled();
    });
    it('reports picker and write failures instead of claiming success', async () => {
        mocks.save.mockRejectedValueOnce(new Error('保存窗口不可用'));
        await expect(savePhotoCraftExport(new Uint8Array([1]), '作品.png', 'image/png')).rejects.toThrow('保存窗口不可用');
        expect(mocks.write).not.toHaveBeenCalled();
        mocks.save.mockResolvedValue('D:\\作品.png');
        mocks.write.mockRejectedValueOnce(new Error('磁盘空间不足'));
        await expect(savePhotoCraftExport(new Uint8Array([1]), '作品.png', 'image/png')).rejects.toThrow('磁盘空间不足');
    });
});
