import { getBlobFromUrl } from '../hooks/useGeneration/helpers';
import { contentStore } from '../utils/contentStore';
import { assetStore } from '../utils/assetStore';
import { arrowHead, fusionPixelRef, setFusionTextMeasurer, type FusionAnnotation, type FusionBoard, type FusionMember } from '../utils/imageFusionBoard';
import { storeLayerSplitBlobs } from './layerSplitApi';
import { isGlobalOssUploadEnabled } from '../utils/mediaHostingOss';
import type { CanvasNode } from '../types';

const blobCache = new Map<string, Promise<Blob>>();
const BLOB_CACHE_LIMIT = 48;

/**
 * 画板成员原图：local-asset 先走资源库直取（与局部编辑一致），其余地址交给通用解析。
 * 同一张图在画板、图层列表、缩略图合成里会被读多次，按 content 缓存 Blob。
 */
export function readFusionMemberBlob(content: string): Promise<Blob> {
    const hit = blobCache.get(content);
    if (hit) { blobCache.delete(content); blobCache.set(content, hit); return hit; }
    const task = (async () => {
        if (content.startsWith('local-asset://')) {
            await assetStore.init();
            const url = await assetStore.getAssetUrl(content.slice('local-asset://'.length));
            if (url) return getBlobFromUrl(url, { compressForApi: false });
        }
        return getBlobFromUrl(content, { compressForApi: false });
    })();
    blobCache.set(content, task);
    task.catch(() => blobCache.delete(content));
    while (blobCache.size > BLOB_CACHE_LIMIT) blobCache.delete(blobCache.keys().next().value!);
    return task;
}

/** 本地刚导入的图片：直接把原 Blob 放进缓存，显示和合成都不再走网络（避开 OSS 签名地址的跨域） */
export function primeFusionMemberBlob(content: string, blob: Blob) {
    blobCache.set(content, Promise.resolve(blob));
}

/**
 * 显示用地址按 content 缓存在模块里，节点重挂载（缩放画布、换显示档位）时同步拿到，
 * 不再先闪一下「加载中」。远程图读不到 Blob（跨域）时直接用原地址交给 <img>，<img> 不受 CORS 限制。
 */
