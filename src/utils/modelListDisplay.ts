/**
 * 模型接口配置：按模型 id 控制是否在画布模型列表中显示
 * 本地：localStorage；资源缓存：`Model list display/model_list_display.json`
 */

import { STORAGE_KEYS } from '../config/nodeDefaults';
import { CACHE_DIRECTORY_READY_EVENT } from './nodeCustomization';
import {
    parseSelectedAudioModelChannel,
    parseSelectedChatModelChannel,
    parseSelectedGenModelChannel,
    type AudioModelChannelId,
    type ChatModelChannelId,
    type GenModelChannelId,
} from './genModelChannel';

export const MODEL_LIST_DISPLAY_CHANGED_EVENT = 'qiaodoumayi-model-list-display-changed';

export interface ModelListDisplayFileV1 {
    version: 1;
    /** 勾选「隐藏」的模型 id 列表 */
    hiddenModelIds: string[];
    /** 绘画/视频节点下拉是否包含已隐藏模型 */
    showHiddenModelsInGenNodes?: boolean;
    /** 绘画/视频节点下拉是否隐藏 - Fal 渠道模型 */
    hideFalModelsInGenNodes?: boolean;
    /** 设置列表与绘画/视频节点下拉是否隐藏展示名含「官」的官方渠道模型 */
    hideOfficialChannelModels?: boolean;
    /** 设置列表与绘画/视频节点下拉是否隐藏即梦 CLI 模型 */
    hideJimengCliModels?: boolean;
    /** 绘画/视频节点下拉当前选中的 API 渠道（单选，默认 platform） */
    selectedGenModelChannel?: string;
    /** 文本节点 Chat 下拉当前选中的渠道（单选，默认 platform） */
    selectedChatModelChannel?: string;
    /** 音频节点下拉当前选中的渠道（单选，默认 platform） */
    selectedAudioModelChannel?: string;
    updatedAt?: string;
}

function parseHiddenIds(raw: string | null): string[] | null {
    if (raw == null || raw === '') return null;
    try {
        const p = JSON.parse(raw) as unknown;
        if (Array.isArray(p) && p.every((x) => typeof x === 'string')) {
            return p as string[];
        }
        if (p && typeof p === 'object' && Array.isArray((p as { hiddenModelIds?: unknown }).hiddenModelIds)) {
            const arr = (p as { hiddenModelIds: unknown[] }).hiddenModelIds;
            if (arr.every((x) => typeof x === 'string')) {
                return arr as string[];
            }
        }
    } catch {
        /* ignore */
    }
    return null;
}

export function normalizeHiddenModelIds(raw: string[] | null | undefined): string[] {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const id of raw ?? []) {
        const t = String(id ?? '').trim();
        if (t && !seen.has(t)) {
            seen.add(t);
            out.push(t);
        }
    }
    return out;
}

function parseModelListDisplayPayload(raw: string | null): ModelListDisplayFileV1 | null {
    if (raw == null || raw === '') return null;
    try {
        const p = JSON.parse(raw) as unknown;
        if (Array.isArray(p) && p.every((x) => typeof x === 'string')) {
            return { version: 1, hiddenModelIds: normalizeHiddenModelIds(p as string[]) };
        }
        if (p && typeof p === 'object') {
            const obj = p as ModelListDisplayFileV1;
            if (Array.isArray(obj.hiddenModelIds) && obj.hiddenModelIds.every((x) => typeof x === 'string')) {
                return {
                    version: 1,
                    hiddenModelIds: normalizeHiddenModelIds(obj.hiddenModelIds),
                    showHiddenModelsInGenNodes: obj.showHiddenModelsInGenNodes === true,
                    hideFalModelsInGenNodes: obj.hideFalModelsInGenNodes === true,
                    hideOfficialChannelModels: obj.hideOfficialChannelModels === true,
                    hideJimengCliModels: obj.hideJimengCliModels === true,
                    selectedGenModelChannel: parseSelectedGenModelChannel(obj.selectedGenModelChannel),
                    selectedChatModelChannel: parseSelectedChatModelChannel(obj.selectedChatModelChannel),
                    selectedAudioModelChannel: parseSelectedAudioModelChannel(obj.selectedAudioModelChannel),
                    updatedAt: obj.updatedAt,
                };
            }
        }
    } catch {
        /* ignore */
    }
    return null;
}

