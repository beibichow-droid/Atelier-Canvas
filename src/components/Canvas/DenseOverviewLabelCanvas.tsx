/**
 * 远景轻壳节点标题屏幕空间 Canvas 层。
 *
 * 与 StaticConnectionsCanvas 同一架构：挂在世界层外，保持视口屏幕尺寸，不吃 CSS scale()。
 * 标签（图标 + 文字）按 12px 屏幕字号离屏栅格化缓存；缩放帧零 DOM 样式重算、零布局重算、
 * 零 fillText / measureText，只做视口剔除 + 缓存位图 drawImage。
 */
import React, { useLayoutEffect, useRef } from 'react';
import { getCanvasNodeLabelScale } from '../../utils/canvasNodeLabelScale';
import {
    getCanvasPanning,
    getLatestCanvasView,
    subscribeCanvasPanning,
    subscribeCanvasView,
} from '../../utils/canvasDragState';
import {
    getCanvasNodeDragLivePosition,
    subscribeCanvasNodeDragLive,
} from '../../utils/canvasNodeDragLive';
import { registerDenseLabelsScreenFollow } from '../../utils/viewportTransform';
import {
    getOpenGenPromptPanelNodeIds,
    subscribeOpenGenPromptPanels,
} from '../../utils/genPromptPanelOpenStore';
import {
    drawDenseOverviewIcon,
    traceRoundedRect,
    type DenseOverviewIconKey,
} from './denseOverviewLabelIcons';
import {
    getDenseOverviewLabelCount,
    getDenseOverviewLabelsSorted,
    getDenseOverviewOccluder,
    getDenseOverviewOccluderRevision,
    getDenseOverviewOccluders,
    getDenseOverviewPanelHosts,
    subscribeDenseOverviewLabels,
    subscribeDenseOverviewPanelHosts,
    type DenseOverviewLabelEntry,
} from './denseOverviewLabelRegistry';

const LABEL_FONT_SIZE_PX = 12;
const LABEL_LINE_HEIGHT_PX = 18;
const LABEL_ICON_SIZE_PX = 12;
const LABEL_ANCHOR_LEFT_WORLD = 4;
const LABEL_ANCHOR_MARGIN_BOTTOM_WORLD = 8;
const LABEL_LETTER_SPACING_PX = -0.36; // -0.03em at 12px
const SPRITE_CACHE_MAX = 512;
const ELLIPSIS_TEXT = '...';

type ViewCoords = { x: number; y: number; zoom: number };

export interface DenseOverviewLabelPlacement {
    x: number;
    topY: number;
    bottomY: number;
    maxW: number;
    height: number;
    effectiveScale: number;
}

export interface LabelSprite {
    canvas: HTMLCanvasElement;
    cssWidth: number;
    cssHeight: number;
    iconEndX: number;
    charRightEdges: number[];
}

interface EllipsisSprite {
    canvas: HTMLCanvasElement;
    cssWidth: number;
    cssHeight: number;
}

export interface CachedPromptPanelAnchor {
    nodeId: string;
    isAbove: boolean;
    panelScreenW: number;
    panelScreenH: number;
    dxFromNodeCenter: number;
    anchorGapWorld: number;
    borderRadius: number;
    fallbackX: number;
    fallbackY: number;
    fallbackW: number;
    fallbackH: number;
}

export interface PromptPanelCutoutRect {
    left: number;
    top: number;
    width: number;
    height: number;
    radius: number;
}

/** 按实时节点世界坐标与当前视口投影悬浮提示词面板的屏幕挖空矩形（零 DOM 读取）。 */
export function computePromptPanelCutoutRect(
    panel: CachedPromptPanelAnchor,
    nodeX: number,
    nodeY: number,
    nodeWidth: number,
    nodeHeight: number,
    view: ViewCoords,
): PromptPanelCutoutRect {
    const zoom = Number.isFinite(view.zoom) && view.zoom > 0 ? view.zoom : 1;
    const cx = (nodeX + nodeWidth / 2) * zoom + view.x + panel.dxFromNodeCenter;
    const left = cx - panel.panelScreenW / 2;
    const top = panel.isAbove
        ? (nodeY + panel.anchorGapWorld) * zoom + view.y - panel.panelScreenH
        : (nodeY + nodeHeight + panel.anchorGapWorld) * zoom + view.y;
    return {
        left,
        top,
        width: panel.panelScreenW,
        height: panel.panelScreenH,
        radius: panel.borderRadius,
    };
}

