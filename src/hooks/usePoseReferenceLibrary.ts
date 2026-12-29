/**
 * usePoseReferenceLibrary - 姿势参考库状态与本地文件夹读取
 * Tauri：选择文件夹 → readDir 列出图片（不生成 convertFileSrc），预览按需 readFile→blob 并缓存
 * 浏览器：选择多个图片文件 → Object URL 展示并插入
 * Eagle：通过 Eagle API 浏览素材库，点击插入画布（需 Tauri + Eagle 运行）
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { loadEagleLibrary } from '../services/eagleLibrary';
import type { PoseReferenceItem } from '../config/poseReferenceLibrary';
import {
    isTauriEnv,
    choosePoseFolderTauri,
    loadPoseLibraryFromStoredPath,
    loadPoseLibraryByPath,
    clearPoseLibraryFolder,
    savePoseLibraryFolders,
    readLocalFileAsBlobUrl,
    readLocalFileAsBlob,
} from '../config/poseReferenceLibrary';
import { getBorrowedLocalObjectUrl } from '../utils/localObjectUrlRegistry';
import {
    checkEagleAvailable,
    getEagleItemThumbnailPath,
    getEagleItemFilePath,
    getEagleLibraryInfo,
    resetEaglePackagedFallback,
    type EagleFolder,
} from '../services/eagleService';

function fileNameWithoutExt(name: string): string {
    return name.replace(/\.[^.]+$/, '').trim() || name;
}

const FAVORITES_STORAGE_KEY = 'pose_reference_favorites';

function loadFavorites(): Set<string> {
    try {
        const raw = localStorage.getItem(FAVORITES_STORAGE_KEY);
        if (raw) {
            const arr = JSON.parse(raw) as string[];
            return new Set(Array.isArray(arr) ? arr : []);
        }
    } catch (_) {}
    return new Set();
}

function saveFavorites(ids: Set<string>) {
    try {
        localStorage.setItem(FAVORITES_STORAGE_KEY, JSON.stringify([...ids]));
    } catch (_) {}
}

/** 每个文件夹的 items 缓存，避免切换时重复读盘 */
const itemsCacheByPath = new Map<string, PoseReferenceItem[]>();
const CACHE_MAX_FOLDERS = 20;

function evictItemsCache() {
    if (itemsCacheByPath.size <= CACHE_MAX_FOLDERS) return;
    const keys = [...itemsCacheByPath.keys()];
    for (let i = 0; i < keys.length - CACHE_MAX_FOLDERS; i++) {
        itemsCacheByPath.delete(keys[i]);
    }
}