export function loadHiddenModelIdsFromLocalStorage(): string[] {
    try {
        const raw = localStorage.getItem(STORAGE_KEYS.MODEL_LIST_DISPLAY);
        const parsed = parseHiddenIds(raw);
        if (parsed) return normalizeHiddenModelIds(parsed);
        const file = parseModelListDisplayPayload(raw);
        return file?.hiddenModelIds ?? [];
    } catch {
        return [];
    }
}

export function loadShowHiddenModelsInGenNodesFromLocalStorage(): boolean {
    try {
        const raw = localStorage.getItem(STORAGE_KEYS.MODEL_LIST_DISPLAY);
        const file = parseModelListDisplayPayload(raw);
        return file?.showHiddenModelsInGenNodes === true;
    } catch {
        return false;
    }
}

export function loadHideFalModelsInGenNodesFromLocalStorage(): boolean {
    try {
        const raw = localStorage.getItem(STORAGE_KEYS.MODEL_LIST_DISPLAY);
        const file = parseModelListDisplayPayload(raw);
        return file?.hideFalModelsInGenNodes === true;
    } catch {
        return false;
    }
}

export function loadHideOfficialChannelModelsFromLocalStorage(): boolean {
    try {
        const raw = localStorage.getItem(STORAGE_KEYS.MODEL_LIST_DISPLAY);
        const file = parseModelListDisplayPayload(raw);
        return file?.hideOfficialChannelModels === true;
    } catch {
        return false;
    }
}

export function loadHideJimengCliModelsFromLocalStorage(): boolean {
    try {
        const raw = localStorage.getItem(STORAGE_KEYS.MODEL_LIST_DISPLAY);
        const file = parseModelListDisplayPayload(raw);
        return file?.hideJimengCliModels === true;
    } catch {
        return false;
    }
}

export function loadSelectedGenModelChannelFromLocalStorage(): GenModelChannelId {
    try {
        const raw = localStorage.getItem(STORAGE_KEYS.MODEL_LIST_DISPLAY);
        const file = parseModelListDisplayPayload(raw);
        return parseSelectedGenModelChannel(file?.selectedGenModelChannel);
    } catch {
        return parseSelectedGenModelChannel(undefined);
    }
}

export function loadSelectedChatModelChannelFromLocalStorage(): ChatModelChannelId {
    try {
        const raw = localStorage.getItem(STORAGE_KEYS.MODEL_LIST_DISPLAY);
        const file = parseModelListDisplayPayload(raw);
        return parseSelectedChatModelChannel(file?.selectedChatModelChannel);
    } catch {
        return parseSelectedChatModelChannel(undefined);
    }
}

export function loadSelectedAudioModelChannelFromLocalStorage(): AudioModelChannelId {
    try {
        const raw = localStorage.getItem(STORAGE_KEYS.MODEL_LIST_DISPLAY);
        const file = parseModelListDisplayPayload(raw);
        return parseSelectedAudioModelChannel(file?.selectedAudioModelChannel);
    } catch {
        return parseSelectedAudioModelChannel(undefined);
    }
}

export async function loadHiddenModelIdsFromCacheDirectory(): Promise<{
    hiddenModelIds: string[];
    showHiddenModelsInGenNodes: boolean;
    hideFalModelsInGenNodes: boolean;
    hideOfficialChannelModels: boolean;
    hideJimengCliModels: boolean;
    selectedGenModelChannel: GenModelChannelId;
    selectedChatModelChannel: ChatModelChannelId;
    selectedAudioModelChannel: AudioModelChannelId;
} | null> {
    const { localCacheManager } = await import('../hooks/useCacheDirectory');
    const disk = await localCacheManager.loadModelListDisplay();
    if (!disk) return null;
    return {
        hiddenModelIds: normalizeHiddenModelIds(disk.hiddenModelIds),
        showHiddenModelsInGenNodes: disk.showHiddenModelsInGenNodes === true,
        hideFalModelsInGenNodes: disk.hideFalModelsInGenNodes === true,
        hideOfficialChannelModels: disk.hideOfficialChannelModels === true,
        hideJimengCliModels: disk.hideJimengCliModels === true,
        selectedGenModelChannel: parseSelectedGenModelChannel(disk.selectedGenModelChannel),
        selectedChatModelChannel: parseSelectedChatModelChannel(disk.selectedChatModelChannel),
        selectedAudioModelChannel: parseSelectedAudioModelChannel(disk.selectedAudioModelChannel),
    };
}

