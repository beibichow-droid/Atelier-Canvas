/** 平铺节点：贴图收集、尺寸、回写与全屏缩放（纯函数） */

export const TILE_BASE_EDGE = 132;
export const TILE_MIN_EDGE = 56;
export const TILE_FALLBACK_SIZE = 128;
export const TILE_FS_BASE_EDGE = 260;
export const TILE_FS_MIN_EDGE = 96;
export const TILE_FS_MIN_SCALE = 0.35;
export const TILE_FS_MAX_SCALE = 4.5;
export const TILE_FS_ZOOM_IN = 1.08;
export const TILE_FS_ZOOM_OUT = 0.92;

export type TileScene = {
    id: string;
    url: string;
    label: string;
    thumbnailUrl?: string;
    width?: number;
    height?: number;
    sourceNodeId?: string;
};

export type TilePersistState = {
    tileScenes: TileScene[];
    tileSceneIndex: number;
    imageUrl: string;
    thumbnailUrl: string;
    images: string[];
    generated: boolean;
};

export type TileUpstreamSnapshot = {
    id: string;
    label: string;
    tileScenes?: Array<Partial<TileScene> | null | undefined>;
    images?: string[];
    imageUrl?: string;
    thumbnailUrl?: string;
};

export function computeTileSize(
    img?: { width?: number; height?: number } | null,
    base = TILE_BASE_EDGE,
    min = TILE_MIN_EDGE,
    fallback = TILE_FALLBACK_SIZE,
): { width: number; height: number } {
    const w = Number(img?.width);
    const h = Number(img?.height);
    if (!(w > 0) || !(h > 0)) {
        return { width: fallback, height: fallback };
    }
    const scale = base / Math.max(w, h);
    return {
        width: Math.max(min, Math.round(w * scale)),
        height: Math.max(min, Math.round(h * scale)),
    };
}

export function clampTileSceneIndex(index: unknown, length: number): number {
    const max = Math.max(0, length - 1);
    const n = typeof index === 'number' ? index : Number(index);
    if (!Number.isFinite(n)) return 0;
    return Math.max(0, Math.min(Math.floor(n), max));
}

export function clampTileScale(scale: number): number {
    if (!Number.isFinite(scale)) return 1;
    return Math.min(TILE_FS_MAX_SCALE, Math.max(TILE_FS_MIN_SCALE, scale));
}

export function nextTileWheelScale(scale: number, deltaY: number): number {
    return clampTileScale(scale * (deltaY > 0 ? TILE_FS_ZOOM_OUT : TILE_FS_ZOOM_IN));
}

export function collectTileScenes(urls: string[]): TileScene[] {
    return collectTileScenesFromUpstream([
        {
            id: 'batch',
            label: '贴图',
            images: urls,
        },
    ]);
}

export function collectTileScenesFromUpstream(sources: TileUpstreamSnapshot[]): TileScene[] {
    const out: TileScene[] = [];
    const seen = new Set<string>();
    for (const source of sources) {
        const baseLabel = String(source.label || '贴图').trim() || '贴图';
        const inherited = Array.isArray(source.tileScenes)
            ? source.tileScenes.reduce<TileScene[]>((acc, scene, i) => {
                const url = String(scene?.url || '').trim();
                if (!url) return acc;
                acc.push({
                    id: scene?.id || `${source.id}-stored-${i}`,
                    label: String(scene?.label || `${baseLabel} ${i + 1}`).trim() || `${baseLabel} ${i + 1}`,
                    url,
                    thumbnailUrl: scene?.thumbnailUrl || url,
                    width: scene?.width,
                    height: scene?.height,
                    sourceNodeId: scene?.sourceNodeId || source.id,
                });
                return acc;
            }, [])
            : [];
        const images = Array.isArray(source.images)
            ? source.images.filter((url): url is string => typeof url === 'string' && !!url.trim())
            : [];
        const single = String(source.imageUrl || '').trim();
        const thumb = String(source.thumbnailUrl || '').trim();
        const list: TileScene[] = inherited.length
            ? inherited
            : images.length
                ? images.map((url, i) => ({
                    id: `${source.id}-batch-${i}`,
                    label: images.length > 1 ? `${baseLabel} ${i + 1}` : baseLabel,
                    url,
                    thumbnailUrl: thumb || url,
                    sourceNodeId: source.id,
                }))
                : single
                    ? [{
                        id: `${source.id}-single`,
                        label: baseLabel,
                        url: single,
                        thumbnailUrl: thumb || single,
                        sourceNodeId: source.id,
                    }]
                    : [];
        for (const scene of list) {
            const key = `${scene.url}::${scene.label}`;
            if (seen.has(key)) continue;
            seen.add(key);
            out.push(scene);
        }
    }
    return out;
}