/** 计算标签在屏幕空间的锚点、可视宽度与缩放比（与原 CSS calc + transform 一致）。 */
export function computeDenseOverviewLabelPlacement(
    x: number,
    y: number,
    width: number,
    view: ViewCoords,
): DenseOverviewLabelPlacement {
    const zoom = Number.isFinite(view.zoom) && view.zoom > 0 ? view.zoom : 1;
    const labelScale = getCanvasNodeLabelScale(zoom);
    const effectiveScale = zoom * labelScale;
    const height = LABEL_LINE_HEIGHT_PX * effectiveScale;
    const bottomY = (y - LABEL_ANCHOR_MARGIN_BOTTOM_WORLD) * zoom + view.y;
    return {
        x: (x + LABEL_ANCHOR_LEFT_WORLD) * zoom + view.x,
        topY: bottomY - height,
        bottomY,
        maxW: Math.max(0, width * zoom),
        height,
        effectiveScale,
    };
}

/** 二分查找最大可完整显示的字符数 k（前 k 个字符 + 省略号宽度 ≤ 可用宽度）。 */
export function findEllipsisCutIndex(
    charRightEdges: readonly number[],
    ellipsisWidth: number,
    availableWidth: number,
): number {
    if (charRightEdges.length === 0) return 0;
    const maxTextRight = availableWidth - ellipsisWidth;
    let lo = 0;
    let hi = charRightEdges.length;
    while (lo < hi) {
        const mid = (lo + hi + 1) >>> 1;
        if (charRightEdges[mid - 1] <= maxTextRight) lo = mid;
        else hi = mid - 1;
    }
    return lo;
}

export function isDenseOverviewLabelInViewport(
    placement: DenseOverviewLabelPlacement,
    spriteWidth: number,
    viewportWidth: number,
    viewportHeight: number,
): boolean {
    if (placement.maxW <= 1) return false;
    const drawW = Math.min(placement.maxW, spriteWidth * placement.effectiveScale);
    if (placement.x + drawW < -2 || placement.x > viewportWidth + 2) return false;
    if (placement.bottomY < -2 || placement.topY > viewportHeight + 2) return false;
    return true;
}

function getLabelColor(entry: DenseOverviewLabelEntry): string {
    if (entry.isDark) {
        if (entry.isSelected) return '#fff';
        if (entry.hovered) return '#ffffffb2';
        return 'rgba(255, 255, 255, 0.6)';
    }
    if (entry.isSelected) return '#000';
    if (entry.hovered) return '#171717';
    return '#737373a6';
}

function getLabelFont(fontFamily: string): string {
    return `500 ${LABEL_FONT_SIZE_PX}px ${fontFamily}`;
}

