import { useCallback, useEffect, useState } from 'react';
import {
    loadSavedApiKeys,
    SAVED_API_KEYS_CHANGED_EVENT,
    SAVED_API_KEYS_STORAGE_KEY,
    type SavedApiKeyItem,
} from '../utils/savedApiKeys';

/** 订阅设置面板常用 KEY 列表，供画布节点 KEY 下拉同步 */
export function useSavedApiKeys(): SavedApiKeyItem[] {
    const [savedApiKeys, setSavedApiKeys] = useState<SavedApiKeyItem[]>(() => loadSavedApiKeys());

    const refresh = useCallback(() => {
        setSavedApiKeys(loadSavedApiKeys());
    }, []);

    useEffect(() => {
        const onStorage = (e: StorageEvent) => {
            if (e.key === null || e.key === SAVED_API_KEYS_STORAGE_KEY) refresh();
        };
        window.addEventListener('storage', onStorage);
        window.addEventListener(SAVED_API_KEYS_CHANGED_EVENT, refresh);
        return () => {
            window.removeEventListener('storage', onStorage);
            window.removeEventListener(SAVED_API_KEYS_CHANGED_EVENT, refresh);
        };
    }, [refresh]);

    return savedApiKeys;
}
