import { expect, it, vi } from 'vitest';
import {
    toHistoryPanelHostActions,
    toHistoryPanelHostChrome,
} from './toHistoryPanelHostBindings';

it('aliases history chrome setters without leaking generate or NanoBanana refresh', () => {
    const handleCloseHistoryPanel = vi.fn();
    const setLocalCacheSettingsOpen = vi.fn();
    const setLocalServerConfig = vi.fn();
    const history: never[] = [];
    const localServerConfig = { host: '127.0.0.1' } as never;
    const chrome = toHistoryPanelHostChrome({
        handleCloseHistoryPanel,
        isDark: true,
        history,
        localCacheServerConnected: true,
        localCacheSettingsOpen: false,
        localServerConfig,
        setLocalCacheSettingsOpen,
        setLocalServerConfig,
    });
    expect(chrome.onClose).toBe(handleCloseHistoryPanel);
    expect(chrome.onSetLocalCacheSettingsOpen).toBe(setLocalCacheSettingsOpen);
    expect(chrome.onSetLocalServerConfig).toBe(setLocalServerConfig);
    expect(chrome.history).toBe(history);
    expect('isOpen' in chrome).toBe(false);
    expect('generate' in chrome).toBe(false);
    expect('onRefreshNanoBanana' in chrome).toBe(false);
});

it('routes replace-history through tombstone-free storage reload', () => {
    const setHistory = vi.fn();
    const setHistoryFromStorage = vi.fn();
    const setLightboxItem = vi.fn();
    const setLightboxOpen = vi.fn();
    const setBatchManageOpen = vi.fn();
    const handleHistoryPanelContextMenu = vi.fn();
    const handleRefreshVideo = vi.fn();
    const handleLoadMoreHistory = vi.fn();
    const actions = toHistoryPanelHostActions({
        setHistory,
        setHistoryFromStorage,
        setLightboxItem,
        setLightboxOpen,
        setBatchManageOpen,
        handleHistoryPanelContextMenu,
        handleRefreshVideo,
        handleRefreshAudio: vi.fn(),
        handleRefresh3d: vi.fn(),
        handleRefreshFalImage: vi.fn(),
        handleRefreshMjImage: vi.fn(),
        handleRefreshComfyTask: vi.fn(),
        historyHasMore: true,
        handleLoadMoreHistory,
    });
    expect(actions.onSetHistory).toBe(setHistory);
    expect(actions.onReplaceHistory).toBe(setHistoryFromStorage);
    expect(actions.onReplaceHistory).not.toBe(setHistory);
    expect(actions.onSetLightboxItem).toBe(setLightboxItem);
    expect(actions.onSetBatchManageOpen).toBe(setBatchManageOpen);
    expect(actions.hasMoreHistory).toBe(true);
    expect(actions.onLoadMoreHistory).toBe(handleLoadMoreHistory);
    expect('onRefreshNanoBanana' in actions).toBe(false);
    expect('setHistoryFromStorage' in actions).toBe(false);
});