export async function saveModelListDisplayToStorage(
    hiddenModelIds: string[],
    showHiddenModelsInGenNodes?: boolean,
    _hideFalModelsInGenNodes?: boolean,
    _hideOfficialChannelModels?: boolean,
    _hideJimengCliModels?: boolean,
    selectedGenModelChannel?: GenModelChannelId,
    selectedChatModelChannel?: ChatModelChannelId,
    selectedAudioModelChannel?: AudioModelChannelId,
): Promise<{
    hiddenModelIds: string[];
    showHiddenModelsInGenNodes: boolean;
    hideFalModelsInGenNodes: boolean;
    hideOfficialChannelModels: boolean;
    hideJimengCliModels: boolean;
    selectedGenModelChannel: GenModelChannelId;
    selectedChatModelChannel: ChatModelChannelId;
    selectedAudioModelChannel: AudioModelChannelId;
}> {
    const normalized = normalizeHiddenModelIds(hiddenModelIds);
    const showHidden = showHiddenModelsInGenNodes === true;
    const hideFal = false;
    const hideOfficial = false;
    const hideJimengCli = false;
    const selectedChannel = selectedGenModelChannel === undefined
        ? loadSelectedGenModelChannelFromLocalStorage()
        : parseSelectedGenModelChannel(selectedGenModelChannel);
    const selectedChatChannel = selectedChatModelChannel === undefined
        ? loadSelectedChatModelChannelFromLocalStorage()
        : parseSelectedChatModelChannel(selectedChatModelChannel);
    const selectedAudioChannel = selectedAudioModelChannel === undefined
        ? loadSelectedAudioModelChannelFromLocalStorage()
        : parseSelectedAudioModelChannel(selectedAudioModelChannel);
    const payload: ModelListDisplayFileV1 = {
        version: 1,
        hiddenModelIds: normalized,
        showHiddenModelsInGenNodes: showHidden,
        hideFalModelsInGenNodes: hideFal,
        hideOfficialChannelModels: hideOfficial,
        hideJimengCliModels: hideJimengCli,
        selectedGenModelChannel: selectedChannel,
        selectedChatModelChannel: selectedChatChannel,
        selectedAudioModelChannel: selectedAudioChannel,
        updatedAt: new Date().toISOString(),
    };
    try {
        localStorage.setItem(STORAGE_KEYS.MODEL_LIST_DISPLAY, JSON.stringify(payload, null, 0));
    } catch (e) {
        console.warn('[modelListDisplay] localStorage save failed', e);
    }
    const { localCacheManager } = await import('../hooks/useCacheDirectory');
    await localCacheManager.saveModelListDisplay(payload);
    window.dispatchEvent(
        new CustomEvent(MODEL_LIST_DISPLAY_CHANGED_EVENT, {
            detail: {
                hiddenModelIds: normalized,
                showHiddenModelsInGenNodes: showHidden,
                hideFalModelsInGenNodes: hideFal,
                hideOfficialChannelModels: hideOfficial,
                hideJimengCliModels: hideJimengCli,
                selectedGenModelChannel: selectedChannel,
                selectedChatModelChannel: selectedChatChannel,
                selectedAudioModelChannel: selectedAudioChannel,
            },
        }),
    );
    return {
        hiddenModelIds: normalized,
        showHiddenModelsInGenNodes: showHidden,
        hideFalModelsInGenNodes: hideFal,
        hideOfficialChannelModels: hideOfficial,
        hideJimengCliModels: hideJimengCli,
        selectedGenModelChannel: selectedChannel,
        selectedChatModelChannel: selectedChatChannel,
        selectedAudioModelChannel: selectedAudioChannel,
    };
}

