/**
 * 姿势参考库 - 本地文件夹读取
 * 支持：Tauri 下选择本地文件夹并递归列出图片；浏览器下选择多个图片文件。
 * 列表仅用于前端浏览与插入画布，不预爬远程资源。
 */

import { readDir, readFile } from '@tauri-apps/plugin-fs';
import { join } from '@tauri-apps/api/path';
import { open } from '@tauri-apps/plugin-dialog';
import { materialMimeFromName } from './materialLibrary';

export interface PoseReferenceItem {
    id: string;
    /** 显示标题，一般为文件名（无扩展名）或自定义 */
    title: string;
    /** 分类：Tauri 下为子文件夹名，浏览器下为「本地」，Eagle 下为文件夹名 */
    category: string;
    /**
     * 用于 <img src> 展示的 URL：
     * - Tauri：convertFileSrc(filePath)
     * - 浏览器：URL.createObjectURL(file)
     * - 旧配置：仍支持直接 HTTP/HTTPS 的 imageUrl
     */
    imageUrl: string;
    /** Tauri 下本地文件绝对路径，插入画布时用 readFile 转 blob；Eagle 项为 lazy 获取 */
    filePath?: string;
    /** 浏览器下选择的 File，插入画布时用 createObjectURL */
    file?: File;
    kind?: 'image' | 'video' | 'audio' | 'file';
    ext?: string;
    size?: number;
    width?: number;
    height?: number;
    duration?: number;
    tags?: string[];
    annotation?: string;
    folders?: string[];
    noThumbnail?: boolean;
    modificationTime?: number;
}

const POSE_LIBRARY_FOLDERS_KEY = 'pose_reference_folders'; // JSON string[]
const POSE_LIBRARY_CURRENT_KEY = 'pose_reference_current'; // string (path) or number (index) for backward compat
const IMAGE_EXT = /\.(png|jpe?g|gif|webp|bmp)$/i;

function isImageFileName(name: string): boolean {
    return IMAGE_EXT.test(name);
}

function fileNameWithoutExt(name: string): string {
    return name.replace(/\.[^.]+$/, '').trim() || name;
}

/** 检测是否在 Tauri 环境（支持 tauri dev 和打包后） */
export function isTauriEnv(): boolean {
    if (typeof window === 'undefined') return false;
    const w = window as any;
    return !!(w.__TAURI_INTERNALS__ || w.__TAURI__);
}

/**
 * 从指定本地文件夹加载姿势列表（Tauri）
 * - 使用 filePath 作为 id，便于多文件夹缓存与预览去重
 */
async function loadFromFolderTauri(folderPath: string): Promise<PoseReferenceItem[]> {
    const items: PoseReferenceItem[] = [];
    const rootEntries = await readDir(folderPath);
    for (const entry of rootEntries) {
        if (entry.isFile && isImageFileName(entry.name)) {
            const fullPath = await join(folderPath, entry.name);
            items.push({
                id: fullPath,
                title: fileNameWithoutExt(entry.name),
                category: '未分类',
                imageUrl: '',
                filePath: fullPath,
            });
        } else if (entry.isDirectory) {
            const subPath = await join(folderPath, entry.name);
            const subEntries = await readDir(subPath);
            const category = entry.name;
            for (const sub of subEntries) {
                if (sub.isFile && isImageFileName(sub.name)) {
                    const fullPath = await join(subPath, sub.name);
                    items.push({
                        id: fullPath,
                        title: fileNameWithoutExt(sub.name),
                        category,
                        imageUrl: '',
                        filePath: fullPath,
                    });
                }
            }
        }
    }
    return items;
}

/**
 * 解码可能被 URL 编码的本地路径（如 Eagle API 返回的中文路径）
 */
function decodeFilePath(path: string): string {
    try {
        return decodeURIComponent(path);
    } catch {
        return path;
    }
}

/**
 * 读取本地图片，供预览缓存与画布插入共用。
 */
export async function readLocalFileAsBlob(filePath: string, encoded = true): Promise<Blob> {
    const resolved = encoded ? decodeFilePath(filePath) : filePath;
    const bytes = await readFile(resolved);
    const ext = (resolved.split('.').pop() || '').toLowerCase();
    const mime = ext === 'avif' ? 'image/avif' : ext === 'apng' ? 'image/apng' : ext === 'ico' ? 'image/x-icon' : materialMimeFromName(resolved);
    return new Blob([bytes], { type: mime });
}

export async function readLocalFileAsBlobUrl(filePath: string, encoded = true): Promise<string> {
    return URL.createObjectURL(await readLocalFileAsBlob(filePath, encoded));
}

/**
 * 选择姿势库文件夹（Tauri）：打开目录选择对话框，返回路径与列表（不写入 storage，由 hook 管理多文件夹）
 */
