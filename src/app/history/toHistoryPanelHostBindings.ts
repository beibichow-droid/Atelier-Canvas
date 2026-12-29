import type { HistoryPanelHostProps } from '../HistoryPanelHost';

export type HistoryPanelHostChrome = Pick<
    HistoryPanelHostProps,
    | 'onClose'
    | 'isDark'
    | 'history'
    | 'localCacheServerConnected'
    | 'localCacheSettingsOpen'
    | 'localServerConfig'
    | 'onSetLocalCacheSettingsOpen'
    | 'onSetLocalServerConfig'
    | 'getCanvasNodes'
>;

export type HistoryPanelHostActions = Pick<
    HistoryPanelHostProps,
    | 'onSetHistory'
    | 'onReplaceHistory'
    | 'onSetLightboxItem'
    | 'onSetLightboxOpen'
    | 'onSetBatchManageOpen'
    | 'onHistoryContextMenu'
    | 'onRefreshVideo'
    | 'onRefreshAudio'
    | 'onRefresh3d'
    | 'onRefreshFalImage'
    | 'onRefreshMjImage'
    | 'onRefreshComfyTask'
    | 'hasMoreHistory'
    | 'onLoadMoreHistory'
>;

/** Viewport history chrome. Does not invent NanoBanana refresh App never wired. */
export function toHistoryPanelHostChrome(params: {
    handleCloseHistoryPanel: NonNullable<HistoryPanelHostChrome['onClose']>;
    isDark: HistoryPanelHostChrome['isDark'];
    history: HistoryPanelHostChrome['history'];
    localCacheServerConnected: HistoryPanelHostChrome['localCacheServerConnected'];
    localCacheSettingsOpen: HistoryPanelHostChrome['localCacheSettingsOpen'];
    localServerConfig: HistoryPanelHostChrome['localServerConfig'];
    setLocalCacheSettingsOpen: HistoryPanelHostChrome['onSetLocalCacheSettingsOpen'];
    setLocalServerConfig: HistoryPanelHostChrome['onSetLocalServerConfig'];
    getCanvasNodes?: HistoryPanelHostChrome['getCanvasNodes'];
}): HistoryPanelHostChrome {
    return {
        onClose: params.handleCloseHistoryPanel,
        isDark: params.isDark,
        history: params.history,
        localCacheServerConnected: params.localCacheServerConnected,
        localCacheSettingsOpen: params.localCacheSettingsOpen,
        localServerConfig: params.localServerConfig,
        onSetLocalCacheSettingsOpen: params.setLocalCacheSettingsOpen,
        onSetLocalServerConfig: params.setLocalServerConfig,
        getCanvasNodes: params.getCanvasNodes,
    };
}

/**
 * History mutations, lightbox, batch manage, refresh, paging.
 * onReplaceHistory is the tombstone-free reload path.
 */
export function toHistoryPanelHostActions(params: {
    setHistory: HistoryPanelHostActions['onSetHistory'];
    setHistoryFromStorage: NonNullable<HistoryPanelHostActions['onReplaceHistory']>;
    setLightboxItem: HistoryPanelHostActions['onSetLightboxItem'];
    setLightboxOpen: HistoryPanelHostActions['onSetLightboxOpen'];
    setBatchManageOpen: HistoryPanelHostActions['onSetBatchManageOpen'];
    handleHistoryPanelContextMenu: HistoryPanelHostActions['onHistoryContextMenu'];
    handleRefreshVideo: HistoryPanelHostActions['onRefreshVideo'];
    handleRefreshAudio: HistoryPanelHostActions['onRefreshAudio'];
    handleRefresh3d: HistoryPanelHostActions['onRefresh3d'];
    handleRefreshFalImage: HistoryPanelHostActions['onRefreshFalImage'];
    handleRefreshMjImage: HistoryPanelHostActions['onRefreshMjImage'];
    handleRefreshComfyTask: HistoryPanelHostActions['onRefreshComfyTask'];
    historyHasMore: HistoryPanelHostActions['hasMoreHistory'];
    handleLoadMoreHistory: HistoryPanelHostActions['onLoadMoreHistory'];
}): HistoryPanelHostActions {
    return {
        onSetHistory: params.setHistory,
        onReplaceHistory: params.setHistoryFromStorage,
        onSetLightboxItem: params.setLightboxItem,
        onSetLightboxOpen: params.setLightboxOpen,
        onSetBatchManageOpen: params.setBatchManageOpen,
        onHistoryContextMenu: params.handleHistoryPanelContextMenu,
        onRefreshVideo: params.handleRefreshVideo,
        onRefreshAudio: params.handleRefreshAudio,
        onRefresh3d: params.handleRefresh3d,
        onRefreshFalImage: params.handleRefreshFalImage,
        onRefreshMjImage: params.handleRefreshMjImage,
        onRefreshComfyTask: params.handleRefreshComfyTask,
        hasMoreHistory: params.historyHasMore,
        onLoadMoreHistory: params.handleLoadMoreHistory,
    };
}
