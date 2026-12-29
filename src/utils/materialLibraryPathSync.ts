/**
 * 素材库文件/文件夹重命名或移动后，同步更新资源缓存目录
 * `Material Category Management` 下 JSON 中的路径引用（素材 id 即绝对路径）。
 */
import {
    loadAiRoleLibraryData,
    localCacheManager,
    saveAiRoleLibrary,
} from '../hooks/useCacheDirectory';

export const MATERIAL_PATH_REMAPPED_EVENT = 'material-library-path-remapped';

export type MaterialPathRemappedDetail = {
    oldPath: string;
    newPath: string;
    /** 是否为目录前缀替换（文件夹重命名/移动） */
    isDirectory?: boolean;
};

function stripTrailingSep(p: string): string {
    return p.replace(/[/\\]+$/, '');
}

function toWinPath(p: string): string {
    return stripTrailingSep(p).replace(/\//g, '\\');
}

/** 将素材库绝对路径从 oldPath 映射到 newPath（目录模式为前缀替换） */
export function remapMaterialLibraryPath(
    value: string,
    oldPath: string,
    newPath: string,
    options?: { directory?: boolean }
): string {
    if (!value || !oldPath || !newPath) return value;
    const o = toWinPath(oldPath);
    const n = toWinPath(newPath);
    const v = toWinPath(value);
    if (options?.directory) {
        if (v.toLowerCase() === o.toLowerCase()) return n;
        const prefix = `${o}\\`;
        if (v.toLowerCase().startsWith(prefix.toLowerCase())) {
            return n + v.slice(o.length);
        }
        return value;
    }
    if (v.toLowerCase() === o.toLowerCase()) return n;
    return value;
}

function fileNameFromPath(p: string): string {
    const norm = p.replace(/\\/g, '/');
    return norm.split('/').pop() || p;
}

function isRecord(v: unknown): v is Record<string, unknown> {
    return v != null && typeof v === 'object' && !Array.isArray(v);
}

/** 更新 ai_role_library.json 内 assets[].path / id / name */
async function syncAiRoleLibraryOnDisk(
    oldPath: string,
    newPath: string,
    options?: { directory?: boolean; newFileName?: string }
): Promise<number> {
    const raw = await loadAiRoleLibraryData();
    if (raw == null) return 0;

    let roles: unknown[] = [];
    let config: Record<string, unknown> | undefined;
    let version = 1;
    let updatedAt: string | undefined;

    if (Array.isArray(raw)) {
        roles = raw;
    } else if (isRecord(raw)) {
        if (Array.isArray(raw.roles)) roles = raw.roles;
        if (isRecord(raw.config)) config = raw.config as Record<string, unknown>;
        if (typeof raw.version === 'number') version = raw.version;
        if (typeof raw.updatedAt === 'string') updatedAt = raw.updatedAt;
    } else {
        return 0;
    }

    const newBaseName = options?.newFileName || fileNameFromPath(newPath);
    let changed = 0;

    const nextRoles = roles.map((role) => {
        if (!isRecord(role) || !Array.isArray(role.assets)) return role;
        let roleTouched = false;
        const nextAssets = role.assets.map((a) => {
            if (!isRecord(a) || typeof a.path !== 'string') return a;
            const nextPath = remapMaterialLibraryPath(a.path, oldPath, newPath, {
                directory: options?.directory,
            });
            if (nextPath === a.path) return a;
            roleTouched = true;
            changed += 1;
            const oldId = typeof a.id === 'string' ? a.id : '';
            const idWasPath =
                oldId.toLowerCase() === toWinPath(a.path).toLowerCase() ||
                oldId.toLowerCase() === toWinPath(oldPath).toLowerCase();
            const nextName =
                !options?.directory && toWinPath(a.path).toLowerCase() === toWinPath(oldPath).toLowerCase()
                    ? newBaseName
                    : typeof a.name === 'string'
                      ? a.name
                      : newBaseName;
            return {
                ...a,
                path: nextPath,
                id: idWasPath ? nextPath : oldId,
                name: nextName,
            };
        });
        if (!roleTouched) return role;
        return {
            ...role,
            assets: nextAssets,
            updatedAt: Date.now(),
        };
    });

    if (changed === 0) return 0;

    const payload = {
        version,
        roles: nextRoles,
        ...(config ? { config } : {}),
        updatedAt: updatedAt ?? new Date().toISOString(),
    };
    await saveAiRoleLibrary(JSON.stringify(payload, null, 2));
    return changed;
}

/** 更新 material_library_sidebar_state.json 中的 expandedPaths 等路径字段 */
async function syncMaterialLibrarySidebarStateOnDisk(
    oldPath: string,
    newPath: string,
    options?: { directory?: boolean }
): Promise<boolean> {
    const raw = (await localCacheManager.loadMaterialLibrarySidebarState()) as
        | { version?: number; roots?: Record<string, { expandedPaths?: string[] }> }
        | null;
    if (!raw?.roots || typeof raw.roots !== 'object') return false;

    let touched = false;
    const roots: Record<string, { expandedPaths?: string[]; [k: string]: unknown }> = {};
    for (const [rootKey, rootVal] of Object.entries(raw.roots)) {
        if (!isRecord(rootVal)) {
            roots[rootKey] = rootVal as { expandedPaths?: string[] };
            continue;
        }
        const paths = Array.isArray(rootVal.expandedPaths) ? rootVal.expandedPaths : [];
        const nextPaths = paths.map((p) => {
            if (typeof p !== 'string') return p;
            const mapped = remapMaterialLibraryPath(p, oldPath, newPath, { directory: options?.directory });
            if (mapped !== p) touched = true;
            return mapped;
        });
        roots[rootKey] = { ...rootVal, expandedPaths: nextPaths };
    }

    if (!touched) return false;
    await localCacheManager.saveMaterialLibrarySidebarState({
        ...raw,
        roots,
        updatedAt: new Date().toISOString(),
    });
    return true;
}

/** 若分类映射 key 为素材绝对路径则一并更新（兼容历史数据） */
async function syncMaterialCategoryStateOnDisk(
    oldPath: string,
    newPath: string,
    options?: { directory?: boolean }
): Promise<boolean> {
    const raw = (await localCacheManager.loadMaterialCategoryState()) as
        | {
              itemCategoryMap?: Record<string, string>;
              categoryNames?: string[];
              activeCategoryFilter?: string;
          }
        | null;
    if (!raw?.itemCategoryMap || typeof raw.itemCategoryMap !== 'object') return false;

    const nextMap: Record<string, string> = {};
    let touched = false;
    for (const [key, val] of Object.entries(raw.itemCategoryMap)) {
        const mappedKey = remapMaterialLibraryPath(key, oldPath, newPath, { directory: options?.directory });
        if (mappedKey !== key) touched = true;
        nextMap[mappedKey] = val;
    }
    if (!touched) return false;
    await localCacheManager.saveMaterialCategoryState({
        ...raw,
        itemCategoryMap: nextMap,
        updatedAt: new Date().toISOString(),
    });
    return true;
}

/**
 * 素材重命名/移动后：写回 Material Category Management 下 JSON，并通知 UI 刷新引用。
 */
export async function syncPersistedMaterialReferences(
    oldPath: string,
    newPath: string,
    options?: { directory?: boolean; newFileName?: string }
): Promise<void> {
    if (!oldPath || !newPath || oldPath === newPath) return;

    await syncAiRoleLibraryOnDisk(oldPath, newPath, options);
    await syncMaterialLibrarySidebarStateOnDisk(oldPath, newPath, options);
    await syncMaterialCategoryStateOnDisk(oldPath, newPath, options);

    if (typeof window !== 'undefined') {
        window.dispatchEvent(
            new CustomEvent<MaterialPathRemappedDetail>(MATERIAL_PATH_REMAPPED_EVENT, {
                detail: {
                    oldPath,
                    newPath,
                    isDirectory: options?.directory,
                },
            })
        );
    }
}