export function tileScenesSignature(scenes: TileScene[]): string {
    return scenes
        .map((s) => `${s.id}::${s.label}::${s.url}::${s.thumbnailUrl || ''}::${s.width || 0}::${s.height || 0}::${s.sourceNodeId || ''}`)
        .join('|');
}

export function buildTilePersistState(scenes: TileScene[], index: unknown): TilePersistState {
    const tileSceneIndex = clampTileSceneIndex(index, scenes.length);
    const active = scenes[tileSceneIndex] || null;
    return {
        tileScenes: scenes.map((s) => ({
            id: s.id,
            label: s.label,
            url: s.url,
            thumbnailUrl: s.thumbnailUrl,
            width: s.width,
            height: s.height,
            sourceNodeId: s.sourceNodeId,
        })),
        tileSceneIndex: active ? tileSceneIndex : 0,
        imageUrl: active?.url || '',
        thumbnailUrl: active?.thumbnailUrl || active?.url || '',
        images: scenes.map((s) => s.url),
        generated: scenes.length > 0,
    };
}

export function tilePersistEquals(a: TilePersistState, b: TilePersistState): boolean {
    return JSON.stringify(a) === JSON.stringify(b);
}

export function readTilePersistState(settings?: Record<string, unknown> | null, content?: string): TilePersistState {
    const scenes = Array.isArray(settings?.tileScenes) ? (settings?.tileScenes as TileScene[]) : [];
    return {
        tileScenes: scenes,
        tileSceneIndex: Number(settings?.tileSceneIndex) || 0,
        imageUrl: String(settings?.imageUrl || content || ''),
        thumbnailUrl: String(settings?.thumbnailUrl || ''),
        images: Array.isArray(settings?.images) ? (settings?.images as string[]) : [],
        generated: Boolean(settings?.generated),
    };
}

export function tileCssBackgroundImage(url: string): string {
    return `url("${String(url).replace(/\\/g, '\\\\').replace(/"/g, '\\"')}")`;
}

