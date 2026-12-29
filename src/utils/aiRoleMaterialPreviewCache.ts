/** 资源库 UI 层预览 blob 缓存（与 AiRoleLibraryFullscreen 解耦，避免 App 静态拉取整面板） */
const previewUrlCache = new Map<string, string>();

export function getMaterialPreviewCachedUrl(cacheKey: string): string | undefined {
    return previewUrlCache.get(cacheKey);
}

export function setMaterialPreviewCachedUrl(cacheKey: string, url: string): void {
    previewUrlCache.set(cacheKey, url);
}

/** 释放并清空资源库 UI 层预览 blob 缓存（刷新按钮 / 全量重载） */
export function clearAllMaterialPreviewCache(): void {
    for (const url of previewUrlCache.values()) {
        if (url.startsWith('blob:')) {
            try {
                URL.revokeObjectURL(url);
            } catch {
                /* ignore */
            }
        }
    }
    previewUrlCache.clear();
}

/** 素材路径变更后清理预览缓存，避免绑定弹窗/资源详情仍显示裂图 */
export function invalidateMaterialPreviewCache(oldPath?: string, newPath?: string): void {
    if (!oldPath && !newPath) {
        clearAllMaterialPreviewCache();
        return;
    }
    for (const key of [...previewUrlCache.keys()]) {
        if (oldPath && key.includes(oldPath)) {
            const u = previewUrlCache.get(key);
            if (u?.startsWith('blob:')) {
                try {
                    URL.revokeObjectURL(u);
                } catch {
                    /* ignore */
                }
            }
            previewUrlCache.delete(key);
        }
        if (newPath && key.includes(newPath)) {
            const u = previewUrlCache.get(key);
            if (u?.startsWith('blob:')) {
                try {
                    URL.revokeObjectURL(u);
                } catch {
                    /* ignore */
                }
            }
            previewUrlCache.delete(key);
        }
    }
}
