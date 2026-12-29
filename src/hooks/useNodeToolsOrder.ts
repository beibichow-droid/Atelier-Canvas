import { useEffect, useState } from 'react';
import { CACHE_DIRECTORY_READY_EVENT } from '../utils/nodeCustomization';
import {
    NODE_TOOLS_ORDER_CHANGED_EVENT,
    loadNodeToolsOrderFromCacheDirectory,
    loadNodeToolsOrderFromLocalStorage,
} from '../utils/nodeToolsOrder';

export function useNodeToolsOrder() {
    const [itemKeys, setItemKeys] = useState(() => loadNodeToolsOrderFromLocalStorage());
    const [orderModalOpen, setOrderModalOpen] = useState(false);

    useEffect(() => {
        const reloadFromDisk = async () => {
            const diskOrder = await loadNodeToolsOrderFromCacheDirectory();
            if (diskOrder) setItemKeys(diskOrder);
        };
        void reloadFromDisk();
        const onCacheReady = () => void reloadFromDisk();
        const onOrderChanged = (e: Event) => {
            const detail = (e as CustomEvent<{ itemKeys?: string[] }>).detail;
            if (detail?.itemKeys?.length) setItemKeys(detail.itemKeys);
        };
        window.addEventListener(CACHE_DIRECTORY_READY_EVENT, onCacheReady);
        window.addEventListener(NODE_TOOLS_ORDER_CHANGED_EVENT, onOrderChanged);
        return () => {
            window.removeEventListener(CACHE_DIRECTORY_READY_EVENT, onCacheReady);
            window.removeEventListener(NODE_TOOLS_ORDER_CHANGED_EVENT, onOrderChanged);
        };
    }, []);

    return { itemKeys, setItemKeys, orderModalOpen, setOrderModalOpen };
}
