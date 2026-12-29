/**
 * Remembers only URLs whose media element has loaded successfully.
 *
 * This bridges the full-node -> lightweight-thumb component swap used while
 * panning. The browser keeps the decoded resource in its own cache; this map
 * stores strings only, so it does not duplicate image pixel memory.
 */
const MAX_REMEMBERED_NODE_MEDIA = 512;
const rememberedNodeMedia = new Map<string, string>();
const rememberedMediaListeners = new Set<() => void>();
/** 按 nodeId 精确订阅，避免单个节点加载完图片唤醒所有已挂载的 InputImageNode。 */
const rememberedMediaNodeListeners = new Map<string, Set<() => void>>();

function normalize(value: string | undefined | null): string {
    return String(value || '').trim();
}

function notifyRememberedCanvasNodeMedia(nodeId?: string): void {
    rememberedMediaListeners.forEach((listener) => listener());
    if (!nodeId) return;
    const perNode = rememberedMediaNodeListeners.get(nodeId);
    if (!perNode) return;
    perNode.forEach((listener) => listener());
}

/** 轻壳异步解析出可展示 URL 后通知完整壳，避免选中后顶栏仍以为没有画面。 */
export function subscribeRememberedCanvasNodeMedia(listener: () => void): () => void {
    rememberedMediaListeners.add(listener);
    return () => {
        rememberedMediaListeners.delete(listener);
    };
}

/** 按 nodeId 精确订阅已记忆的缩略图地址（O(1) 唤醒，不打扰其它节点）。 */
export function subscribeRememberedCanvasNodeMediaForNode(
    nodeId: string,
    listener: () => void,
): () => void {
    const id = normalize(nodeId);
    if (!id) return () => {};
    let set = rememberedMediaNodeListeners.get(id);
    if (!set) {
        set = new Set();
        rememberedMediaNodeListeners.set(id, set);
    }
    set.add(listener);
    return () => {
        const current = rememberedMediaNodeListeners.get(id);
        if (!current) return;
        current.delete(listener);
        if (current.size === 0) rememberedMediaNodeListeners.delete(id);
    };
}

export function rememberCanvasNodeMediaSrc(
    nodeId: string,
    src: string | undefined | null,
): void {
    const id = normalize(nodeId);
    const url = normalize(src);
    if (!id || !url || url.startsWith('content_ref:')) return;

    if (rememberedNodeMedia.get(id) === url) {
        rememberedNodeMedia.delete(id);
        rememberedNodeMedia.set(id, url);
        return;
    }

    // Refresh insertion order so frequently used nodes survive bounded eviction.
    rememberedNodeMedia.delete(id);
    rememberedNodeMedia.set(id, url);

    while (rememberedNodeMedia.size > MAX_REMEMBERED_NODE_MEDIA) {
        const oldestId = rememberedNodeMedia.keys().next().value as string | undefined;
        if (!oldestId) break;
        rememberedNodeMedia.delete(oldestId);
    }
    notifyRememberedCanvasNodeMedia(id);
}

export function getRememberedCanvasNodeMediaSrc(nodeId: string): string {
    return rememberedNodeMedia.get(normalize(nodeId)) || '';
}

export function forgetRememberedCanvasNodeMediaSrc(
    nodeId: string,
    failedSrc?: string | undefined | null,
): void {
    const id = normalize(nodeId);
    if (!id) return;
    const failed = normalize(failedSrc);
    if (failed && rememberedNodeMedia.get(id) !== failed) return;
    if (!rememberedNodeMedia.has(id)) return;
    rememberedNodeMedia.delete(id);
    notifyRememberedCanvasNodeMedia(id);
}

/** 内存审计：节点媒体记忆条数 */
export function getRememberedNodeMediaAudit(): { entries: number } {
    return { entries: rememberedNodeMedia.size };
}