const displayUrls = new Map<string, string>();
const displayTasks = new Map<string, Promise<string>>();
export const peekFusionMemberUrl = (content: string) => displayUrls.get(content);
export function loadFusionMemberUrl(content: string): Promise<string> {
    const ready = displayUrls.get(content);
    if (ready) return Promise.resolve(ready);
    const pending = displayTasks.get(content);
    if (pending) return pending;
    const task = readFusionMemberBlob(content).then(blob => URL.createObjectURL(blob)).catch(error => {
        if (/^https?:\/\//i.test(content)) return content;
        throw error;
    }).then(url => {
        displayUrls.set(content, url);
        while (displayUrls.size > 64) {
            const [oldest, old] = displayUrls.entries().next().value!;
            displayUrls.delete(oldest);
            if (old.startsWith('blob:')) URL.revokeObjectURL(old);
        }
        return url;
    }).finally(() => displayTasks.delete(content));
    displayTasks.set(content, task);
    return task;
}

const bitmapCache = new Map<string, Promise<ImageBitmap>>();
function decodeMember(content: string): Promise<ImageBitmap> {
    const hit = bitmapCache.get(content);
    if (hit) return hit;
    const task = readFusionMemberBlob(content).then(blob => createImageBitmap(blob));
    bitmapCache.set(content, task);
    task.catch(() => bitmapCache.delete(content));
    while (bitmapCache.size > 24) {
        const oldest = bitmapCache.keys().next().value!;
        void bitmapCache.get(oldest)?.then(bitmap => bitmap.close()).catch(() => {});
        bitmapCache.delete(oldest);
    }
    return task;
}

/** 画板快照的像素上限（2K 档位约 2048×2048） */
export const FUSION_SNAPSHOT_MAX_PIXELS = 2048 * 2048;

export const FUSION_TEXT_FONT = (size: number) => `600 ${size}px system-ui, sans-serif`;

// 选中框按真实字形贴边：用与绘制相同的字体和基线测量
if (typeof document !== 'undefined') {
    const ctx = document.createElement('canvas').getContext('2d');
    if (ctx) setFusionTextMeasurer((text, size) => {
        ctx.font = FUSION_TEXT_FONT(size); ctx.textBaseline = 'top';
        const m = ctx.measureText(text);
        const left = -m.actualBoundingBoxLeft, top = -m.actualBoundingBoxAscent;
        return { left, top, width: m.actualBoundingBoxRight - left, height: m.actualBoundingBoxDescent - top };
    });
}

/** 注释层画在 2D context 上；画板 UI 和导出共用同一份绘制逻辑。 */
export function drawFusionAnnotations(ctx: CanvasRenderingContext2D, annotations: FusionAnnotation[], scale = 1) {
    ctx.save();
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    for (const a of annotations) {
        ctx.strokeStyle = a.color; ctx.fillStyle = a.color; ctx.lineWidth = a.size * scale;
        if (a.kind === 'brush') {
            ctx.beginPath();
            a.points.forEach(([x, y], i) => i ? ctx.lineTo(x * scale, y * scale) : ctx.moveTo(x * scale, y * scale));
            if (a.points.length === 1) ctx.lineTo(a.points[0][0] * scale + 0.01, a.points[0][1] * scale);
            ctx.stroke();
        } else if (a.kind === 'arrow') {
            const [l, r] = arrowHead(a.from, a.to, a.size);
            ctx.beginPath();
            ctx.moveTo(a.from[0] * scale, a.from[1] * scale); ctx.lineTo(a.to[0] * scale, a.to[1] * scale);
            ctx.moveTo(l[0] * scale, l[1] * scale); ctx.lineTo(a.to[0] * scale, a.to[1] * scale); ctx.lineTo(r[0] * scale, r[1] * scale);
            ctx.stroke();
        } else {
            ctx.font = FUSION_TEXT_FONT(a.size * scale); ctx.textBaseline = 'top';
            ctx.lineWidth = Math.max(2, a.size * scale * 0.18); ctx.strokeStyle = 'rgba(0,0,0,.65)';
            ctx.strokeText(a.text, a.at[0] * scale, a.at[1] * scale);
            ctx.fillText(a.text, a.at[0] * scale, a.at[1] * scale);
        }
    }
    ctx.restore();
}

function toBlob(canvas: HTMLCanvasElement) {
    return new Promise<Blob>((resolve, reject) => canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('画板导出失败')), 'image/png'));
}

/**
 * 按画板尺寸压平成一张 PNG。maxEdge 限制导出长边（发给模型时不必超过 2048）。
 * background 为空时保留透明底（合并图层）；融合构图用深灰底，避免模型把透明区读成黑色主体。
 */
export async function composeFusionBoard(board: FusionBoard, opts: { annotations?: boolean; maxEdge?: number; background?: string } = {}) {
    const visible = board.members.filter(member => member.visible !== false);
    if (!visible.length) throw new Error('画板里没有可导出的图片');
    const scale = opts.maxEdge ? Math.min(1, opts.maxEdge / Math.max(board.width, board.height)) : 1;
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(board.width * scale)); canvas.height = Math.max(1, Math.round(board.height * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('无法创建合成画布');
    if (opts.background) { ctx.fillStyle = opts.background; ctx.fillRect(0, 0, canvas.width, canvas.height); }
    for (const member of visible) {
        const img = await decodeMember(fusionPixelRef(member));
        const w = member.width * scale, h = member.height * scale;
        ctx.save();
        ctx.translate(member.x * scale + w / 2, member.y * scale + h / 2);
        ctx.rotate((member.rotation || 0) * Math.PI / 180);
        ctx.scale(member.flipX ? -1 : 1, member.flipY ? -1 : 1);
        ctx.drawImage(img, -w / 2, -h / 2, w, h);
        ctx.restore();
    }
    if (opts.annotations && board.annotations.length) drawFusionAnnotations(ctx, board.annotations, scale);
    const blob = await toBlob(canvas);
    return { blob, width: canvas.width, height: canvas.height };
}

export async function fusionBlobToDataUrl(blob: Blob): Promise<string> {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(new Error('画板读取失败'));
        reader.readAsDataURL(blob);
    });
}

