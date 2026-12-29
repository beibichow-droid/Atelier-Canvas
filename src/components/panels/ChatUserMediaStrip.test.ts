import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ChatUserMediaItem } from './ChatUserMediaStrip';

const harness = vi.hoisted(() => ({ effects: [] as Array<() => void | (() => void)>, set: vi.fn(), resolve: vi.fn() }));
vi.mock('react', async original => ({ ...await original<typeof import('react')>(),
    useState: () => ['', harness.set], useCallback: (fn: unknown) => fn,
    useSyncExternalStore: () => 'zh',
    useEffect: (effect: () => void | (() => void)) => harness.effects.push(effect),
}));
vi.mock('../../utils/chatLocalMedia', () => ({
    acceptChatListDisplayUrl: (url: string) => url, isChatMediaIoActive: () => true,
    isDerivedHistoryOssUrlForChatAsset: () => false, pickTrustedChatDisplayUrl: () => '',
    pickTrustedChatPublicUrl: () => '', resolveChatMediaListDisplayUrl: harness.resolve,
    recoverChatLocalThumbAfterError: vi.fn(),
}));
vi.mock('../../utils/globalOssMaterial', () => ({ isOssPublicHttpUrl: () => false }));
vi.mock('../../utils/ossThumbLodUrl', () => ({ resolveCompactUiThumbnailUrl: (url: string) => url, recoverCompactUiThumbnailImage: vi.fn() }));

function mount(assetId = 'asset') {
    ChatUserMediaItem({ file: { name: 'test', type: 'image/png', _assetId: assetId }, index: 0, isDark: true });
    return harness.effects.pop()!() as () => void;
}
beforeEach(() => { vi.stubGlobal('window', globalThis); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.clearAllMocks(); harness.effects.length = 0; });

describe('历史媒体解析生命周期', () => {
    it('缓存未恢复时只重试一次，成功后发布', async () => {
        vi.useFakeTimers(); vi.stubGlobal('window', globalThis);
        harness.resolve.mockResolvedValueOnce(undefined).mockResolvedValueOnce('preview.png');
        const cleanup = mount();
        await vi.advanceTimersByTimeAsync(400);
        expect(harness.resolve).toHaveBeenCalledTimes(2);
        expect(harness.set).toHaveBeenLastCalledWith('preview.png');
        cleanup();
    });
    it('卸载取消尚未执行的缓存重试', async () => {
        vi.useFakeTimers(); vi.stubGlobal('window', globalThis);
        harness.resolve.mockResolvedValue(undefined);
        const cleanup = mount(); await Promise.resolve(); cleanup();
        await vi.advanceTimersByTimeAsync(400);
        expect(harness.resolve).toHaveBeenCalledTimes(1);
    });
    it('替换附件后旧解析完成不会发布', async () => {
        let release!: (value: string) => void;
        harness.resolve.mockImplementationOnce(() => new Promise(resolve => { release = resolve; })).mockResolvedValueOnce('new.png');
        const cleanupOld = mount('old'); cleanupOld();
        const cleanupNew = mount('new'); await Promise.resolve();
        release('old.png'); await Promise.resolve();
        expect(harness.set).toHaveBeenLastCalledWith('new.png');
        expect(harness.set).not.toHaveBeenCalledWith('old.png'); cleanupNew();
    });
});
