/**
 * Keeps one image element per canvas node alive while React remounts viewport items.
 * The element is parked in a hidden pool when no component currently owns it.
 */

type PersistentImageEntry = {
    image: HTMLImageElement;
    holders: number;
};

const images = new Map<string, PersistentImageEntry>();
const POOL_ID = 'canvas-persistent-media-pool';

function normalizedNodeId(nodeId: string): string {
    return String(nodeId || '').trim();
}

function ensurePool(): HTMLElement | null {
    if (typeof document === 'undefined' || !document.body) return null;
    const existing = document.getElementById(POOL_ID);
    if (existing) return existing;
    const pool = document.createElement('div');
    pool.id = POOL_ID;
    pool.setAttribute('aria-hidden', 'true');
    pool.style.cssText = 'display:none!important;width:0;height:0;overflow:hidden;';
    document.body.appendChild(pool);
    return pool;
}

export function acquireCanvasPersistentImage(nodeId: string): HTMLImageElement | null {
    const id = normalizedNodeId(nodeId);
    if (!id || typeof document === 'undefined') return null;
    const existing = images.get(id);
    if (existing) {
        existing.holders += 1;
        return existing.image;
    }
    const image = document.createElement('img');
    image.alt = '';
    image.draggable = false;
    image.decoding = 'async';
    image.dataset.canvasPersistentNodeId = id;
    images.set(id, { image, holders: 1 });
    return image;
}

export function releaseCanvasPersistentImage(
    nodeId: string,
    image?: HTMLImageElement | null,
): void {
    const id = normalizedNodeId(nodeId);
    const entry = images.get(id);
    if (!entry || (image && image !== entry.image)) return;
    entry.holders = Math.max(0, entry.holders - 1);
    if (entry.holders > 0) return;
    const pool = ensurePool();
    if (pool && entry.image.parentNode !== pool) pool.appendChild(entry.image);
}

export function getCanvasPersistentMediaHolders(nodeId: string): number {
    return images.get(normalizedNodeId(nodeId))?.holders ?? 0;
}

export function syncCanvasPersistentImageSrc(image: HTMLImageElement, src: string): boolean {
    const next = String(src || '').trim();
    if (image.getAttribute('src') === next) return false;
    image.src = next;
    return true;
}

export function resetCanvasPersistentMediaForTests(): void {
    for (const entry of images.values()) entry.image.remove();
    images.clear();
    if (typeof document !== 'undefined') document.getElementById(POOL_ID)?.remove();
}