export async function readImageFileSize(blob: Blob) {
    const bitmap = await createImageBitmap(blob);
    try { return { width: bitmap.width, height: bitmap.height }; } finally { bitmap.close(); }
}

/** 把单个图层（含旋转/翻转）烘焙成一张独立图片，用于从画板里拖出成节点。 */
export async function renderFusionMember(member: FusionMember) {
    const radians = member.rotation * Math.PI / 180;
    const width = Math.max(1, Math.round(Math.abs(Math.cos(radians)) * member.width + Math.abs(Math.sin(radians)) * member.height));
    const height = Math.max(1, Math.round(Math.abs(Math.sin(radians)) * member.width + Math.abs(Math.cos(radians)) * member.height));
    return composeFusionBoard({ width, height, annotations: [], mode: 'merge',
        members: [{ ...member, visible: true, x: (width - member.width) / 2, y: (height - member.height) / 2 }] });
}

/**
 * 导入本地图片：按全局设置存 OSS 或资源库。开 OSS 时另存一份本地副本作 localRef，
 * 显示和合成都读本地，避开签名地址的跨域；原 Blob 直接进缓存，导入后立即显示。
 */
export async function importFusionImages(files: Blob[], names: string[], prefix: string) {
    const stored = await storeLayerSplitBlobs(files, names, prefix);
    const out: { content: string; localRef?: string; displayRef?: string }[] = [];
    for (let i = 0; i < files.length; i++) {
        const content = stored.assetIds[i] ? `local-asset://${stored.assetIds[i]}` : stored.remoteUrls[i];
        let localRef: string | undefined;
        if (stored.usedOss) {
            const id = `fusion_${prefix}_${Date.now()}_${i}`;
            await assetStore.init();
            // 不能用 OSS 地址作 remoteUrl：参考图条会按远程地址反查到这份本地副本，造临时 blob 再被回收
            if (await assetStore.saveBlobAsset(id, files[i], 'file://image-fusion-local')) localRef = `local-asset://${id}`;
        }
        primeFusionMemberBlob(content, files[i]);
        if (localRef) primeFusionMemberBlob(localRef, files[i]);
        const display = stored.thumbnailUrls[i];
        out.push({ content, localRef, displayRef: stored.usedOss && display && display !== content ? display : undefined });
    }
    return out;
}

/**
 * 给下游绘画节点的参考图地址：OSS 公网图直接用；本地图写成 content_ref，
 * 绘画节点的参考图条和发送链路都认这种地址（local-asset 句柄在参考图条里显示不出缩略图）。
 */
export async function fusionMemberRefForDownstream(member: Pick<FusionMember, 'content' | 'localRef' | 'displayRef'>) {
    if (contentStore.isContentRef(member.content)) return member.content;
    // OSS 展示图能直接绑 <img>；原图 images/ 在参考图条里显示不出来
    if (isGlobalOssUploadEnabled() && member.displayRef) return member.displayRef;
    const remote = /^https?:\/\//i.test(member.content);
    // OSS 模式：直接给 OSS 地址，参考图条按 OSS 缩略图直连显示，发送时再换原图；
    // 不要转成 content_ref（会落到会话 blob，刷新/回收后显示 ERR_FILE_NOT_FOUND）
    if (remote && (isGlobalOssUploadEnabled() || !member.localRef)) return member.content;
    const url = URL.createObjectURL(await readFusionMemberBlob(fusionPixelRef(member)));
    try { return await contentStore.storeImageUrlAsRef(url); }
    finally { URL.revokeObjectURL(url); }
}

/** 面积超过上限时等比缩小（与参考实现 clampByPixels 一致），只影响送进模型的快照 */
export function clampFusionPixels(size: { width: number; height: number }, maxPixels: number) {
    const area = size.width * size.height;
    if (!(maxPixels > 0) || area <= maxPixels) return size;
    const scale = Math.sqrt(maxPixels / area);
    return { width: Math.max(1, Math.floor(size.width * scale)), height: Math.max(1, Math.floor(size.height * scale)) };
}

/** 画板快照会写进节点的媒体字段；每次发布前全部清掉，避免旧快照的 OSS/本地句柄抢在新 content 前面被下游读到 */
const SNAPSHOT_MEDIA_KEYS = ['_ossRemoteUrl', '_ossThumbnailUrl', '_ossUrlOnlyMode', '_ossUploading', '_blobUrl',
    '_assetId', '_localCacheAssetId', '_contentAssetId', 'imageSize', 'disableThumbnailCreationOnImport'] as const;

