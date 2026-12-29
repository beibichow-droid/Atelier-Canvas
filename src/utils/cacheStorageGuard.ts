/**
 * 本地缓存目录：路径校验、单存储事务、目录切换/重关联、右键打开。
 * ponytail: 全局一把锁；要并行换盘时再拆。
 */

import { invoke } from '@tauri-apps/api/core';

export const STORAGE_TRANSACTION_EVENT = 'qiaodoumayi-storage-transaction';
export const CACHE_LOCATION_UNAVAILABLE_EVENT = 'qiaodoumayi-cache-location-unavailable';

export const CACHE_DIR_ERROR_MESSAGES: Record<string, string> = {
    invalid_path: '该位置无效，请选择一个完整的本地文件夹路径。',
    drive_root: '不能直接使用磁盘根目录，请选择或新建一个子文件夹。',
    protected_dir: '这是系统保护目录，请选择其他位置。',
    app_install_dir: '不能使用应用安装目录作为数据目录，请选择旁边的独立文件夹。',
    not_writable: '该目录无写入权限，请检查权限或选择其他位置。',
    path_overlap: '新位置不能放在当前缓存文件夹内，也不能包含当前缓存文件夹。',
    path_too_long: '路径过长，可能超过 Windows 260 字符限制，请换更短的位置。',
    destination_not_empty: '新位置已有其他文件。为避免覆盖，请选择空文件夹，或连接已有的缓存目录。',
    migration_in_progress: '另一项存储变更正在进行，请等待完成后再试。',
    generation_in_progress: '请等待生成任务完成后再更换缓存目录。',
    insufficient_space: '目标磁盘空间不足，无法复制现有缓存。',
    configured_location_unavailable: '已设置的缓存位置当前不可用。请重新连接磁盘，或连接此文件夹。',
    missing: '路径不存在。',
    blocked: '只能打开缓存目录或下载目录内的文件。',
};

const WINDOWS_MAX_PATH_CHARS = 259;

let activeTxn: string | null = null;
let unavailableCachePath: string | null = null;

export function isStorageTransactionActive(): boolean {
    return activeTxn !== null;
}

export function getStorageTransactionKind(): string | null {
    return activeTxn;
}

export function beginStorageTransaction(kind: string): boolean {
    if (activeTxn) return false;
    activeTxn = kind;
    dispatchTxn();
    return true;
}

export function endStorageTransaction(): void {
    activeTxn = null;
    dispatchTxn();
}

function dispatchTxn(): void {
    if (typeof window === 'undefined') return;
    window.dispatchEvent(
        new CustomEvent(STORAGE_TRANSACTION_EVENT, { detail: { kind: activeTxn } }),
    );
}

export function getUnavailableCacheLocation(): string | null {
    return unavailableCachePath;
}

export function setUnavailableCacheLocation(path: string | null): void {
    unavailableCachePath = path ? String(path).trim() || null : null;
    if (typeof window === 'undefined') return;
    window.dispatchEvent(
        new CustomEvent(CACHE_LOCATION_UNAVAILABLE_EVENT, { detail: unavailableCachePath }),
    );
}

export function normalizeCachePath(raw: string): string {
    return String(raw || '')
        .trim()
        .replace(/\\/g, '/')
        .replace(/\/+/g, '/')
        .replace(/\/+$/, '');
}

export function isAbsoluteCachePath(raw: string): boolean {
    const trimmed = String(raw || '').trim();
    if (!trimmed) return false;
    if (/^[A-Za-z]:[\\/]/.test(trimmed)) return true;
    if (trimmed.startsWith('\\\\')) return true;
    return trimmed.startsWith('/');
}

export function isDriveRootPath(raw: string): boolean {
    const n = normalizeCachePath(raw);
    if (!n) return true;
    if (/^[A-Za-z]:$/.test(n)) return true;
    if (n === '/') return true;
    return false;
}

export function cachePathsOverlap(a: string, b: string): boolean {
    const na = normalizeCachePath(a).toLowerCase();
    const nb = normalizeCachePath(b).toLowerCase();
    if (!na || !nb) return false;
    if (na === nb) return true;
    return na.startsWith(`${nb}/`) || nb.startsWith(`${na}/`);
}

export function isPathInsideAllowedRoots(target: string, allowedRoots: string[]): boolean {
    const nt = normalizeCachePath(target).toLowerCase();
    if (!nt) return false;
    return allowedRoots.some((root) => {
        const nr = normalizeCachePath(root).toLowerCase();
        if (!nr) return false;
        return nt === nr || nt.startsWith(`${nr}/`);
    });
}

