export type BrowserRect = {
    x: number;
    y: number;
    width: number;
    height: number;
    clipLeft?: number;
    /** 相对网页区域左上角。子 webview 会挖掉这块，地址栏菜单才能露出来并接收点击。 */
    punch?: BrowserPunch | null;
};

export type BrowserPunch = {
    x: number;
    y: number;
    width: number;
    height: number;
    /** 挖空区域圆角，与菜单 border-radius 对齐，避免露出直角黑边。 */
    radius?: number;
};

type RectLike = { x: number; y: number; width: number; height: number };

export function parseStudioPreviewInset(value: string): number {
    const inset = Number.parseFloat(value);
    return Number.isFinite(inset) ? Math.max(0, Math.round(inset)) : 0;
}

export function resolveStudioPreviewInset(insetRaw: string, sidebarW: string, collapsedW: string): number {
    const inset = parseStudioPreviewInset(insetRaw);
    if (inset > 0) return inset;
    const raw = insetRaw.trim();
    if (!raw || raw === '0' || raw === '0px') return 0;
    return Math.max(0, parseStudioPreviewInset(sidebarW) - parseStudioPreviewInset(collapsedW));
}

export function readStudioPreviewInset(root: Element | null = typeof document === 'undefined' ? null : document.querySelector('.studio-root')): number {
    if (!root) return 0;
    const styles = getComputedStyle(root.querySelector('.studio-sidebar-slot') ?? root);
    return resolveStudioPreviewInset(
        styles.getPropertyValue('--studio-preview-inset'),
        styles.getPropertyValue('--studio-sidebar-w'),
        styles.getPropertyValue('--studio-sidebar-w-collapsed'),
    );
}

export function withStudioPreviewClip(rect: BrowserRect, clipLeft: number): BrowserRect {
    return { ...rect, clipLeft: Math.max(0, Math.round(clipLeft)) };
}

/** 把叠在网页上的菜单收成一块挖空区域；完全落在网页外时不挖。 */
export function punchForOverlay(content: RectLike, overlay: RectLike, pad = 0, radius = 0): BrowserPunch | null {
    const left = Math.max(content.x, overlay.x - pad);
    const top = Math.max(content.y, overlay.y - pad);
    const right = Math.min(content.x + content.width, overlay.x + overlay.width + pad);
    const bottom = Math.min(content.y + content.height, overlay.y + overlay.height + pad);
    const width = Math.round(right - left);
    const height = Math.round(bottom - top);
    if (width < 8 || height < 8) return null;
    return {
        x: Math.round(left - content.x),
        y: Math.round(top - content.y),
        width,
        height,
        radius: Math.max(0, Math.round(radius)),
    };
}

export function unionOverlayPunch(content: RectLike, overlays: RectLike[], pad = 0, radius = 0): BrowserPunch | null {
    let left = Infinity;
    let top = Infinity;
    let right = -Infinity;
    let bottom = -Infinity;
    for (const overlay of overlays) {
        if (overlay.width < 1 || overlay.height < 1) continue;
        left = Math.min(left, overlay.x);
        top = Math.min(top, overlay.y);
        right = Math.max(right, overlay.x + overlay.width);
        bottom = Math.max(bottom, overlay.y + overlay.height);
    }
    if (!Number.isFinite(left) || right - left < 1 || bottom - top < 1) return null;
    return punchForOverlay(content, { x: left, y: top, width: right - left, height: bottom - top }, pad, radius);
}
