export type RevokeObjectUrl = (url: string) => void;

function revokeQuietly(url: string, revokeObjectUrl: RevokeObjectUrl): void {
    try {
        revokeObjectUrl(url);
    } catch {
        /* ignore */
    }
}

/**
 * 仅保留当前参考条仍会使用的远程 URL 映射，并释放由该组件创建的失活 Blob URL。
 * ownedObjectUrls 用于避免误释放 assetStore / localObjectUrlRegistry 管理的借用 URL。
 */
export function pruneReferenceObjectUrlMap(
    previous: Map<string, string>,
    activeKeys: ReadonlySet<string>,
    ownedObjectUrls: Set<string>,
    revokeObjectUrl: RevokeObjectUrl = URL.revokeObjectURL.bind(URL),
): Map<string, string> {
    let changed = false;
    const next = new Map<string, string>();

    for (const [key, url] of previous) {
        if (activeKeys.has(key)) {
            next.set(key, url);
            continue;
        }

        changed = true;
        if (ownedObjectUrls.delete(url)) {
            revokeQuietly(url, revokeObjectUrl);
        }
    }

    return changed ? next : previous;
}

export function pruneReferenceThumbRecord(
    previous: Record<string, string>,
    activeKeys: ReadonlySet<string>,
): Record<string, string> {
    let changed = false;
    const next: Record<string, string> = {};

    for (const [key, value] of Object.entries(previous)) {
        if (activeKeys.has(key)) next[key] = value;
        else changed = true;
    }

    return changed ? next : previous;
}

export function pruneReferenceKeySet(keys: Set<string>, activeKeys: ReadonlySet<string>): void {
    for (const key of keys) {
        if (!activeKeys.has(key)) keys.delete(key);
    }
}

/** 释放异步完成后已过期、且尚未写入 React state 的组件自有 Blob URL。 */
export function releaseStaleReferenceObjectUrl(
    url: string,
    ownedObjectUrls: Set<string>,
    revokeObjectUrl: RevokeObjectUrl = URL.revokeObjectURL.bind(URL),
): void {
    if (!ownedObjectUrls.delete(url)) return;
    revokeQuietly(url, revokeObjectUrl);
}
