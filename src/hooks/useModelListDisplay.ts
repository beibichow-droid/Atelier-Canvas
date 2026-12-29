/**
 * 画布模型列表显示/隐藏（按 apiConfig.id，在模型接口配置中勾选「隐藏」）
 */

import { useState, useEffect, useCallback, useMemo } from 'react';
import {
    loadHiddenModelIdsFromLocalStorage,
    loadHiddenModelIdsFromCacheDirectory,
    loadShowHiddenModelsInGenNodesFromLocalStorage,
    loadSelectedGenModelChannelFromLocalStorage,
    loadSelectedChatModelChannelFromLocalStorage,
    loadSelectedAudioModelChannelFromLocalStorage,
    saveHiddenModelIdsToStorage,
    saveShowHiddenModelsInGenNodesToStorage,
    saveSelectedGenModelChannelToStorage,
    saveSelectedChatModelChannelToStorage,
    saveSelectedAudioModelChannelToStorage,
    MODEL_LIST_DISPLAY_CHANGED_EVENT,
    CACHE_DIRECTORY_READY_EVENT,
} from '../utils/modelListDisplay';
import type { AudioModelChannelId, ChatModelChannelId, GenModelChannelId } from '../utils/genModelChannel';

export function useModelListDisplay() {
    const [hiddenModelIds, setHiddenModelIds] = useState<string[]>(() => loadHiddenModelIdsFromLocalStorage());
    const [showHiddenModelsInGenNodes, setShowHiddenModelsInGenNodesState] = useState<boolean>(() =>
        loadShowHiddenModelsInGenNodesFromLocalStorage(),
    );
    const [selectedGenModelChannel, setSelectedGenModelChannelState] = useState<GenModelChannelId>(() =>
        loadSelectedGenModelChannelFromLocalStorage(),
    );
    const [selectedChatModelChannel, setSelectedChatModelChannelState] = useState<ChatModelChannelId>(() =>
        loadSelectedChatModelChannelFromLocalStorage(),
    );
    const [selectedAudioModelChannel, setSelectedAudioModelChannelState] = useState<AudioModelChannelId>(() =>
        loadSelectedAudioModelChannelFromLocalStorage(),
    );

    const hiddenSet = useMemo(() => new Set(hiddenModelIds), [hiddenModelIds]);

    const reloadFromCacheDirectory = useCallback(() => {
        void loadHiddenModelIdsFromCacheDirectory().then((disk) => {
            if (disk != null) {
                setHiddenModelIds(previous => previous.length === disk.hiddenModelIds.length &&
                    previous.every((id, index) => id === disk.hiddenModelIds[index]) ? previous : disk.hiddenModelIds);
                setShowHiddenModelsInGenNodesState(disk.showHiddenModelsInGenNodes);
                setSelectedGenModelChannelState(disk.selectedGenModelChannel);
                setSelectedChatModelChannelState(disk.selectedChatModelChannel);
                setSelectedAudioModelChannelState(disk.selectedAudioModelChannel);
            }
        });
    }, []);

    useEffect(() => {
        reloadFromCacheDirectory();
    }, [reloadFromCacheDirectory]);

    useEffect(() => {
        const onChanged = () => {
            const hiddenIds = loadHiddenModelIdsFromLocalStorage();
            setHiddenModelIds(previous => previous.length === hiddenIds.length &&
                previous.every((id, index) => id === hiddenIds[index]) ? previous : hiddenIds);
            setShowHiddenModelsInGenNodesState(loadShowHiddenModelsInGenNodesFromLocalStorage());
            setSelectedGenModelChannelState(loadSelectedGenModelChannelFromLocalStorage());
            setSelectedChatModelChannelState(loadSelectedChatModelChannelFromLocalStorage());
            setSelectedAudioModelChannelState(loadSelectedAudioModelChannelFromLocalStorage());
        };
        window.addEventListener(MODEL_LIST_DISPLAY_CHANGED_EVENT, onChanged);
        window.addEventListener(CACHE_DIRECTORY_READY_EVENT, reloadFromCacheDirectory);
        return () => {
            window.removeEventListener(MODEL_LIST_DISPLAY_CHANGED_EVENT, onChanged);
            window.removeEventListener(CACHE_DIRECTORY_READY_EVENT, reloadFromCacheDirectory);
        };
    }, [reloadFromCacheDirectory]);

    const isModelHiddenInList = useCallback((modelId: string) => hiddenSet.has(modelId), [hiddenSet]);

    const setModelHiddenInList = useCallback((modelId: string, hidden: boolean) => {
        setHiddenModelIds((prev) => {
            const set = new Set(prev);
            if (hidden) {
                set.add(modelId);
            } else {
                set.delete(modelId);
            }
            const next = Array.from(set);
            void saveHiddenModelIdsToStorage(next);
            return next;
        });
    }, []);

    const clearHiddenModelsInList = useCallback(() => {
        setHiddenModelIds((prev) => {
            if (prev.length === 0) return prev;
            void saveHiddenModelIdsToStorage([]);
            return [];
        });
    }, []);

    const setShowHiddenModelsInGenNodes = useCallback((show: boolean) => {
        setShowHiddenModelsInGenNodesState(show);
        void saveShowHiddenModelsInGenNodesToStorage(show);
    }, []);

    const setSelectedGenModelChannel = useCallback((channel: GenModelChannelId) => {
        setSelectedGenModelChannelState(channel);
        void saveSelectedGenModelChannelToStorage(channel);
    }, []);

    const setSelectedChatModelChannel = useCallback((channel: ChatModelChannelId) => {
        setSelectedChatModelChannelState(channel);
        void saveSelectedChatModelChannelToStorage(channel);
    }, []);

    const setSelectedAudioModelChannel = useCallback((channel: AudioModelChannelId) => {
        setSelectedAudioModelChannelState(channel);
        void saveSelectedAudioModelChannelToStorage(channel);
    }, []);

    const filterModelListDisplay = useCallback(
        <T extends { id: string }>(items: T[]): T[] => {
            if (hiddenSet.size === 0) return items;
            return items.filter((item) => !hiddenSet.has(item.id));
        },
        [hiddenSet],
    );

    return {
        hiddenModelIds,
        isModelHiddenInList,
        setModelHiddenInList,
        clearHiddenModelsInList,
        filterModelListDisplay,
        showHiddenModelsInGenNodes,
        setShowHiddenModelsInGenNodes,
        selectedGenModelChannel,
        setSelectedGenModelChannel,
        selectedChatModelChannel,
        setSelectedChatModelChannel,
        selectedAudioModelChannel,
        setSelectedAudioModelChannel,
    };
}