export function sanitizeTileFileStem(name?: string, fallback = '图片平铺'): string {
    const cleaned = String(name || '').replace(/[\\/:*?"<>|]/g, '_').trim();
    return cleaned || fallback;
}

export function tileDockFileName(nodeName?: string): string {
    return `${sanitizeTileFileStem(nodeName, '图片平铺')}.png`;
}

export function tileFullscreenFileName(title?: string, label?: string): string {
    return `${sanitizeTileFileStem(title, '图片平铺')}-${sanitizeTileFileStem(label, '贴图')}.png`;
}

export function tileExportFileName(nodeName?: string): string {
    return tileDockFileName(nodeName);
}

export const TILE_EXPORT_COLS = 3;
export const TILE_EXPORT_ROWS = 3;
export const TILE_EXPORT_MAX_EDGE = 8192;

export type TileExportView = {
    width: number;
    height: number;
    tileW: number;
    tileH: number;
    origin: { x: number; y: number };
};

/** 视窗 CSS 像素 → 导出像素；超大时整幅等比压到 maxEdge */
export function scaleTileExportView(
    view: TileExportView,
    dpr = 1,
    maxEdge = TILE_EXPORT_MAX_EDGE,
): TileExportView {
    const s = Number.isFinite(dpr) && dpr > 0 ? dpr : 1;
    let width = Math.max(1, Math.round(view.width * s));
    let height = Math.max(1, Math.round(view.height * s));
    let tileW = Math.max(1, Math.round(view.tileW * s));
    let tileH = Math.max(1, Math.round(view.tileH * s));
    let ox = view.origin.x * s;
    let oy = view.origin.y * s;
    const longest = Math.max(width, height);
    if (longest > maxEdge) {
        const k = maxEdge / longest;
        width = Math.max(1, Math.round(width * k));
        height = Math.max(1, Math.round(height * k));
        tileW = Math.max(1, Math.round(tileW * k));
        tileH = Math.max(1, Math.round(tileH * k));
        ox *= k;
        oy *= k;
    }
    return { width, height, tileW, tileH, origin: { x: ox, y: oy } };
}

/** 视窗构图不变，每格升到原图像素；超大时整幅再压边 */
export function liftTileViewToOriginalPixels(
    view: TileExportView,
    originalW: number,
    originalH: number,
    maxEdge = TILE_EXPORT_MAX_EDGE,
): TileExportView {
    const srcW = Math.max(1, Math.round(originalW));
    const srcH = Math.max(1, Math.round(originalH));
    const tileW = Math.max(1, view.tileW);
    const tileH = Math.max(1, view.tileH);
    const sx = srcW / tileW;
    const sy = srcH / tileH;
    return scaleTileExportView(
        {
            width: view.width * sx,
            height: view.height * sy,
            tileW: srcW,
            tileH: srcH,
            origin: { x: view.origin.x * sx, y: view.origin.y * sy },
        },
        1,
        maxEdge,
    );
}

export function inferTileNodeExportView(node: { width?: number; height?: number; content?: string; settings?: Record<string, unknown> | null }): TileExportView {
    const persist = readTilePersistState(node.settings, node.content);
    const scene = persist.tileScenes[clampTileSceneIndex(persist.tileSceneIndex, persist.tileScenes.length)] || null;
    const tile = computeTileSize(scene);
    const width = Math.max(1, Math.round(Number(node.width) || 360));
    const height = Math.max(1, Math.round(Number(node.height) || 280));
    return {
        width,
        height,
        tileW: tile.width,
        tileH: tile.height,
        origin: tileCenterOrigin(width, height, tile.width, tile.height),
    };
}

/** 原图像素按行列铺开；超大时整幅等比压到 maxEdge */
export function tileOriginalGridSize(
    imgW: number,
    imgH: number,
    cols = TILE_EXPORT_COLS,
    rows = TILE_EXPORT_ROWS,
    maxEdge = TILE_EXPORT_MAX_EDGE,
): { width: number; height: number; tileW: number; tileH: number } {
    const srcW = Math.max(1, Math.round(imgW));
    const srcH = Math.max(1, Math.round(imgH));
    let width = srcW * cols;
    let height = srcH * rows;
    let tileW = srcW;
    let tileH = srcH;
    const longest = Math.max(width, height);
    if (longest > maxEdge) {
        const scale = maxEdge / longest;
        width = Math.max(1, Math.round(width * scale));
        height = Math.max(1, Math.round(height * scale));
        tileW = Math.max(1, Math.round(srcW * scale));
        tileH = Math.max(1, Math.round(srcH * scale));
    }
    return { width, height, tileW, tileH };
}

export function tileRepeatStart(origin: number, tile: number): number {
    if (!(tile > 0) || !Number.isFinite(origin)) return 0;
    return origin - Math.ceil(Math.max(0, origin) / tile) * tile;
}

export function tileCenterOrigin(
    canvasW: number,
    canvasH: number,
    tileW: number,
    tileH: number,
): { x: number; y: number } {
    return { x: (canvasW - tileW) / 2, y: (canvasH - tileH) / 2 };
}

export function paintTileRepeat(
    ctx: CanvasRenderingContext2D,
    img: CanvasImageSource,
    tileW: number,
    tileH: number,
    canvasW: number,
    canvasH: number,
    origin: { x: number; y: number },
) {
    const x0 = tileRepeatStart(origin.x, tileW);
    const y0 = tileRepeatStart(origin.y, tileH);
    for (let y = y0; y < canvasH; y += tileH) {
        for (let x = x0; x < canvasW; x += tileW) {
            ctx.drawImage(img, x, y, tileW, tileH);
        }
    }
}