function applyLetterSpacing(ctx: CanvasRenderingContext2D): void {
    if ('letterSpacing' in ctx) {
        (ctx as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing =
            `${LABEL_LETTER_SPACING_PX}px`;
    }
}

function readFontFamily(): string {
    if (typeof window === 'undefined' || typeof document === 'undefined') {
        return 'system-ui, -apple-system, sans-serif';
    }
    const target = document.body || document.documentElement;
    const family = window.getComputedStyle(target).fontFamily;
    return family && family.trim() ? family : 'system-ui, -apple-system, sans-serif';
}

function readClampedDpr(): number {
    if (typeof window === 'undefined') return 1;
    const raw = window.devicePixelRatio;
    if (!Number.isFinite(raw) || raw <= 0) return 1;
    return Math.min(3, Math.max(1, raw));
}

function setLru<K, V>(map: Map<K, V>, key: K, value: V, max: number): void {
    if (map.has(key)) map.delete(key);
    map.set(key, value);
    if (map.size > max) {
        const oldest = map.keys().next().value;
        if (oldest !== undefined) map.delete(oldest);
    }
}

function buildEllipsisSprite(color: string, fontFamily: string, dpr: number): EllipsisSprite {
    const canvas = document.createElement('canvas');
    const measureCtx = canvas.getContext('2d');
    const font = getLabelFont(fontFamily);
    let cssWidth = 10;
    if (measureCtx) {
        measureCtx.font = font;
        applyLetterSpacing(measureCtx);
        cssWidth = Math.max(1, measureCtx.measureText(ELLIPSIS_TEXT).width);
    }
    canvas.width = Math.max(1, Math.ceil(cssWidth * dpr));
    canvas.height = Math.max(1, Math.ceil(LABEL_LINE_HEIGHT_PX * dpr));
    const ctx = canvas.getContext('2d');
    if (ctx) {
        ctx.scale(dpr, dpr);
        ctx.font = font;
        applyLetterSpacing(ctx);
        ctx.fillStyle = color;
        ctx.textBaseline = 'middle';
        ctx.textAlign = 'left';
        ctx.fillText(ELLIPSIS_TEXT, 0, LABEL_LINE_HEIGHT_PX / 2);
    }
    return { canvas, cssWidth, cssHeight: LABEL_LINE_HEIGHT_PX };
}

function buildLabelSprite(
    iconKey: DenseOverviewIconKey | null,
    text: string,
    color: string,
    gap: number,
    fontFamily: string,
    dpr: number,
): LabelSprite {
    const canvas = document.createElement('canvas');
    const measureCtx = canvas.getContext('2d');
    const font = getLabelFont(fontFamily);
    const iconEndX = iconKey ? LABEL_ICON_SIZE_PX + gap : 0;
    const chars = Array.from(text);
    const charRightEdges: number[] = new Array(chars.length);
    let textWidth = 0;

    if (measureCtx && chars.length > 0) {
        measureCtx.font = font;
        applyLetterSpacing(measureCtx);
        let prefix = '';
        for (let i = 0; i < chars.length; i++) {
            prefix += chars[i];
            const w = measureCtx.measureText(prefix).width;
            charRightEdges[i] = iconEndX + w;
        }
        textWidth = charRightEdges[chars.length - 1] - iconEndX;
    }

    // 右侧留 1px 防亚像素抗锯齿被裁切
    const cssWidth = Math.max(1, Math.ceil((iconEndX + textWidth) * 10) / 10 + 1);
    canvas.width = Math.max(1, Math.ceil(cssWidth * dpr));
    canvas.height = Math.max(1, Math.ceil(LABEL_LINE_HEIGHT_PX * dpr));
    const ctx = canvas.getContext('2d');
    if (ctx) {
        ctx.scale(dpr, dpr);
        if (iconKey) {
            const iconY = (LABEL_LINE_HEIGHT_PX - LABEL_ICON_SIZE_PX) / 2;
            drawDenseOverviewIcon(ctx, iconKey, 0, iconY, LABEL_ICON_SIZE_PX, color);
        }
        if (chars.length > 0) {
            ctx.font = font;
            applyLetterSpacing(ctx);
            ctx.fillStyle = color;
            ctx.textBaseline = 'middle';
            ctx.textAlign = 'left';
            ctx.fillText(text, iconEndX, LABEL_LINE_HEIGHT_PX / 2);
        }
    }
    return {
        canvas,
        cssWidth,
        cssHeight: LABEL_LINE_HEIGHT_PX,
        iconEndX,
        charRightEdges,
    };
}

function collectPromptPanelHosts(bg: HTMLElement): HTMLElement[] {
    const seen = new Set<HTMLElement>();
    const registered = getDenseOverviewPanelHosts();
    registered.forEach((host) => {
        if (host.isConnected && bg.contains(host)) seen.add(host);
    });
    const queried = bg.querySelectorAll<HTMLElement>('[data-gen-prompt-panel-host]');
    for (let i = 0; i < queried.length; i++) {
        seen.add(queried[i]);
    }
    return Array.from(seen);
}

/** 在打开/改尺寸/idle/settle 时采集悬浮提示词面板锚点，缩放帧内零 DOM 读取。 */
function capturePromptPanelAnchors(
    canvasEl: HTMLCanvasElement,
    view: ViewCoords,
): { anchors: CachedPromptPanelAnchor[]; hosts: HTMLElement[] } {
    if (typeof document === 'undefined') return { anchors: [], hosts: [] };
    const bg = document.getElementById('canvas-bg');
    if (!bg) return { anchors: [], hosts: [] };
    const hosts = collectPromptPanelHosts(bg);
    if (hosts.length === 0) return { anchors: [], hosts: [] };
    const zoom = Number.isFinite(view.zoom) && view.zoom > 0 ? view.zoom : 1;
    const canvasRect = canvasEl.getBoundingClientRect();
    const anchors: CachedPromptPanelAnchor[] = [];
    for (let i = 0; i < hosts.length; i++) {
        const host = hosts[i];
        if (host.classList.contains('hidden')) continue;
        const hostStyle = window.getComputedStyle(host);
        if (hostStyle.display === 'none' || hostStyle.visibility === 'hidden') continue;
        const panel = host.firstElementChild instanceof HTMLElement ? host.firstElementChild : host;
        const panelRect = panel.getBoundingClientRect();
        if (panelRect.width <= 1 || panelRect.height <= 1) continue;
        const hostRect = host.getBoundingClientRect();
        // 入场动画（gen-prompt-panel-enter）仅给内层卡片加了 +14px 的 translate，
        // 优先取未参与入场位移的 host 顶边，确保首帧就精准遮住卡片最终位置。
        const effectiveTop =
            panel !== host && panelRect.top >= hostRect.top && panelRect.top - hostRect.top <= 24
                ? hostRect.top
                : panelRect.top;
        const owner = host.closest<HTMLElement>('[data-node-id]');
        const nodeId = owner?.getAttribute('data-node-id');
        if (!nodeId) continue;

        let occ = getDenseOverviewOccluder(nodeId);
        let fallbackX = 0;
        let fallbackY = 0;
        let fallbackW = 0;
        let fallbackH = 0;
        if (!occ && owner) {
            const ownerRect = owner.getBoundingClientRect();
            fallbackX = (ownerRect.left - canvasRect.left - view.x) / zoom;
            fallbackY = (ownerRect.top - canvasRect.top - view.y) / zoom;
            fallbackW = ownerRect.width / zoom;
            fallbackH = ownerRect.height / zoom;
            occ = { id: nodeId, x: fallbackX, y: fallbackY, width: fallbackW, height: fallbackH };
        }
        if (!occ) continue;

        const pos = getCanvasNodeDragLivePosition(nodeId) ?? occ;
        const nodeCenterScreenX = (pos.x + occ.width / 2) * zoom + view.x;
        const nodeTopScreenY = pos.y * zoom + view.y;
        const nodeBottomScreenY = (pos.y + occ.height) * zoom + view.y;
        const pLeft = panelRect.left - canvasRect.left;
        const pTop = effectiveTop - canvasRect.top;
        const isAbove = pTop + panelRect.height / 2 < (nodeTopScreenY + nodeBottomScreenY) / 2;
        const rawRadius = Number.parseFloat(window.getComputedStyle(panel).borderTopLeftRadius);
        const borderRadius = Number.isFinite(rawRadius) && rawRadius > 0 ? rawRadius : 0;

        anchors.push({
            nodeId,
            isAbove,
            panelScreenW: panelRect.width,
            panelScreenH: panelRect.height,
            dxFromNodeCenter: pLeft + panelRect.width / 2 - nodeCenterScreenX,
            // 锚点间距在世界坐标系下定义（如 ANCHOR_GAP_WORLD_PX = 18），按当前 zoom 还原后跨缩放精准跟随。
            anchorGapWorld: isAbove
                ? (pTop + panelRect.height - nodeTopScreenY) / zoom
                : (pTop - nodeBottomScreenY) / zoom,
            borderRadius,
            fallbackX: pos.x,
            fallbackY: pos.y,
            fallbackW: occ.width,
            fallbackH: occ.height,
        });
    }
    return { anchors, hosts };
}

function promptPanelAnchorsEqual(
    prevList: readonly CachedPromptPanelAnchor[],
    nextList: readonly CachedPromptPanelAnchor[],
): boolean {
    if (prevList.length !== nextList.length) return false;
    for (let i = 0; i < nextList.length; i++) {
        const a = prevList[i];
        const b = nextList[i];
        if (
            a.nodeId !== b.nodeId ||
            a.isAbove !== b.isAbove ||
            Math.abs(a.panelScreenW - b.panelScreenW) > 0.5 ||
            Math.abs(a.panelScreenH - b.panelScreenH) > 0.5 ||
            Math.abs(a.dxFromNodeCenter - b.dxFromNodeCenter) > 0.5 ||
            Math.abs(a.anchorGapWorld - b.anchorGapWorld) > 0.5 ||
            Math.abs(a.borderRadius - b.borderRadius) > 0.5
        ) {
            return false;
        }
    }
    return true;
}

export const DenseOverviewLabelCanvas: React.FC = () => {
    const canvasRef = useRef<HTMLCanvasElement | null>(null);

    useLayoutEffect(() => {
        const canvas = canvasRef.current;
        const host = canvas?.parentElement;
        if (!canvas || !host) return undefined;
        const ctx = canvas.getContext('2d');
        if (!ctx) return undefined;

        let dpr = readClampedDpr();
        let viewW = 0;
        let viewH = 0;
        let fontFamily = readFontFamily();
        let hadPainted = false;
        let redrawRaf = 0;
        let promptProbeRaf = 0;
        let promptProbeRetries = 0;
        let lastOccluderRev = -1;
        let promptPanelAnchors: CachedPromptPanelAnchor[] = [];
        let observedPanelElements = new Set<HTMLElement>();

        const spriteCache = new Map<string, LabelSprite>();
        const ellipsisCache = new Map<string, EllipsisSprite>();

        const clearCaches = () => {
            spriteCache.clear();
            ellipsisCache.clear();
        };

        const syncSize = (): boolean => {
            const nextDpr = readClampedDpr();
            const nextW = host.clientWidth;
            const nextH = host.clientHeight;
            if (nextDpr !== dpr) {
                dpr = nextDpr;
                clearCaches();
            }
            if (nextW === viewW && nextH === viewH && canvas.width === Math.max(0, Math.round(nextW * dpr))) {
                return false;
            }
            viewW = nextW;
            viewH = nextH;
            canvas.width = Math.max(0, Math.round(viewW * dpr));
            canvas.height = Math.max(0, Math.round(viewH * dpr));
            canvas.style.width = `${viewW}px`;
            canvas.style.height = `${viewH}px`;
            return true;
        };

        const getEllipsis = (color: string): EllipsisSprite => {
            const key = `${color}|${fontFamily}|${dpr}`;
            let cached = ellipsisCache.get(key);
            if (!cached) {
                cached = buildEllipsisSprite(color, fontFamily, dpr);
                ellipsisCache.set(key, cached);
            }
            return cached;
        };

        const getSprite = (entry: DenseOverviewLabelEntry, color: string): LabelSprite => {
            const gap = entry.isDark ? 4 : 6;
            const key = `${entry.iconKey ?? ''}|${entry.label}|${color}|${gap}|${fontFamily}|${dpr}`;
            let cached = spriteCache.get(key);
            if (cached) {
                // 刷新 LRU 顺序
                spriteCache.delete(key);
                spriteCache.set(key, cached);
                return cached;
            }
            cached = buildLabelSprite(entry.iconKey, entry.label, color, gap, fontFamily, dpr);
            setLru(spriteCache, key, cached, SPRITE_CACHE_MAX);
            return cached;
        };

        const paint = (view: ViewCoords): void => {
            const count = getDenseOverviewLabelCount();
            if (count === 0) {
                if (hadPainted && canvas.width > 0 && canvas.height > 0) {
                    ctx.setTransform(1, 0, 0, 1, 0, 0);
                    ctx.clearRect(0, 0, canvas.width, canvas.height);
                    hadPainted = false;
                }
                return;
            }
            if (viewW <= 0 || viewH <= 0) {
                syncSize();
                if (viewW <= 0 || viewH <= 0) return;
            }

            ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
            ctx.clearRect(0, 0, viewW, viewH);

            const entries = getDenseOverviewLabelsSorted();
            const zoom = Number.isFinite(view.zoom) && view.zoom > 0 ? view.zoom : 1;
            const labelScale = getCanvasNodeLabelScale(zoom);
            const effectiveScale = zoom * labelScale;
            const needsDownscale = effectiveScale < 0.999;
            ctx.imageSmoothingEnabled = needsDownscale;
            if (needsDownscale) ctx.imageSmoothingQuality = 'high';

            for (let i = 0; i < entries.length; i++) {
                const entry = entries[i];
                const pos = getCanvasNodeDragLivePosition(entry.id);
                const worldX = pos ? pos.x : entry.x;
                const worldY = pos ? pos.y : entry.y;
                const placement = computeDenseOverviewLabelPlacement(worldX, worldY, entry.width, view);
                if (placement.maxW <= 1) continue;
                // 先用粗略包围盒快速剔除视口外节点，避免构造离屏纹理
                if (placement.x > viewW + 2 || placement.bottomY < -2 || placement.topY > viewH + 2) continue;
                if (placement.x + placement.maxW < -2) continue;

                const color = getLabelColor(entry);
                const sprite = getSprite(entry, color);
                if (!isDenseOverviewLabelInViewport(placement, sprite.cssWidth, viewW, viewH)) continue;

                const dx = Math.round(placement.x * dpr) / dpr;
                const dy = Math.round(placement.topY * dpr) / dpr;
                const drawH = sprite.cssHeight * effectiveScale;

                if (placement.maxW >= sprite.cssWidth * effectiveScale - 0.1) {
                    ctx.drawImage(sprite.canvas, dx, dy, sprite.cssWidth * effectiveScale, drawH);
                    continue;
                }

                const availUnscaled = placement.maxW / effectiveScale;
                const ellipsis = getEllipsis(color);
                const cutCount = findEllipsisCutIndex(
                    sprite.charRightEdges,
                    ellipsis.cssWidth,
                    availUnscaled,
                );

                if (cutCount > 0) {
                    const cutX = sprite.charRightEdges[cutCount - 1];
                    const srcW = Math.min(sprite.canvas.width, Math.max(1, cutX * dpr));
                    const dstW = srcW / dpr;
                    ctx.drawImage(
                        sprite.canvas,
                        0,
                        0,
                        srcW,
                        sprite.canvas.height,
                        dx,
                        dy,
                        dstW * effectiveScale,
                        drawH,
                    );
                    ctx.drawImage(
                        ellipsis.canvas,
                        dx + dstW * effectiveScale,
                        dy,
                        (ellipsis.canvas.width / dpr) * effectiveScale,
                        drawH,
                    );
                } else if (availUnscaled >= sprite.iconEndX + ellipsis.cssWidth && sprite.iconEndX > 0) {
                    const srcW = Math.min(sprite.canvas.width, sprite.iconEndX * dpr);
                    const dstW = srcW / dpr;
                    ctx.drawImage(
                        sprite.canvas,
                        0,
                        0,
                        srcW,
                        sprite.canvas.height,
                        dx,
                        dy,
                        dstW * effectiveScale,
                        drawH,
                    );
                    ctx.drawImage(
                        ellipsis.canvas,
                        dx + dstW * effectiveScale,
                        dy,
                        (ellipsis.canvas.width / dpr) * effectiveScale,
                        drawH,
                    );
                } else {
                    const clipW = Math.min(sprite.cssWidth, Math.max(0, availUnscaled));
                    if (clipW <= 0) continue;
                    const srcW = Math.min(sprite.canvas.width, clipW * dpr);
                    ctx.drawImage(
                        sprite.canvas,
                        0,
                        0,
                        srcW,
                        sprite.canvas.height,
                        dx,
                        dy,
                        (srcW / dpr) * effectiveScale,
                        drawH,
                    );
                }
            }

            // 挖空完整节点（文本/Agent/表格/单选生图等）和已打开提示词面板的区域，防止远景标签压盖正文与面板
            const occluders = getDenseOverviewOccluders();
            for (let i = 0; i < occluders.length; i++) {
                const occ = occluders[i];
                const pos = getCanvasNodeDragLivePosition(occ.id);
                const ox = (pos ? pos.x : occ.x) * zoom + view.x;
                const oy = (pos ? pos.y : occ.y) * zoom + view.y;
                const ow = occ.width * zoom;
                const oh = occ.height * zoom;
                if (ox + ow < 0 || ox > viewW || oy + oh < 0 || oy > viewH) continue;
                ctx.clearRect(ox, oy, ow, oh);
            }
            // 平移期间 CSS 会隐藏提示词面板（opacity: 0），此时跳过面板挖空避免留出黑块。
            if (promptPanelAnchors.length > 0 && !getCanvasPanning()) {
                ctx.save();
                ctx.globalCompositeOperation = 'destination-out';
                ctx.fillStyle = '#000';
                for (let i = 0; i < promptPanelAnchors.length; i++) {
                    const panel = promptPanelAnchors[i];
                    const occ = getDenseOverviewOccluder(panel.nodeId);
                    const nodeW = occ ? occ.width : panel.fallbackW;
                    const nodeH = occ ? occ.height : panel.fallbackH;
                    const base = occ ?? { x: panel.fallbackX, y: panel.fallbackY };
                    const pos = getCanvasNodeDragLivePosition(panel.nodeId) ?? base;
                    const cutout = computePromptPanelCutoutRect(panel, pos.x, pos.y, nodeW, nodeH, view);
                    if (
                        cutout.left + cutout.width < 0 ||
                        cutout.left > viewW ||
                        cutout.top + cutout.height < 0 ||
                        cutout.top > viewH
                    ) {
                        continue;
                    }
                    ctx.beginPath();
                    traceRoundedRect(
                        ctx,
                        cutout.left,
                        cutout.top,
                        cutout.width,
                        cutout.height,
                        cutout.radius,
                        cutout.radius,
                    );
                    ctx.fill();
                }
                ctx.restore();
            }

            hadPainted = true;
        };

        const schedulePaint = () => {
            if (redrawRaf) return;
            redrawRaf = requestAnimationFrame(() => {
                redrawRaf = 0;
                paint(getLatestCanvasView());
            });
        };

        let panelResizeObserver: ResizeObserver | null = null;
        const onPanelAnimationOrTransitionEnd = () => {
            schedulePromptProbe(false);
        };

        const syncPanelObservers = (hosts: readonly HTMLElement[]) => {
            const nextSet = new Set<HTMLElement>();
            for (let i = 0; i < hosts.length; i++) {
                const h = hosts[i];
                nextSet.add(h);
                if (h.firstElementChild instanceof HTMLElement) {
                    nextSet.add(h.firstElementChild);
                }
            }
            observedPanelElements.forEach((el) => {
                if (!nextSet.has(el)) {
                    panelResizeObserver?.unobserve(el);
                    el.removeEventListener('animationend', onPanelAnimationOrTransitionEnd);
                    el.removeEventListener('transitionend', onPanelAnimationOrTransitionEnd);
                }
            });
            nextSet.forEach((el) => {
                if (!observedPanelElements.has(el)) {
                    panelResizeObserver?.observe(el);
                    el.addEventListener('animationend', onPanelAnimationOrTransitionEnd);
                    el.addEventListener('transitionend', onPanelAnimationOrTransitionEnd);
                }
            });
            observedPanelElements = nextSet;
        };

        const schedulePromptProbe = (resetRetries = false) => {
            if (resetRetries) promptProbeRetries = 0;
            if (promptProbeRaf || getCanvasPanning()) return;
            promptProbeRaf = requestAnimationFrame(() => {
                promptProbeRaf = 0;
                if (getCanvasPanning()) return;
                const shouldInspect =
                    getDenseOverviewLabelCount() > 0 &&
                    (getDenseOverviewOccluders().length > 0 ||
                        getDenseOverviewPanelHosts().size > 0 ||
                        getOpenGenPromptPanelNodeIds().size > 0);
                const captured = shouldInspect
                    ? capturePromptPanelAnchors(canvas, getLatestCanvasView())
                    : { anchors: [], hosts: [] };
                syncPanelObservers(captured.hosts);
                const changed = !promptPanelAnchorsEqual(promptPanelAnchors, captured.anchors);
                promptPanelAnchors = captured.anchors;
                if (changed) schedulePaint();

                // 打开提示词时（含轻壳异步懒加载完整节点），若面板宿主尚未挂入 DOM，做有界 rAF 重试。
                const expectedCount = Math.max(
                    getDenseOverviewPanelHosts().size,
                    getOpenGenPromptPanelNodeIds().size,
                );
                if (
                    shouldInspect &&
                    expectedCount > captured.anchors.length &&
                    promptProbeRetries < 24
                ) {
                    promptProbeRetries += 1;
                    schedulePromptProbe(false);
                } else {
                    promptProbeRetries = 0;
                }
            });
        };

        panelResizeObserver =
            typeof ResizeObserver === 'function'
                ? new ResizeObserver(() => {
                      schedulePromptProbe(false);
                  })
                : null;

        syncSize();
        paint(getLatestCanvasView());
        schedulePromptProbe(true);

        const resizeObserver =
            typeof ResizeObserver === 'function'
                ? new ResizeObserver(() => {
                      if (syncSize()) paint(getLatestCanvasView());
                  })
                : null;
        resizeObserver?.observe(host);

        const themeObserver =
            typeof MutationObserver === 'function'
                ? new MutationObserver(() => {
                      const nextFont = readFontFamily();
                      if (nextFont !== fontFamily) {
                          fontFamily = nextFont;
                          clearCaches();
                      }
                      schedulePaint();
                  })
                : null;
        themeObserver?.observe(document.documentElement, {
            attributes: true,
            attributeFilter: ['class', 'data-theme', 'data-studio-preset'],
        });

        registerDenseLabelsScreenFollow((nextView) => {
            paint(nextView);
        });

        const offLabels = subscribeDenseOverviewLabels(() => {
            const rev = getDenseOverviewOccluderRevision();
            if (rev !== lastOccluderRev) {
                lastOccluderRev = rev;
                schedulePromptProbe(true);
            }
            schedulePaint();
        });
        const offPanelHosts = subscribeDenseOverviewPanelHosts(() => {
            schedulePromptProbe(true);
        });
        const offOpenPanels = subscribeOpenGenPromptPanels(() => {
            schedulePromptProbe(true);
        });
        const offDrag = subscribeCanvasNodeDragLive(schedulePaint);
        const offPan = subscribeCanvasPanning(() => {
            schedulePaint();
            if (!getCanvasPanning()) schedulePromptProbe(false);
        });
        const offView = subscribeCanvasView((nextView) => {
            paint(nextView);
            schedulePromptProbe(true);
        });

        return () => {
            registerDenseLabelsScreenFollow(null);
            offLabels();
            offPanelHosts();
            offOpenPanels();
            offDrag();
            offPan();
            offView();
            observedPanelElements.forEach((el) => {
                el.removeEventListener('animationend', onPanelAnimationOrTransitionEnd);
                el.removeEventListener('transitionend', onPanelAnimationOrTransitionEnd);
            });
            observedPanelElements.clear();
            panelResizeObserver?.disconnect();
            resizeObserver?.disconnect();
            themeObserver?.disconnect();
            if (redrawRaf) cancelAnimationFrame(redrawRaf);
            if (promptProbeRaf) cancelAnimationFrame(promptProbeRaf);
        };
    }, []);

    return (
        <canvas
            ref={canvasRef}
            data-dense-overview-labels-canvas=""
            className="pointer-events-none absolute inset-0 block"
            aria-hidden="true"
        />
    );
};