export function validateCacheDirectoryPath(
    dirPath: string,
    currentPath?: string | null,
): { ok: true } | { ok: false; error: string } {
    const trimmed = String(dirPath || '').trim();
    if (!isAbsoluteCachePath(trimmed)) {
        return { ok: false, error: 'invalid_path' };
    }
    if (isDriveRootPath(trimmed)) {
        return { ok: false, error: 'drive_root' };
    }
    if (typeof navigator !== 'undefined' && /win/i.test(navigator.platform || navigator.userAgent || '')) {
        if (trimmed.length > WINDOWS_MAX_PATH_CHARS) {
            return { ok: false, error: 'path_too_long' };
        }
    }
    const current = String(currentPath || '').trim();
    if (current && cachePathsOverlap(trimmed, current)) {
        return { ok: false, error: 'path_overlap' };
    }
    return { ok: true };
}

export function messageForCacheDirError(error: string): string {
    return CACHE_DIR_ERROR_MESSAGES[error] || error;
}

export type CacheDirValidateResult = {
    ok: boolean;
    error?: string;
    exists?: boolean;
    empty?: boolean;
    looksInitialized?: boolean;
};

export async function rustValidateCacheDirectory(
    path: string,
    currentPath?: string | null,
): Promise<CacheDirValidateResult> {
    return invoke<CacheDirValidateResult>('validate_cache_directory', {
        path,
        currentPath: currentPath || null,
    });
}

/** 只探测能否写入。命令尚未编进当前进程时返回 null，避免把可用目录判成不可写。 */
export async function rustProbeCacheWritable(path: string): Promise<boolean | null> {
    try {
        return await invoke<boolean>('probe_cache_writable', { path });
    } catch {
        return null;
    }
}

export type ApplyCacheDirectoryMode = 'set' | 'relink';

export function decideCacheDirectoryChange(
    currentPath: string | null | undefined,
    nextPath: string,
    inspect: CacheDirValidateResult,
    currentExists: boolean,
): { mode: ApplyCacheDirectoryMode } | { ok: false; error: string } {
    const local = validateCacheDirectoryPath(nextPath, currentPath);
    if (!local.ok) return local;
    if (!inspect.ok) return { ok: false, error: inspect.error || 'invalid_path' };

    const current = String(currentPath || '').trim();
    if (!current) return { mode: 'set' };
    if (normalizeCachePath(current).toLowerCase() === normalizeCachePath(nextPath).toLowerCase()) {
        return { mode: 'set' };
    }
    if (!currentExists) return { mode: 'relink' };
    if (inspect.looksInitialized) return { mode: 'relink' };
    if (inspect.exists && inspect.empty === false && !inspect.looksInitialized) {
        return { ok: false, error: 'destination_not_empty' };
    }
    return { mode: 'relink' };
}

export async function revealLocalAssetInExplorer(options: {
    assetId?: string | null;
    fallbackPath?: string | null;
}): Promise<void> {
    const { localCacheManager, getResolvedCacheRootAbsolutePath } = await import(
        '../hooks/useCacheDirectory'
    );
    const assetId = String(options.assetId || '').trim();
    let target = String(options.fallbackPath || '').trim();
    if (assetId) {
        const fromManifest = await localCacheManager.getAssetSourcePath(assetId);
        if (fromManifest) target = fromManifest;
    }
    if (!target) throw new Error(CACHE_DIR_ERROR_MESSAGES.missing);

    const allowed: string[] = [];
    const cacheRoot = await getResolvedCacheRootAbsolutePath();
    if (cacheRoot) allowed.push(cacheRoot);
    try {
        const download = String(localStorage.getItem('qiaodoumayi_download_directory') || '').trim();
        if (download && isAbsoluteCachePath(download)) allowed.push(download);
    } catch {
        /* ignore */
    }
    if (!isPathInsideAllowedRoots(target, allowed)) {
        throw new Error(CACHE_DIR_ERROR_MESSAGES.blocked);
    }
    await invoke('open_folder_in_explorer', { path: target });
}

export function pickNodeLocalAssetId(node: {
    _contentAssetId?: string;
    settings?: Record<string, unknown> | null;
} | null | undefined): string {
    const st = (node?.settings || {}) as Record<string, unknown>;
    for (const raw of [
        st._localCacheAssetId,
        st._assetId,
        st._contentAssetId,
        node?._contentAssetId,
    ]) {
        const id = String(raw || '').trim();
        if (id) return id;
    }
    return '';
}