const EAGLE_ID_PREFIX = 'eagle:';
export function usePoseReferenceLibrary(options?: { enabled?: boolean; initialDataSource?: 'local' | 'eagle' }) {
    const enabled = options?.enabled !== false;
    const initialDataSource = options?.initialDataSource ?? 'local';
    const [dataSource, setDataSource] = useState<'local' | 'eagle'>(initialDataSource);
    const [folderPaths, setFolderPaths] = useState<string[]>([]);
    const [currentPath, setCurrentPath] = useState<string | null>(null);
    const [items, setItems] = useState<PoseReferenceItem[]>([]);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [favoritedIds, setFavoritedIds] = useState<Set<string>>(loadFavorites);

    // Eagle 模式
    const [eagleAvailable, setEagleAvailable] = useState(false);
    const [eagleItems, setEagleItems] = useState<PoseReferenceItem[]>([]);
    const [eagleLoadCount, setEagleLoadCount] = useState(0);
    const eagleRequest = useRef(0);
    const eagleLibraryPath = useRef('');
    useEffect(() => () => { eagleRequest.current++; }, [enabled]);
    const [eagleFolders, setEagleFolders] = useState<EagleFolder[]>([]);
    const [currentEagleFolderId, setCurrentEagleFolderId] = useState<string | null>(null);

    useEffect(() => {
        saveFavorites(favoritedIds);
    }, [favoritedIds]);

    const toggleFavorite = useCallback((id: string) => {
        setFavoritedIds((prev) => {
            const next = new Set(prev);
            if (next.has(id)) next.delete(id);
            else next.add(id);
            return next;
        });
    }, []);

    const isTauri = isTauriEnv();

    /** 加载当前文件夹的 items（优先用缓存） */
    const loadItemsForPath = useCallback(
        async (path: string): Promise<PoseReferenceItem[]> => {
            const cached = itemsCacheByPath.get(path);
            if (cached) return cached;
            const list = await loadPoseLibraryByPath(path);
            itemsCacheByPath.set(path, list);
            evictItemsCache();
            return list;
        },
        []
    );

    /** 初始化：从 storage 恢复文件夹列表并加载当前项 */
    const loadStored = useCallback(async () => {
        if (!isTauri) return;
        setLoading(true);
        setError(null);
        try {
            const { folderPaths: paths, currentPath: cur } = await loadPoseLibraryFromStoredPath();
            setFolderPaths(paths);
            setCurrentPath(cur);
            if (cur) {
                const list = await loadItemsForPath(cur);
                setItems(list);
            } else {
                setItems([]);
            }
        } catch (e) {
            setError((e as Error).message || '加载失败');
            setItems([]);
        } finally {
            setLoading(false);
        }
    }, [isTauri, loadItemsForPath]);

    useEffect(() => {
        if (!enabled || initialDataSource === 'eagle') return;
        loadStored();
    }, [enabled, initialDataSource, loadStored]);

    /** 添加文件夹（选择目录并加入列表，并切换为当前） */
    const chooseFolder = useCallback(async () => {
        if (!isTauri) return;
        setLoading(true);
        setError(null);
        try {
            const result = await choosePoseFolderTauri();
            if (!result) return;
            const { folderPath, items: list } = result;
            const nextPaths = folderPaths.includes(folderPath)
                ? folderPaths
                : [...folderPaths, folderPath];
            itemsCacheByPath.set(folderPath, list);
            evictItemsCache();
            setFolderPaths(nextPaths);
            setCurrentPath(folderPath);
            setItems(list);
            savePoseLibraryFolders(nextPaths, folderPath);
        } catch (e) {
            setError((e as Error).message || '选择文件夹失败');
        } finally {
            setLoading(false);
        }
    }, [isTauri, folderPaths]);

    /** 切换到指定路径的文件夹（优先读缓存，性能优化） */
    const switchFolder = useCallback(
        async (path: string) => {
            if (path === currentPath) return;
            if (!folderPaths.includes(path)) return;
            setCurrentPath(path);
            setError(null);
            const cached = itemsCacheByPath.get(path);
            if (cached) {
                setItems(cached);
                savePoseLibraryFolders(folderPaths, path);
                return;
            }
            setLoading(true);
            try {
                const list = await loadItemsForPath(path);
                setItems(list);
                savePoseLibraryFolders(folderPaths, path);
            } catch (e) {
                setError((e as Error).message || '加载失败');
                setItems([]);
            } finally {
                setLoading(false);
            }
        },
        [currentPath, folderPaths, loadItemsForPath]
    );

    /** 移除当前文件夹并从列表删除 */
    const removeCurrentFolder = useCallback(() => {
        if (!currentPath) return;
        const idx = folderPaths.indexOf(currentPath);
        const nextPaths = folderPaths.filter((p) => p !== currentPath);
        itemsCacheByPath.delete(currentPath);
        setFolderPaths(nextPaths);
        if (nextPaths.length === 0) {
            setCurrentPath(null);
            setItems([]);
            clearPoseLibraryFolder();
            return;
        }
        const nextCurrent = nextPaths[Math.min(idx, nextPaths.length - 1)];
        setCurrentPath(nextCurrent);
        savePoseLibraryFolders(nextPaths, nextCurrent);
        const cached = itemsCacheByPath.get(nextCurrent);
        if (cached) {
            setItems(cached);
        } else {
            setLoading(true);
            loadItemsForPath(nextCurrent)
                .then((list) => {
                    setItems(list);
                    itemsCacheByPath.set(nextCurrent, list);
                })
                .catch(() => setItems([]))
                .finally(() => setLoading(false));
        }
    }, [currentPath, folderPaths, loadItemsForPath]);

    /** 浏览器：从选中的多个文件生成列表（单次会话，无多文件夹） */
    const setItemsFromFiles = useCallback((files: File[]) => {
        const list: PoseReferenceItem[] = files.map((file, i) => ({
            id: `pose-file-${i}-${Date.now()}`,
            title: fileNameWithoutExt(file.name),
            category: '本地',
            imageUrl: URL.createObjectURL(file),
            file,
        }));
        setItems(list);
        setCurrentPath(null);
        setError(null);
    }, []);

    /** 清除全部已保存文件夹 */
    const clearFolder = useCallback(() => {
        clearPoseLibraryFolder();
        itemsCacheByPath.clear();
        setFolderPaths([]);
        setCurrentPath(null);
        setItems([]);
        setError(null);
    }, []);

    /** 刷新完整元数据快照，切换目录只筛选快照，不截断为 500 项。 */
    const connectEagle = useCallback(async (refresh = true) => {
        if (!isTauri) return;
        const request = ++eagleRequest.current;
        const current = () => eagleRequest.current === request;
        setLoading(true);
        setEagleLoadCount(0);
        setError(null);
        resetEaglePackagedFallback();
        try {
            if (!await checkEagleAvailable()) throw new Error('请先打开 Eagle 应用');
            if (!current()) return;
            setDataSource('eagle');
            if (!refresh && eagleLibraryPath.current) {
                const info = await getEagleLibraryInfo();
                if (!current()) return;
                if (info.library.path === eagleLibraryPath.current) return;
            }
            const snapshot = await loadEagleLibrary(count => { if (current()) setEagleLoadCount(count); }, current);
            if (!snapshot || !current()) return;
            setEagleAvailable(true);
            setEagleFolders(snapshot.folders);
            setEagleItems(snapshot.items);
            eagleLibraryPath.current = snapshot.libraryPath;
            setCurrentEagleFolderId(null);
        } catch (e) {
            if (!current()) return;
            setError((e as Error).message || '连接 Eagle 失败');
            setEagleAvailable(false);
            eagleLibraryPath.current = '';
        } finally {
            if (current()) setLoading(false);
        }
    }, [isTauri]);

    useEffect(() => {
        if (enabled && initialDataSource === 'eagle') void connectEagle(false);
    }, [enabled, initialDataSource, connectEagle]);

    const switchEagleFolder = useCallback((folderId: string) => setCurrentEagleFolderId(folderId), []);
    const showAllEagle = useCallback(() => setCurrentEagleFolderId(null), []);

    /** 切换到本地文件夹模式 */
    const switchToLocal = useCallback(() => {
        eagleRequest.current++;
        setLoading(false);
        setDataSource('local');
        setItems([]);
        setCurrentEagleFolderId(null);
        setError(null);
        if (currentPath) {
            const cached = itemsCacheByPath.get(currentPath);
            if (cached) setItems(cached);
            else loadItemsForPath(currentPath).then(setItems).catch(() => setItems([]));
        } else {
            loadStored();
        }
    }, [currentPath, loadItemsForPath, loadStored]);

    const folderPath = currentPath;

    /**
     * 列表预览按需加载，复用共享缓存；淘汰时保护仍在图墙或灯箱中显示的 URL。
     * Eagle 项：通过 API 获取 filePath 后再 readFile
     */
    const getPreviewUrl = useCallback(async (item: PoseReferenceItem): Promise<string | null> => {
        if (item.noThumbnail && item.kind !== 'image') return null;
        if (item.imageUrl && !item.filePath && !item.id.startsWith(EAGLE_ID_PREFIX)) return item.imageUrl;
        try {
            const key = item.id.startsWith(EAGLE_ID_PREFIX)
                ? `pose-preview:${item.id}:${item.filePath || ''}:${item.modificationTime || 0}`
                : `pose-preview:${item.id}`;
            return await getBorrowedLocalObjectUrl(key, async () => {
                const filePath = item.id.startsWith(EAGLE_ID_PREFIX)
                    ? await getEagleItemThumbnailPath(item.id.slice(EAGLE_ID_PREFIX.length))
                    : item.filePath;
                if (item.id.startsWith(EAGLE_ID_PREFIX) && filePath && !/\.(png|jpe?g|gif|webp|bmp|svg|avif|apng|ico)$/i.test(filePath)) return null;
                return filePath ? readLocalFileAsBlob(filePath) : null;
            });
        } catch {
            return null;
        }
    }, []);

    /**
     * 将当前条目转为可用于 handleSendToCanvas 的图片 URL（Eagle 用原图路径，失败再回退缩略图）
     */
    const getInsertUrl = useCallback(async (item: PoseReferenceItem): Promise<string | null> => {
        if (item.kind === 'file') return null;
        if (item.kind === 'video' || item.kind === 'audio') return item.filePath || getEagleItemFilePath(item.id.slice(EAGLE_ID_PREFIX.length));
        let filePath = item.filePath;
        if (item.id.startsWith(EAGLE_ID_PREFIX)) {
            const eagleId = item.id.slice(EAGLE_ID_PREFIX.length);
            const originalPath = item.filePath || await getEagleItemFilePath(eagleId);
            const thumbPath = await getEagleItemThumbnailPath(eagleId);
            const candidates = [originalPath, thumbPath].filter(
                (path, index, arr): path is string =>
                    typeof path === 'string' && path.trim().length > 0 && arr.indexOf(path) === index
            );

            for (const candidate of candidates) {
                try {
                    return await readLocalFileAsBlobUrl(candidate, candidate !== originalPath);
                } catch (e) {
                    console.warn('[usePoseReferenceLibrary] Eagle 图片路径读取失败，尝试下一个候选:', candidate, e);
                }
            }
            return null;
        }
        if (filePath) {
            try {
                return await readLocalFileAsBlobUrl(filePath);
            } catch (e) {
                console.warn('[usePoseReferenceLibrary] readLocalFileAsBlobUrl failed:', e);
                return null;
            }
        }
        if (item.file) {
            return URL.createObjectURL(item.file);
        }
        if (item.imageUrl) {
            return item.imageUrl;
        }
        return null;
    }, []);

    return {
        isTauri,
        dataSource,
        eagleAvailable,
        eagleLoadCount,
        eagleTotalCount: eagleItems.length,
        showAllEagle,
        eagleFolders,
        currentEagleFolderId,
        setDataSource,
        connectEagle,
        switchEagleFolder,
        switchToLocal,
        folderPath,
        folderPaths,
        currentPath,
        items: dataSource === 'eagle' ? (currentEagleFolderId ? eagleItems.filter(item => item.folders?.includes(currentEagleFolderId)) : eagleItems) : items,
        loading,
        error,
        favoritedIds,
        toggleFavorite,
        chooseFolder,
        switchFolder,
        removeCurrentFolder,
        loadStored,
        setItemsFromFiles,
        clearFolder,
        getPreviewUrl,
        getInsertUrl,
    };
}
