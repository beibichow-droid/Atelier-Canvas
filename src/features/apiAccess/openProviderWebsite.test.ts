import { afterEach, describe, expect, it, vi } from 'vitest';
import { openUrl } from '@tauri-apps/plugin-opener';
import { openProviderWebsite } from './openProviderWebsite';

vi.mock('@tauri-apps/plugin-opener', () => ({ openUrl: vi.fn().mockResolvedValue(undefined) }));
afterEach(() => { vi.unstubAllGlobals(); vi.clearAllMocks(); });
describe('服务商外链', () => {
    it('桌面端使用 opener，错误返回给界面', async () => {
        const open = vi.fn(); vi.stubGlobal('window', { __TAURI_INTERNALS__: {}, open });
        await openProviderWebsite('https://example.test/docs');
        expect(openUrl).toHaveBeenCalledWith('https://example.test/docs'); expect(open).not.toHaveBeenCalled();
        vi.mocked(openUrl).mockRejectedValueOnce(new Error('blocked'));
        await expect(openProviderWebsite('https://example.test')).rejects.toThrow('blocked');
    });
    it('浏览器及 Electron 原生壳沿用外部浏览器通道', async () => {
        for (const native of [false, true]) {
            const open = vi.fn(); vi.stubGlobal('window', native ? { __TAURI_INTERNALS__: {}, __LINGO_ELECTRON_NATIVE_SHELL__: true, open } : { open });
            await openProviderWebsite('https://example.test/key');
            expect(open).toHaveBeenCalledWith('https://example.test/key', '_blank', 'noopener,noreferrer');
        }
        expect(openUrl).not.toHaveBeenCalled();
    });
    it('不打开脚本、本地文件或携带凭据的链接', async () => {
        vi.stubGlobal('window', { open: vi.fn() });
        for (const url of ['javascript:alert(1)', 'file:///secret', 'https://key:secret@example.test']) await expect(openProviderWebsite(url)).rejects.toThrow();
        expect(window.open).not.toHaveBeenCalled(); expect(openUrl).not.toHaveBeenCalled();
    });
});
