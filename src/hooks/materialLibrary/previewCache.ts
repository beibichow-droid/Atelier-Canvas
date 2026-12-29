export type PreviewCandidates = { primary: string | null; fallback: string | null };

type PreviewCachePorts<T> = {
    load: (asset: T) => Promise<PreviewCandidates>;
    isInvalid: (path: string, url: string) => Promise<boolean>;
    protect: (url: string) => void;
    release: (url: string) => void;
};

/** Owns sidebar previews only. Canvas URLs must be acquired independently.
 * Clearing invalidates pending work too; a late result is released, never published.
 */
export function createMaterialPreviewCache<T extends { path: string }>(ports: PreviewCachePorts<T>) {
    const entries = new Map<string, PreviewCandidates>();
    const pending = new Map<string, Promise<string | null>>();
    let active = true;
    const release = (entry: PreviewCandidates | undefined) => {
        // The fallback is a borrowed remote URL; only primary can be an owned blob.
        if (entry?.primary?.startsWith('blob:')) ports.release(entry.primary);
    };
    const clear = (path: string) => {
        pending.delete(path);
        release(entries.get(path));
        entries.delete(path);
    };
    const clearAll = () => {
        pending.clear();
        entries.forEach(release);
        entries.clear();
    };
    const get = (asset: T): Promise<string | null> => {
        const path = asset.path;
        if (!active) return Promise.resolve(null);
        const existing = pending.get(path);
        if (existing) return existing;
        // Defer execution so the identity is installed even for synchronous loaders.
        const request = Promise.resolve().then(async () => {
            const isCurrent = () => active && pending.get(path) === request;
            if (!isCurrent()) return null;
            const cached = entries.get(path);
            if (cached?.primary) {
                const invalid = await ports.isInvalid(path, cached.primary);
                if (!isCurrent()) return null;
                if (!invalid) return cached.primary;
                release(cached);
                entries.delete(path);
            }
            const result = await ports.load(asset);
            if (!isCurrent()) {
                release(result);
                return null;
            }
            if (!result.primary) return null;
            if (result.primary.startsWith('blob:')) ports.protect(result.primary);
            entries.set(path, result);
            return result.primary;
        }).finally(() => {
            // An old request must not remove the newer request for the same path.
            if (pending.get(path) === request) pending.delete(path);
        });
        pending.set(path, request);
        return request;
    };
    return {
        get, clear, clearAll,
        getFallback: (path: string) => entries.get(path)?.fallback ?? null,
        activate: () => { active = true; },
        dispose: () => { active = false; clearAll(); },
    };
}
