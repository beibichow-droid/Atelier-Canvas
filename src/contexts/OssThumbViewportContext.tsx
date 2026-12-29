import React, { createContext, useCallback, useContext, useEffect, useRef, useSyncExternalStore } from 'react';
import type { OssThumbZone } from '../utils/ossThumbViewport';
import { isGlobalOssUploadEnabled } from '../utils/globalOssMaterial';

/**
 * 按 nodeId 精确订阅的 OSS 视口分区存储：
 * Context value 仅携带稳定 store 引用，彻底消除 zoneMap 每次变更时穿透全部 React.memo
 * 强制唤醒整张画布重型节点（InputImageNode / GenImageVideoNodeInline）的问题。
 */
class OssThumbViewportStore {
    private enabled = false;
    private zoneMap: Map<string, OssThumbZone> = new Map();
    private nodeListeners = new Map<string, Set<() => void>>();
    private enabledListeners = new Set<() => void>();

    getEnabled = (): boolean => this.enabled;

    getZone = (nodeId: string): OssThumbZone => {
        if (!this.enabled) return 'off';
        return this.zoneMap.get(nodeId) ?? 'far';
    };

    subscribeEnabled = (listener: () => void): (() => void) => {
        this.enabledListeners.add(listener);
        return () => {
            this.enabledListeners.delete(listener);
        };
    };

    subscribeNode = (nodeId: string, listener: () => void): (() => void) => {
        let set = this.nodeListeners.get(nodeId);
        if (!set) {
            set = new Set();
            this.nodeListeners.set(nodeId, set);
        }
        set.add(listener);
        return () => {
            const current = this.nodeListeners.get(nodeId);
            if (!current) return;
            current.delete(listener);
            if (current.size === 0) this.nodeListeners.delete(nodeId);
        };
    };

    /** 仅通知 enabled 或自身 zone 真正发生变化的节点订阅者 */
    commit(nextEnabled: boolean, nextZoneMap: Map<string, OssThumbZone>): void {
        const prevEnabled = this.enabled;
        const prevZoneMap = this.zoneMap;
        const enabledChanged = prevEnabled !== nextEnabled;
        if (!enabledChanged && prevZoneMap === nextZoneMap) return;

        this.enabled = nextEnabled;
        this.zoneMap = nextZoneMap;

        if (enabledChanged) {
            this.enabledListeners.forEach((cb) => {
                try { cb(); } catch { /* ignore */ }
            });
            // enabled 切换时通知所有已订阅节点重读
            this.nodeListeners.forEach((listeners) => {
                listeners.forEach((cb) => {
                    try { cb(); } catch { /* ignore */ }
                });
            });
            return;
        }

        // 仅遍历当前已订阅的节点集合（O(已挂载订阅节点数)），只唤醒 zone 真正变化的节点
        this.nodeListeners.forEach((listeners, nodeId) => {
            const prevZone = prevZoneMap.get(nodeId) ?? 'far';
            const nextZone = nextZoneMap.get(nodeId) ?? 'far';
            if (prevZone === nextZone) return;
            listeners.forEach((cb) => {
                try { cb(); } catch { /* ignore */ }
            });
        });
    }
}

const fallbackStore = new OssThumbViewportStore();
const OssThumbViewportStoreContext = createContext<OssThumbViewportStore>(fallbackStore);

export function OssThumbViewportProvider({
    zoneMap,
    children,
}: {
    zoneMap: Map<string, OssThumbZone>;
    children: React.ReactNode;
}): React.ReactElement {
    const enabled = isGlobalOssUploadEnabled();
    const storeRef = useRef<OssThumbViewportStore | null>(null);
    if (!storeRef.current) {
        storeRef.current = new OssThumbViewportStore();
        // 首次挂载同步写入初始值，避免首帧读到默认值后再二次闪烁
        storeRef.current.commit(enabled, zoneMap);
    }
    const store = storeRef.current;

    useEffect(() => {
        store.commit(enabled, zoneMap);
    }, [store, enabled, zoneMap]);

    return (
        <OssThumbViewportStoreContext.Provider value={store}>
            {children}
        </OssThumbViewportStoreContext.Provider>
    );
}

/** 全局 OSS 缩略图视口档位；未启用 OSS 时恒为 off。仅在当前 nodeId 档位变化时重渲染。 */
export function useOssThumbZone(nodeId: string): OssThumbZone {
    const store = useContext(OssThumbViewportStoreContext);
    const subscribe = useCallback(
        (onStoreChange: () => void) => store.subscribeNode(nodeId, onStoreChange),
        [store, nodeId],
    );
    const getSnapshot = useCallback(() => store.getZone(nodeId), [store, nodeId]);
    return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

export function useOssThumbViewportEnabled(): boolean {
    const store = useContext(OssThumbViewportStoreContext);
    return useSyncExternalStore(store.subscribeEnabled, store.getEnabled, store.getEnabled);
}