/** 画板内容签名：尺寸、图层几何/内容、标注。签名不变就复用上次的快照，不重复合成和上传 */
export function fusionSnapshotSignature(board: FusionBoard) {
    const parts = [Math.round(board.width), Math.round(board.height),
        ...board.members.filter(m => m.visible !== false).map(m => [m.content, m.localRef, Math.round(m.x), Math.round(m.y),
            Math.round(m.width), Math.round(m.height), m.rotation, m.flipX ? 1 : 0, m.flipY ? 1 : 0].join(',')),
        JSON.stringify(board.annotations)];
    const text = parts.join('|');
    let h1 = 0x811c9dc5, h2 = 0;
    for (let i = 0; i < text.length; i++) { const c = text.charCodeAt(i); h1 = Math.imul(h1 ^ c, 16777619); h2 = Math.imul(h2 + c, 31) | 0; }
    return `${(h1 >>> 0).toString(36)}${(h2 >>> 0).toString(36)}${text.length.toString(36)}`;
}

type SnapshotPatch = Pick<CanvasNode, 'content'> & { settings: Record<string, unknown> };
const snapshotCache = new Map<string, Promise<SnapshotPatch>>();

/**
 * 发布画板快照为节点输出。upload=true（点融合时）在 OSS 模式下把这张新快照上传成新文件；
 * 编辑过程中只写本地 content_ref，不往 OSS 反复传。同一签名只合成/上传一次。
 */
export function publishFusionSnapshot(board: FusionBoard, opts: { upload: boolean }): Promise<SnapshotPatch> {
    const oss = opts.upload && isGlobalOssUploadEnabled();
    const key = `${oss ? 'oss' : 'local'}:${fusionSnapshotSignature(board)}`;
    const hit = snapshotCache.get(key);
    if (hit) return hit;
    const task = (async (): Promise<SnapshotPatch> => {
        const clamped = clampFusionPixels(board, FUSION_SNAPSHOT_MAX_PIXELS);
        const { blob, width, height } = await composeFusionBoard(board, { maxEdge: Math.max(clamped.width, clamped.height), annotations: true });
        const cleared: Record<string, unknown> = Object.fromEntries(SNAPSHOT_MEDIA_KEYS.map(k => [k, undefined]));
        cleared.imageFusionSnapshot = key;
        if (oss) {
            const { uploadBlobUrlToGlobalMaterialImage, buildUrlOnlyNodePatch } = await import('../utils/globalOssMaterial');
            const url = URL.createObjectURL(blob);
            try {
                const uploaded = await uploadBlobUrlToGlobalMaterialImage(url, `fusion-board-${key.slice(4, 16)}.png`);
                if (uploaded?.remoteUrl && uploaded.displayUrl) {
                    const patch = buildUrlOnlyNodePatch(uploaded, { mediaType: 'image', imageSize: `${width}×${height}` });
                    return { content: String(patch.content || uploaded.displayUrl), settings: { ...cleared, ...(patch.settings as Record<string, unknown>) } };
                }
            } finally { URL.revokeObjectURL(url); }
            // OSS 模式下本地快照在下游显示不出来：上传失败就报错，节点保留上一张快照
            throw new Error('画板快照上传 OSS 失败，请检查网络或 OSS 配置后重试');
        }
        const url = URL.createObjectURL(blob);
        try { return { content: await contentStore.storeImageUrlAsRef(url), settings: { ...cleared, imageSize: `${width}×${height}` } }; }
        finally { URL.revokeObjectURL(url); }
    })();
    snapshotCache.set(key, task);
    task.catch(() => snapshotCache.delete(key));
    while (snapshotCache.size > 16) snapshotCache.delete(snapshotCache.keys().next().value!);
    return task;
}

/** 把快照补丁合进节点（保留画板和其它设置） */
export function applyFusionSnapshot(node: CanvasNode, patch: SnapshotPatch): CanvasNode {
    return { ...node, content: patch.content, _contentAssetId: undefined, settings: { ...node.settings, ...patch.settings } };
}