function loadFlagsFromLocalStorage(): {
    showHidden: boolean;
    hideFal: boolean;
    hideOfficial: boolean;
    hideJimengCli: boolean;
    selectedChannel: GenModelChannelId;
    selectedChatChannel: ChatModelChannelId;
    selectedAudioChannel: AudioModelChannelId;
} {
    return {
        showHidden: loadShowHiddenModelsInGenNodesFromLocalStorage(),
        hideFal: loadHideFalModelsInGenNodesFromLocalStorage(),
        hideOfficial: loadHideOfficialChannelModelsFromLocalStorage(),
        hideJimengCli: loadHideJimengCliModelsFromLocalStorage(),
        selectedChannel: loadSelectedGenModelChannelFromLocalStorage(),
        selectedChatChannel: loadSelectedChatModelChannelFromLocalStorage(),
        selectedAudioChannel: loadSelectedAudioModelChannelFromLocalStorage(),
    };
}

export async function saveHiddenModelIdsToStorage(hiddenModelIds: string[]): Promise<string[]> {
    const { showHidden, hideFal, hideOfficial, hideJimengCli } = loadFlagsFromLocalStorage();
    const result = await saveModelListDisplayToStorage(
        hiddenModelIds,
        showHidden,
        hideFal,
        hideOfficial,
        hideJimengCli,
    );
    return result.hiddenModelIds;
}

export async function saveShowHiddenModelsInGenNodesToStorage(show: boolean): Promise<boolean> {
    const hiddenModelIds = loadHiddenModelIdsFromLocalStorage();
    const { hideFal, hideOfficial, hideJimengCli } = loadFlagsFromLocalStorage();
    const result = await saveModelListDisplayToStorage(
        hiddenModelIds,
        show,
        hideFal,
        hideOfficial,
        hideJimengCli,
    );
    return result.showHiddenModelsInGenNodes;
}

export async function saveSelectedGenModelChannelToStorage(channel: GenModelChannelId): Promise<GenModelChannelId> {
    const hiddenModelIds = loadHiddenModelIdsFromLocalStorage();
    const { showHidden, hideFal, hideOfficial, hideJimengCli } = loadFlagsFromLocalStorage();
    const result = await saveModelListDisplayToStorage(
        hiddenModelIds,
        showHidden,
        hideFal,
        hideOfficial,
        hideJimengCli,
        channel,
    );
    return result.selectedGenModelChannel;
}

export async function saveSelectedChatModelChannelToStorage(channel: ChatModelChannelId): Promise<ChatModelChannelId> {
    const hiddenModelIds = loadHiddenModelIdsFromLocalStorage();
    const { showHidden, hideFal, hideOfficial, hideJimengCli, selectedChannel, selectedAudioChannel } = loadFlagsFromLocalStorage();
    const result = await saveModelListDisplayToStorage(
        hiddenModelIds,
        showHidden,
        hideFal,
        hideOfficial,
        hideJimengCli,
        selectedChannel,
        channel,
        selectedAudioChannel,
    );
    return result.selectedChatModelChannel;
}

export async function saveSelectedAudioModelChannelToStorage(channel: AudioModelChannelId): Promise<AudioModelChannelId> {
    const hiddenModelIds = loadHiddenModelIdsFromLocalStorage();
    const { showHidden, hideFal, hideOfficial, hideJimengCli, selectedChannel, selectedChatChannel } = loadFlagsFromLocalStorage();
    const result = await saveModelListDisplayToStorage(
        hiddenModelIds,
        showHidden,
        hideFal,
        hideOfficial,
        hideJimengCli,
        selectedChannel,
        selectedChatChannel,
        channel,
    );
    return result.selectedAudioModelChannel;
}

export { CACHE_DIRECTORY_READY_EVENT };