export async function choosePoseFolderTauri(): Promise<{
    folderPath: string;
    items: PoseReferenceItem[];
} | null> {
    const selected = await open({
        directory: true,
        multiple: false,
        title: '选择姿势参考图片所在文件夹',
    });
    if (!selected) return null;
    const folderPath = Array.isArray(selected) ? selected[0] : (selected as string);
    const items = await loadFromFolderTauri(folderPath);
    return { folderPath, items };
}

/**
 * 按路径加载单个文件夹的姿势列表（供多文件夹切换时使用）
 */
export async function loadPoseLibraryByPath(folderPath: string): Promise<PoseReferenceItem[]> {
    return loadFromFolderTauri(folderPath);
}

/**
 * 从已保存的多文件夹配置加载（Tauri）
 * - 返回文件夹列表与当前选中的路径；具体 items 由 hook 按需加载并缓存
 */
export async function loadPoseLibraryFromStoredPath(): Promise<{
    folderPaths: string[];
    currentPath: string | null;
}> {
    if (typeof localStorage === 'undefined') return { folderPaths: [], currentPath: null };
    try {
        const rawFolders = localStorage.getItem(POSE_LIBRARY_FOLDERS_KEY);
        const rawCurrent = localStorage.getItem(POSE_LIBRARY_CURRENT_KEY);
        let folderPaths: string[] = [];
        if (rawFolders) {
            const parsed = JSON.parse(rawFolders);
            folderPaths = Array.isArray(parsed) ? parsed : [];
        }
        if (folderPaths.length === 0) {
            const legacyPath = localStorage.getItem('pose_reference_folder');
            if (legacyPath) {
                folderPaths = [legacyPath];
                localStorage.removeItem('pose_reference_folder');
            }
        }
        let currentPath: string | null = null;
        if (rawCurrent !== null) {
            try {
                const idx = parseInt(rawCurrent, 10);
                if (!Number.isNaN(idx) && idx >= 0 && idx < folderPaths.length) currentPath = folderPaths[idx];
                else currentPath = rawCurrent;
            } catch {
                currentPath = rawCurrent;
            }
        }
        if (!currentPath && folderPaths.length > 0) currentPath = folderPaths[0];
        if (currentPath && !folderPaths.includes(currentPath)) currentPath = folderPaths[0] ?? null;
        return { folderPaths, currentPath };
    } catch (e) {
        console.warn('[PoseReference] loadFromStoredPath failed:', e);
        return { folderPaths: [], currentPath: null };
    }
}

export function savePoseLibraryFolders(folderPaths: string[], currentPath: string | null): void {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(POSE_LIBRARY_FOLDERS_KEY, JSON.stringify(folderPaths));
    if (currentPath !== null) localStorage.setItem(POSE_LIBRARY_CURRENT_KEY, currentPath);
    else localStorage.removeItem(POSE_LIBRARY_CURRENT_KEY);
}

/**
 * 清除已保存的姿势库多文件夹配置
 */
export function clearPoseLibraryFolder(): void {
    if (typeof localStorage !== 'undefined') {
        localStorage.removeItem(POSE_LIBRARY_FOLDERS_KEY);
        localStorage.removeItem(POSE_LIBRARY_CURRENT_KEY);
    }
}

const EAGLE_ID_PREFIX = 'eagle:';

/** 画布拖放姿势节点时解析插入 URL（不依赖 usePoseReferenceLibrary 实例） */
export async function resolvePoseReferenceInsertUrl(
    itemId: string,
    hints?: { filePath?: string; imageUrl?: string; mediaType?: 'image' | 'video' | 'audio' },
): Promise<string | null> {
    if (hints?.mediaType === 'video' || hints?.mediaType === 'audio') {
        if (!itemId.startsWith(EAGLE_ID_PREFIX)) return null;
        const { getEagleItemFilePath } = await import('../services/eagleService');
        return getEagleItemFilePath(itemId.slice(EAGLE_ID_PREFIX.length));
    }
    if (hints?.imageUrl) return hints.imageUrl;

    if (itemId.startsWith(EAGLE_ID_PREFIX)) {
        const { getEagleItemFilePath, getEagleItemThumbnailPath } = await import('../services/eagleService');
        const eagleId = itemId.slice(EAGLE_ID_PREFIX.length);
        const originalPath = await getEagleItemFilePath(eagleId);
        const candidates = [originalPath, await getEagleItemThumbnailPath(eagleId)].filter(
            (path, index, arr): path is string =>
                typeof path === 'string' && path.trim().length > 0 && arr.indexOf(path) === index,
        );
        for (const candidate of candidates) {
            try {
                return await readLocalFileAsBlobUrl(candidate, candidate !== originalPath);
            } catch {
                /* try next */
            }
        }
        return null;
    }

    const filePath = hints?.filePath ?? itemId;
    if (!filePath || filePath.startsWith('pose-file-')) return null;
    try {
        return await readLocalFileAsBlobUrl(filePath);
    } catch {
        return null;
    }
}
