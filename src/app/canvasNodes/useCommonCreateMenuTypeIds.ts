import { useCallback, useEffect, useState } from 'react';
import {
    CACHE_DIRECTORY_READY_EVENT,
    loadCommonNodeTypesFromCacheDirectory,
    loadCommonNodeTypesFromLocalStorage,
    NODE_CUSTOMIZATION_CHANGED_EVENT,
} from '../../utils/nodeCustomization';

export function useCommonCreateMenuTypeIds() {
    const [typeIds, setTypeIds] = useState<string[]>(loadCommonNodeTypesFromLocalStorage);
    const reloadFromCacheDirectory = useCallback(() => {
        void loadCommonNodeTypesFromCacheDirectory().then((diskTypeIds) => {
            if (diskTypeIds?.length) setTypeIds(diskTypeIds);
        });
    }, []);

    useEffect(() => {
        reloadFromCacheDirectory();
    }, [reloadFromCacheDirectory]);

    useEffect(() => {
        const reloadFromLocalStorage = () => setTypeIds(loadCommonNodeTypesFromLocalStorage());
        window.addEventListener(NODE_CUSTOMIZATION_CHANGED_EVENT, reloadFromLocalStorage);
        window.addEventListener(CACHE_DIRECTORY_READY_EVENT, reloadFromCacheDirectory);
        return () => {
            window.removeEventListener(NODE_CUSTOMIZATION_CHANGED_EVENT, reloadFromLocalStorage);
            window.removeEventListener(CACHE_DIRECTORY_READY_EVENT, reloadFromCacheDirectory);
        };
    }, [reloadFromCacheDirectory]);

    return [typeIds, setTypeIds] as const;
}
