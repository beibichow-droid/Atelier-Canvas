import React, { useState, useCallback, useRef, useEffect, useLayoutEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { ArrowUp, ChevronDown, Loader2, MessageSquare, MessageSquareText, Move, RotateCcw, RotateCw, Undo2, X } from 'lucide-react';
import type { ApiConfig } from '../../config/api.types';
import type {
    MoveObjectPoint01,
    MoveObjectRectPx,
    MoveObjectShape,
} from '../../types/moveObject';
import type { CanvasNode } from '../../types';
import {
    clampRectToImage,
    defaultMoveObjectRects,
    parseMoveObjectDataFromLlm,
    buildMoveObjectDataWithoutLlm,
    lassoPoints01ToRectPx,
    simplifyLassoPoints01,
    type MoveObjectDataV1,
    rectPxTo01,
    rect01ToPx,
    isValidMoveObjectRect01,
    computeContainedDestRectPx,
} from '../../types/moveObject';
import { useDropdownScrollToSelected } from '../../hooks/useDropdownScrollToSelected';
import { DROPDOWN_OPTION_SELECTED_ATTR } from '../../utils/dropdownScrollToSelected';
import { apiConfigManager } from '../../config';
import { ModelBrandLogo } from '../UI/ModelBrandLogo';
import { PlatformGroupPicker } from '../UI/PlatformGroupPicker';
import { PLATFORM_GROUP_AUTO } from '../../utils/platformGroupTokens';
import { useShowGatewayKeyPicker } from '../../hooks/usePlatformGroupTokens';
import { getModelSettings } from '../../utils/modelSettingsMemory';
import { resolveNodeApiKey } from '../../utils/nodeApiKeyResolver';
import { getModelProviderDisplayLabel } from '../../config/api.constants';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


interface MoveObjectPanelProps {
    imageContent: string;
    imageMimeType: string;
    naturalWidth: number;
    naturalHeight: number;
    isDark: boolean;
    apiConfigs: ApiConfig[];
    globalApiKey: string;
    platformGroup?: string;
    onPlatformGroupChange?: (group: string) => void;
    /** 画布世界层 Portal；传入后使用与智能扩图一致的沉浸式画布工作区 */
    canvasPortalEl?: HTMLElement | null;
    view?: { x: number; y: number; zoom: number };
    /** 编辑层锚定到原节点，不创建独立的中央预览区 */
    sourceNode?: CanvasNode;
    onClose: () => void;
    /** 落盘到 input-image.settings.moveObjectData，并交由父级派发会话事件 */
    onConfirmed: (jsonString: string, data: MoveObjectDataV1) => void;
    /** 从节点恢复草稿（可选） */
    initialJson?: string;
}

type EditBox = 'source' | 'target';

function toDataUrl(mimeType: string, base64OrUrl: string): string {
    const s = String(base64OrUrl || '').trim();
    if (!s) return s;
    if (s.startsWith('data:')) return s;
    // 已是可加载 URL（含本地缓存 convertFileSrc / asset.localhost），禁止再套 data:base64 前缀
    if (/^(https?:|blob:|local-asset:)/i.test(s)) return s;
    return `data:${mimeType || 'image/png'};base64,${s}`;
}

function isLoopbackHttpUrl(url: string): boolean {
    try {
        const host = new URL(url).hostname.toLowerCase();
        return (
            host === 'localhost' ||
            host === '127.0.0.1' ||
            host === '[::1]' ||
            host === '::1' ||
            host.endsWith('.localhost')
        );
    } catch {
        return false;
    }
}

function blobToDataUrl(blob: Blob): Promise<string> {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onloadend = () => {
            const r = reader.result;
            if (typeof r === 'string' && r.startsWith('data:')) resolve(r);
            else reject(new Error('无法转换为 data URL'));
        };
        reader.onerror = () => reject(new Error('读取图片数据失败'));
        reader.readAsDataURL(blob);
    });
}

/** 本地大图转 Chat/标注用 data URL：先压到 maxDim，避免整图 base64 顶满 JS 堆 */
async function blobToDownscaledDataUrl(blob: Blob, maxDim = 1280): Promise<string> {
    let bitmap: ImageBitmap | null = null;
    try {
        bitmap = await createImageBitmap(blob);
        const w = bitmap.width || 1;
        const h = bitmap.height || 1;
        const scale = Math.min(1, maxDim / Math.max(w, h));
        const outW = Math.max(1, Math.round(w * scale));
        const outH = Math.max(1, Math.round(h * scale));
        const canvas = document.createElement('canvas');
        canvas.width = outW;
        canvas.height = outH;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) throw new Error('Canvas context 为空');
        ctx.drawImage(bitmap, 0, 0, outW, outH);
        bitmap.close();
        bitmap = null;
        const mime =
            blob.type && blob.type.startsWith('image/') && blob.type !== 'image/svg+xml'
                ? blob.type
                : 'image/jpeg';
        const quality = mime === 'image/jpeg' || mime === 'image/webp' ? 0.85 : undefined;
        const dataUrl = canvas.toDataURL(mime, quality);
        canvas.width = 0;
        canvas.height = 0;
        return dataUrl;
    } finally {
        if (bitmap) {
            try {
                bitmap.close();
            } catch {
                /* ignore */
            }
        }
    }
}

/** 把远程/跨域图转成可安全 drawImage + toDataURL 的同源源（blob/data），避免 tainted canvas */
async function resolveDrawableImageSrc(src: string): Promise<{ src: string; revoke?: () => void }> {
    const input = String(src || '').trim();
    if (!input) throw new Error('生成标注图失败：图片内容为空');
    if (input.startsWith('data:') || input.startsWith('blob:')) {
        return { src: input };
    }

    if (/^https?:\/\//i.test(input)) {
        let blob: Blob | null = null;
        if (isLoopbackHttpUrl(input)) {
            const response = await fetch(input, { cache: 'no-store' });
            if (!response.ok) throw new Error(`读取本地图片失败: HTTP ${response.status}`);
            blob = await response.blob();
        } else {
            try {
                const { downloadWithFallback } = await import('../../utils/tauriDownloader');
                blob = await downloadWithFallback(input, 120000);
            } catch {
                try {
                    const response = await fetch(input, { mode: 'cors', credentials: 'omit', cache: 'no-store' });
                    if (response.ok) blob = await response.blob();
                } catch {
                    blob = null;
                }
            }
        }
        if (!blob?.size) {
            throw new Error('生成标注图失败：无法下载图片（可能受 CORS 限制）');
        }
        const objectUrl = URL.createObjectURL(blob);
        return { src: objectUrl, revoke: () => URL.revokeObjectURL(objectUrl) };
    }

    return { src: input };
}

async function createAnnotatedImageBase64(args: {
    originalDataUrl: string;
    naturalWidth: number;
    naturalHeight: number;
    source: MoveObjectRectPx;
    target: MoveObjectRectPx;
    shape?: MoveObjectShape;
    lassoPoints01?: MoveObjectPoint01[];
}): Promise<{ mime: string; base64: string }> {
    const { originalDataUrl, naturalWidth, naturalHeight, source, target, shape, lassoPoints01 } = args;
    const drawable = await resolveDrawableImageSrc(originalDataUrl);
    const img = new Image();
    img.decoding = 'async';
    // blob:/data: 不需要；若仍是 http(s) 兜底则尽量声明 CORS
    if (/^https?:\/\//i.test(drawable.src)) {
        img.crossOrigin = 'anonymous';
    }
    try {
        img.src = drawable.src;
        await new Promise<void>((resolve, reject) => {
            img.onload = () => resolve();
            img.onerror = () => reject(new Error('生成标注图失败：图片加载失败'));
        });

        // 控制输出尺寸，避免把超大图完整塞给 Chat
        const maxDim = 1280;
        const scale = Math.min(1, maxDim / Math.max(naturalWidth, naturalHeight));
        const outW = Math.max(1, Math.round(naturalWidth * scale));
        const outH = Math.max(1, Math.round(naturalHeight * scale));
        const canvas = document.createElement('canvas');
        canvas.width = outW;
        canvas.height = outH;
        const ctx = canvas.getContext('2d');
        if (!ctx) throw new Error('生成标注图失败：Canvas context 为空');

        ctx.drawImage(img, 0, 0, outW, outH);

        const drawRect = (r: MoveObjectRectPx, style: { stroke: string; dash?: number[]; label: string }) => {
            const rx = (r.x / naturalWidth) * outW;
            const ry = (r.y / naturalHeight) * outH;
            const rw = (r.w / naturalWidth) * outW;
            const rh = (r.h / naturalHeight) * outH;

            ctx.save();
            ctx.lineWidth = Math.max(2, Math.round(3 * scale));
            ctx.strokeStyle = style.stroke;
            if (style.dash) ctx.setLineDash(style.dash.map((d) => Math.max(2, Math.round(d * scale))));
            ctx.strokeRect(rx, ry, rw, rh);
            ctx.setLineDash([]);

            // label
            const pad = Math.max(4, Math.round(6 * scale));
            const fontSize = Math.max(12, Math.round(18 * scale));
            ctx.font = `700 ${fontSize}px system-ui, -apple-system, Segoe UI, Roboto, sans-serif`;
            const text = style.label;
            const tw = ctx.measureText(text).width;
            const lh = fontSize + Math.max(6, Math.round(8 * scale));
            const bx = Math.max(0, Math.min(outW - (tw + pad * 2), rx));
            const by = Math.max(0, Math.min(outH - lh, ry - lh - pad));
            ctx.fillStyle = 'rgba(0,0,0,0.58)';
            ctx.fillRect(bx, by, tw + pad * 2, lh);
            ctx.fillStyle = '#ffffff';
            ctx.fillText(text, bx + pad, by + fontSize + Math.max(2, Math.round(2 * scale)));
            ctx.restore();
        };

        if (shape === 'lasso' && lassoPoints01 && lassoPoints01.length >= 3) {
            ctx.save();
            ctx.lineWidth = Math.max(2, Math.round(3 * scale));
            ctx.strokeStyle = '#60a5fa';
            ctx.fillStyle = 'rgba(96,165,250,0.14)';
            ctx.setLineDash([Math.max(2, Math.round(10 * scale)), Math.max(2, Math.round(8 * scale))]);
            ctx.beginPath();
            lassoPoints01.forEach((point, index) => {
                const px = point.x * outW;
                const py = point.y * outH;
                if (index === 0) ctx.moveTo(px, py);
                else ctx.lineTo(px, py);
            });
            ctx.closePath();
            ctx.fill();
            ctx.stroke();
            ctx.restore();
        } else {
            drawRect(source, { stroke: '#60a5fa', dash: [10, 8], label: '源' });
        }
        // 允许 source-only 的分析阶段复用：若 target 与 source 相同就不画第二个框
        if (!(target.x === source.x && target.y === source.y && target.w === source.w && target.h === source.h)) {
            drawRect(target, { stroke: '#f59e0b', label: '目标' });
        }

        const mime = 'image/jpeg';
        let dataUrl: string;
        try {
            dataUrl = canvas.toDataURL(mime, 0.88);
        } catch (error) {
            throw new Error(
                error instanceof Error && /tainted|SecurityError/i.test(error.message)
                    ? '生成标注图失败：跨域图片无法导出，请重试或改用本地缓存图'
                    : error instanceof Error
                      ? error.message
                      : '生成标注图失败：导出失败',
            );
        }
        const base64 = dataUrl.split(',')[1] || '';
        if (!base64) throw new Error('生成标注图失败：导出 base64 为空');
        return { mime, base64 };
    } finally {
        drawable.revoke?.();
    }
}

function layoutImageInContainer(
    containerW: number,
    containerH: number,
    iw: number,
    ih: number
): { left: number; top: number; width: number; height: number } {
    if (containerW <= 0 || containerH <= 0 || iw <= 0 || ih <= 0) {
        return { left: 0, top: 0, width: 0, height: 0 };
    }
    const ar = iw / ih;
    let dw: number;
    let dh: number;
    if (containerW / containerH > ar) {
        dh = containerH;
        dw = dh * ar;
    } else {
        dw = containerW;
        dh = dw / ar;
    }
    return {
        left: (containerW - dw) / 2,
        top: (containerH - dh) / 2,
        width: dw,
        height: dh,
    };
}

/** 使用完整可用矩形作为编辑舞台，原图再在舞台内 contain，形成与智能扩图一致的沉浸式工作区。 */
function computePreviewPixelSize(containerW: number, containerH: number, Wn: number, Hn: number): { w: number; h: number } {
    if (containerW < 8 || containerH < 8 || Wn < 2 || Hn < 2) return { w: 0, h: 0 };
    return {
        w: Math.max(2, Math.floor(containerW)),
        h: Math.max(2, Math.floor(containerH)),
    };
}

function naturalFromClient(
    clientX: number,
    clientY: number,
    wrapRect: DOMRect,
    layout: { left: number; top: number; width: number; height: number },
    Wn: number,
    Hn: number
): { x: number; y: number } {
    const lx = clientX - wrapRect.left - layout.left;
    const ly = clientY - wrapRect.top - layout.top;
    const u = layout.width > 0 ? lx / layout.width : 0;
    const v = layout.height > 0 ? ly / layout.height : 0;
    return {
        // 不在这里 clamp，避免拖拽时鼠标稍微离开图片可视区域就“卡住”。
        // 最终边界由 clampRectToImage 统一收敛即可。
        x: u * Wn,
        y: v * Hn,
    };
}

function clampRectToUiBounds(
    r: MoveObjectRectPx,
    Wn: number,
    Hn: number,
    layout: { left: number; top: number; width: number; height: number },
    containerW: number,
    containerH: number
): MoveObjectRectPx {
    // 允许框在“预览容器”范围内移动（包含 object-contain 的留白），避免出现“左边拖不到”的体感
    if (layout.width <= 0 || layout.height <= 0 || containerW <= 0 || containerH <= 0) {
        return clampRectToImage(r, Wn, Hn);
    }
    const padLeft = Math.max(0, layout.left);
    const padTop = Math.max(0, layout.top);
    const padRight = Math.max(0, containerW - (layout.left + layout.width));
    const padBottom = Math.max(0, containerH - (layout.top + layout.height));

    // 把容器留白换算到“原图像素坐标系”里（负坐标表示落在左/上留白区）
    const padLeftNat = (padLeft / layout.width) * Wn;
    const padRightNat = (padRight / layout.width) * Wn;
    const padTopNat = (padTop / layout.height) * Hn;
    const padBottomNat = (padBottom / layout.height) * Hn;

    const availW = Wn + padLeftNat + padRightNat;
    const availH = Hn + padTopNat + padBottomNat;
    // 如果尺寸超出容器可用范围，先收敛尺寸，避免出现 max < min 造成“弹飞/跳变”
    let w = Math.max(8, Math.round(r.w));
    let h = Math.max(8, Math.round(r.h));
    if (Number.isFinite(availW)) w = Math.min(w, Math.max(8, Math.floor(availW)));
    if (Number.isFinite(availH)) h = Math.min(h, Math.max(8, Math.floor(availH)));

    const minX = -padLeftNat;
    const maxX = Wn + padRightNat - w;
    const minY = -padTopNat;
    const maxY = Hn + padBottomNat - h;

    const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
    return {
        ...r,
        w,
        h,
        x: Math.round(clamp(r.x, minX, maxX)),
        y: Math.round(clamp(r.y, minY, maxY)),
    };
}

/** 预览区几何中心（含 object-contain 留白）对应到原图像素坐标 */
function naturalPointAtPreviewCenter(
    containerW: number,
    containerH: number,
    layout: { left: number; top: number; width: number; height: number },
    Wn: number,
    Hn: number
): { x: number; y: number } {
    if (containerW <= 0 || containerH <= 0 || layout.width <= 0 || layout.height <= 0) {
        return { x: Wn / 2, y: Hn / 2 };
    }
    const cx = containerW / 2;
    const cy = containerH / 2;
    const lx = cx - layout.left;
    const ly = cy - layout.top;
    const u = lx / layout.width;
    const v = ly / layout.height;
    return { x: u * Wn, y: v * Hn };
}

/**
 * 分析完成后：把目标框放在「当前预览画面」中心（侧栏内所见区域），避免沿用默认 rect 漂到一角。
 */
function targetRectCenteredInPreview(
    Wn: number,
    Hn: number,
    sourceRect: MoveObjectRectPx,
    containerW: number,
    containerH: number
): MoveObjectRectPx {
    const lay = layoutImageInContainer(containerW, containerH, Wn, Hn);
    let pt = naturalPointAtPreviewCenter(containerW, containerH, lay, Wn, Hn);
    // 与文字编辑一致：框坐标始终定义在「原图像素」内；预览中心若落在 letterbox，则投影到图内最近点
    pt = { x: Math.max(0, Math.min(Wn, pt.x)), y: Math.max(0, Math.min(Hn, pt.y)) };
    const tw = Math.max(
        8,
        Math.round(Math.min(Wn * 0.34, Math.max(sourceRect.w, Math.round(Wn * 0.12))))
    );
    const th = Math.max(
        8,
        Math.round(Math.min(Hn * 0.34, Math.max(sourceRect.h, Math.round(Hn * 0.12))))
    );
    const x = Math.round(pt.x - tw / 2);
    const y = Math.round(pt.y - th / 2);
    return clampRectToImage({ x, y, w: tw, h: th }, Wn, Hn);
}

const SELECT_MODE_KEY = 'jianyiban:move-object:select-mode';

function readSelectMode(): MoveObjectShape {
    try {
        const mode = localStorage.getItem(SELECT_MODE_KEY);
        return mode === 'lasso' ? 'lasso' : 'rect';
    } catch {
        return 'rect';
    }
}

function writeSelectMode(mode: MoveObjectShape) {
    try {
        localStorage.setItem(SELECT_MODE_KEY, mode);
    } catch {
        /* ignore */
    }
}

function polygonCentroid(points: Array<{ x: number; y: number }>): { x: number; y: number } | null {
    if (points.length < 3) return null;
    let area = 0;
    let cx = 0;
    let cy = 0;
    for (let i = 0; i < points.length; i += 1) {
        const p = points[i];
        const q = points[(i + 1) % points.length];
        const cross = p.x * q.y - q.x * p.y;
        area += cross;
        cx += (p.x + q.x) * cross;
        cy += (p.y + q.y) * cross;
    }
    area *= 0.5;
    if (Math.abs(area) < 1e-6) return null;
    return { x: cx / (6 * area), y: cy / (6 * area) };
}

function normalizeDeg(deg: number): number {
    const wrapped = ((deg + 180) % 360 + 360) % 360 - 180;
    return Math.round(wrapped * 10) / 10;
}

function rectCornersPx(rect: MoveObjectRectPx, rotationDeg = 0): Array<{ x: number; y: number }> {
    const cx = rect.x + rect.w / 2;
    const cy = rect.y + rect.h / 2;
    const pts = [
        { x: rect.x, y: rect.y },
        { x: rect.x + rect.w, y: rect.y },
        { x: rect.x + rect.w, y: rect.y + rect.h },
        { x: rect.x, y: rect.y + rect.h },
    ];
    if (!rotationDeg) return pts;
    const rad = (rotationDeg * Math.PI) / 180;
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);
    return pts.map((p) => ({
        x: cx + (p.x - cx) * cos - (p.y - cy) * sin,
        y: cy + (p.x - cx) * sin + (p.y - cy) * cos,
    }));
}

async function cropSubjectThumbnail(args: {
    src: string;
    rect: MoveObjectRectPx;
    naturalWidth: number;
    naturalHeight: number;
    maxDim?: number;
}): Promise<string | null> {
    const { src, rect, naturalWidth, naturalHeight, maxDim = 64 } = args;
    if (rect.w < 2 || rect.h < 2) return null;
    const drawable = await resolveDrawableImageSrc(src);
    const img = new Image();
    img.decoding = 'async';
    if (/^https?:\/\//i.test(drawable.src)) img.crossOrigin = 'anonymous';
    try {
        img.src = drawable.src;
        await new Promise<void>((resolve, reject) => {
            img.onload = () => resolve();
            img.onerror = () => reject(new Error('thumbnail load failed'));
        });
        const sx = Math.max(0, Math.min(naturalWidth - 1, rect.x));
        const sy = Math.max(0, Math.min(naturalHeight - 1, rect.y));
        const sw = Math.max(1, Math.min(naturalWidth - sx, rect.w));
        const sh = Math.max(1, Math.min(naturalHeight - sy, rect.h));
        const scale = Math.min(1, maxDim / Math.max(sw, sh));
        const outW = Math.max(1, Math.round(sw * scale));
        const outH = Math.max(1, Math.round(sh * scale));
        const canvas = document.createElement('canvas');
        canvas.width = outW;
        canvas.height = outH;
        const ctx = canvas.getContext('2d');
        if (!ctx) return null;
        ctx.drawImage(img, sx, sy, sw, sh, 0, 0, outW, outH);
        return canvas.toDataURL('image/jpeg', 0.82);
    } catch {
        return null;
    } finally {
        drawable.revoke?.();
    }
}

type MovePhase = 'drawing' | 'editing';

type MoveSnapshot = {
    phase: MovePhase;
    hasDrawnSource: boolean;
    sourceRect: MoveObjectRectPx;
    targetRect: MoveObjectRectPx;
    selectionShape: MoveObjectShape;
    lassoPoints01: MoveObjectPoint01[];
    subjectLabel: string;
    targetRotation: number;
};

const BOX_HANDLES = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'] as const;

export const MoveObjectPanel: React.FC<MoveObjectPanelProps> = ({
    imageContent,
    imageMimeType,
    naturalWidth,
    naturalHeight,
    isDark,
    apiConfigs = [],
    globalApiKey = '',
    platformGroup: platformGroupProp = '',
    onPlatformGroupChange,
    canvasPortalEl,
    view,
    sourceNode,
    onClose,
    onConfirmed,
    initialJson,
}) => {
    useUiLanguage();
    const Wn = Math.max(1, naturalWidth);
    const Hn = Math.max(1, naturalHeight);

    const defaults = useMemo(() => defaultMoveObjectRects(Wn, Hn), [Wn, Hn]);

    const [sourceRect, setSourceRect] = useState<MoveObjectRectPx>(defaults.source);
    const [targetRect, setTargetRect] = useState<MoveObjectRectPx>(defaults.target);
    const [selectionShape, setSelectionShape] = useState<MoveObjectShape>(readSelectMode);
    const [lassoPoints01, setLassoPoints01] = useState<MoveObjectPoint01[]>([]);
    const [activeBox, setActiveBox] = useState<EditBox>('source');
    const [phase, setPhase] = useState<MovePhase>('drawing');
    const [hasDrawnSource, setHasDrawnSource] = useState(false);
    const [isDrawingSelection, setIsDrawingSelection] = useState(false);
    const [subjectLabel, setSubjectLabel] = useState<string>('');
    const [thumbnailUrl, setThumbnailUrl] = useState<string | null>(null);
    const [targetRotation, setTargetRotation] = useState(0);
    const [userHint, setUserHint] = useState('');
    const [isWorking, setIsWorking] = useState(false);
    const [progress, setProgress] = useState('');
    const [undoCount, setUndoCount] = useState(0);

    const chatModels = useMemo(() => apiConfigs.filter((c) => c.type === 'Chat'), [apiConfigs]);
    const [selectedLLMModel, setSelectedLLMModel] = useState(() => chatModels[0]?.id || '');
    const [platformGroup, setPlatformGroup] = useState(platformGroupProp || PLATFORM_GROUP_AUTO);
    const [chatModelDropdownOpen, setChatModelDropdownOpen] = useState(false);
    const globalBaseUrl = apiConfigManager.getGlobalBaseUrl();
    const selectedChatConfig = useMemo(
        () => chatModels.find((c) => c.id === selectedLLMModel),
        [chatModels, selectedLLMModel],
    );
    const showMoveObjectPlatformGroupPicker = useShowGatewayKeyPicker(selectedChatConfig, globalBaseUrl);
    const chatModelDropdownRef = useRef<HTMLDivElement>(null);
    const chatModelDropdownMenuRef = useDropdownScrollToSelected(chatModelDropdownOpen, selectedLLMModel);
    const [isHintOpen, setIsHintOpen] = useState(false);

    const wrapRef = useRef<HTMLDivElement>(null);
    const outerMeasureRef = useRef<HTMLDivElement>(null);
    /** 预览舞台像素尺寸（整图 contain），由外层测量区 ResizeObserver 计算，避免 CSS aspect-ratio 在窄侧栏裁切左右 */
    const [previewPx, setPreviewPx] = useState({ w: 0, h: 0 });
    const layout = useMemo(
        () => layoutImageInContainer(previewPx.w, previewPx.h, Wn, Hn),
        [previewPx.w, previewPx.h, Wn, Hn]
    );
    const layoutRef = useRef(layout);
    useEffect(() => {
        layoutRef.current = layout;
    }, [layout]);

    // 与文字编辑一致：等 naturalWidth/Height 就绪后再恢复状态；优先用 rect01 避免 px 与图尺寸短暂不一致时被夹坏
    useEffect(() => {
        if (naturalWidth < 2 || naturalHeight < 2) return;

        if (!initialJson?.trim()) {
            const d = defaultMoveObjectRects(Wn, Hn);
            setSourceRect(d.source);
            setTargetRect(d.target);
            setSelectionShape(readSelectMode());
            setLassoPoints01([]);
            setPhase('drawing');
            setHasDrawnSource(false);
            setSubjectLabel('');
            setThumbnailUrl(null);
            setTargetRotation(0);
            return;
        }

        try {
            const d = JSON.parse(initialJson) as MoveObjectDataV1;
            const restoredLassoPoints =
                d?.source?.shape === 'lasso' && Array.isArray(d.source.lassoPoints01)
                    ? simplifyLassoPoints01(d.source.lassoPoints01, 0.0005)
                    : [];
            setSelectionShape(restoredLassoPoints.length >= 3 ? 'lasso' : 'rect');
            setLassoPoints01(restoredLassoPoints.length >= 3 ? restoredLassoPoints : []);
            if (d?.source?.rect01 && isValidMoveObjectRect01(d.source.rect01)) {
                setSourceRect(rect01ToPx(d.source.rect01, Wn, Hn));
            } else if (d?.source?.rect) {
                setSourceRect(clampRectToImage(d.source.rect, Wn, Hn));
            }
            if (d?.target?.rect01 && isValidMoveObjectRect01(d.target.rect01)) {
                setTargetRect(rect01ToPx(d.target.rect01, Wn, Hn));
            } else if (d?.target?.rect) {
                setTargetRect(clampRectToImage(d.target.rect, Wn, Hn));
            }
            if (d?.subject?.label && typeof d.subject.label === 'string') {
                setSubjectLabel(d.subject.label);
            }
            const confirmed = d?.status === 'confirmed';
            setPhase(confirmed ? 'editing' : 'drawing');
            setHasDrawnSource(true);
            setTargetRotation(0);
            if (typeof d?.prompts?.instruction === 'string' && d.prompts.instruction.includes('用户补充')) {
                const m = d.prompts.instruction.match(/用户补充：(.+)/);
                if (m?.[1]) setUserHint(m[1].trim());
            }
        } catch {
            /* ignore */
        }
    }, [initialJson, naturalWidth, naturalHeight, Wn, Hn]);

    const applyPreviewSize = useCallback(() => {
        const el = outerMeasureRef.current;
        if (!el || Wn < 2 || Hn < 2) return;
        // clientWidth/clientHeight 不包含 canvas-world 的 zoom，避免 Portal 模式下尺寸被重复缩放。
        const cw = Math.max(0, el.clientWidth);
        const ch = Math.max(0, el.clientHeight);
        const next = computePreviewPixelSize(cw, ch, Wn, Hn);
        setPreviewPx((prev) => (prev.w === next.w && prev.h === next.h ? prev : next));
    }, [Wn, Hn]);

    useLayoutEffect(() => {
        const el = outerMeasureRef.current;
        if (!el || Wn < 2 || Hn < 2) return;
        applyPreviewSize();
        const ro = new ResizeObserver(() => applyPreviewSize());
        ro.observe(el);
        window.addEventListener('resize', applyPreviewSize);
        return () => {
            ro.disconnect();
            window.removeEventListener('resize', applyPreviewSize);
        };
    }, [Wn, Hn, applyPreviewSize]);

    const useCanvasPortal = Boolean(canvasPortalEl && view && sourceNode);
    const canvasZoom = view?.zoom && view.zoom > 0 ? view.zoom : 1;
    const [viewportSize, setViewportSize] = useState(() => ({
        w: typeof window === 'undefined' ? 1280 : window.innerWidth,
        h: typeof window === 'undefined' ? 800 : window.innerHeight,
    }));

    useLayoutEffect(() => {
        const target = useCanvasPortal ? canvasPortalEl : document.documentElement;
        if (!target) return;
        const updateViewportSize = () => {
            const w = useCanvasPortal ? target.clientWidth : window.innerWidth;
            const h = useCanvasPortal ? target.clientHeight : window.innerHeight;
            setViewportSize((prev) =>
                prev.w === w && prev.h === h ? prev : { w: Math.max(1, w), h: Math.max(1, h) },
            );
        };
        updateViewportSize();
        const observer = new ResizeObserver(updateViewportSize);
        observer.observe(target);
        window.addEventListener('resize', updateViewportSize);
        return () => {
            observer.disconnect();
            window.removeEventListener('resize', updateViewportSize);
        };
    }, [canvasPortalEl, useCanvasPortal]);

    useEffect(() => {
        setPlatformGroup(platformGroupProp || PLATFORM_GROUP_AUTO);
    }, [platformGroupProp]);

    useEffect(() => {
        if (chatModels.length > 0 && !selectedLLMModel) {
            const nextId = chatModels[0].id;
            setSelectedLLMModel(nextId);
            const mem = getModelSettings(nextId);
            const nextGroup = mem?.platformGroup || PLATFORM_GROUP_AUTO;
            setPlatformGroup(nextGroup);
            onPlatformGroupChange?.(nextGroup);
        }
    }, [chatModels, selectedLLMModel, onPlatformGroupChange]);

    useEffect(() => {
        if (!chatModelDropdownOpen) return;
        const onDoc = (e: MouseEvent) => {
            if (chatModelDropdownRef.current && !chatModelDropdownRef.current.contains(e.target as Node)) {
                setChatModelDropdownOpen(false);
            }
        };
        document.addEventListener('mousedown', onDoc);
        return () => document.removeEventListener('mousedown', onDoc);
    }, [chatModelDropdownOpen]);

    useEffect(() => {
        const onKeyDown = (event: KeyboardEvent) => {
            if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'z') {
                event.preventDefault();
                handleUndoRef.current();
                return;
            }
            if (event.key !== 'Escape') return;
            event.preventDefault();
            onClose();
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, [onClose]);

    /**
     * 得到可供 Canvas / Chat 使用的 data URL（或公网 https）。
     * 本地缓存 convertFileSrc（http://asset.localhost/...）必须先转 data，禁止裸 URL 被当成 base64。
     */
    const getImageDataUrl = useCallback(async (): Promise<string> => {
        const source = String(imageContent || '').trim();
        if (!source) throw new Error('图片内容为空');
        if (source.startsWith('data:')) return source;

        if (/^https?:\/\//i.test(source)) {
            if (isLoopbackHttpUrl(source)) {
                try {
                    const response = await fetch(source, { cache: 'no-store' });
                    if (!response.ok) throw new Error(`HTTP ${response.status}`);
                    const blob = await response.blob();
                    if (!blob.size) throw new Error('本地图片内容为空');
                    // 本地缓存 asset.localhost：压到 1280 再进堆，避免整图 data URL 尖峰
                    return await blobToDownscaledDataUrl(blob, 1280);
                } catch (error) {
                    throw new Error(
                        `读取本地图片失败: ${error instanceof Error ? error.message : error}`,
                    );
                }
            }
            // 公网 OSS：原图可透传给 Chat；标注图会在 createAnnotatedImageBase64 内先下载再绘制
            return source;
        }

        if (source.startsWith('blob:')) {
            try {
                const response = await fetch(source);
                const blob = await response.blob();
                return await blobToDownscaledDataUrl(blob, 1280);
            } catch (error) {
                throw new Error(
                    `读取 blob URL 失败: ${error instanceof Error ? error.message : error}`,
                );
            }
        }

        return toDataUrl(imageMimeType || 'image/png', source);
    }, [imageContent, imageMimeType]);

    const sourceRectRef = useRef(sourceRect);
    const targetRectRef = useRef(targetRect);
    const lassoPointsRef = useRef(lassoPoints01);
    sourceRectRef.current = sourceRect;
    targetRectRef.current = targetRect;
    lassoPointsRef.current = lassoPoints01;

    const liveRef = useRef({
        phase,
        hasDrawnSource,
        sourceRect,
        targetRect,
        selectionShape,
        lassoPoints01,
        subjectLabel,
        targetRotation,
    });
    liveRef.current = {
        phase,
        hasDrawnSource,
        sourceRect,
        targetRect,
        selectionShape,
        lassoPoints01,
        subjectLabel,
        targetRotation,
    };

    const undoStackRef = useRef<MoveSnapshot[]>([]);
    const recognizeAbortRef = useRef<AbortController | null>(null);
    const handleUndoRef = useRef<() => void>(() => {});

    const captureSnapshot = useCallback((): MoveSnapshot => {
        const live = liveRef.current;
        return {
            phase: live.phase,
            hasDrawnSource: live.hasDrawnSource,
            sourceRect: { ...live.sourceRect },
            targetRect: { ...live.targetRect },
            selectionShape: live.selectionShape,
            lassoPoints01: live.lassoPoints01.map((p) => ({ ...p })),
            subjectLabel: live.subjectLabel,
            targetRotation: live.targetRotation,
        };
    }, []);

    const applySnapshot = useCallback((snap: MoveSnapshot) => {
        setPhase(snap.phase);
        setHasDrawnSource(snap.hasDrawnSource);
        setSourceRect(snap.sourceRect);
        setTargetRect(snap.targetRect);
        setSelectionShape(snap.selectionShape);
        setLassoPoints01(snap.lassoPoints01);
        setSubjectLabel(snap.subjectLabel);
        setTargetRotation(snap.targetRotation);
        setActiveBox(snap.phase === 'editing' ? 'target' : 'source');
    }, []);

    const pushUndo = useCallback(() => {
        undoStackRef.current = [...undoStackRef.current.slice(-19), captureSnapshot()];
        setUndoCount(undoStackRef.current.length);
    }, [captureSnapshot]);

    const handleUndo = useCallback(() => {
        const stack = undoStackRef.current;
        if (!stack.length) return;
        const snap = stack[stack.length - 1];
        undoStackRef.current = stack.slice(0, -1);
        setUndoCount(undoStackRef.current.length);
        applySnapshot(snap);
    }, [applySnapshot]);
    handleUndoRef.current = handleUndo;

    const refreshThumbnail = useCallback(
        async (rect: MoveObjectRectPx) => {
            const src = String(imageContent || '').trim();
            if (!src) {
                setThumbnailUrl(null);
                return;
            }
            const thumb = await cropSubjectThumbnail({
                src,
                rect: clampRectToImage(rect, Wn, Hn),
                naturalWidth: Wn,
                naturalHeight: Hn,
            });
            setThumbnailUrl(thumb);
        },
        [imageContent, Wn, Hn]
    );

    const handleResetToDrawing = useCallback(() => {
        recognizeAbortRef.current?.abort();
        recognizeAbortRef.current = null;
        undoStackRef.current = [];
        setUndoCount(0);
        const d = defaultMoveObjectRects(Wn, Hn);
        setSourceRect(d.source);
        setTargetRect(d.target);
        setLassoPoints01([]);
        setPhase('drawing');
        setHasDrawnSource(false);
        setIsDrawingSelection(false);
        setSubjectLabel('');
        setThumbnailUrl(null);
        setTargetRotation(0);
        setActiveBox('source');
        setProgress('');
        setIsWorking(false);
    }, [Wn, Hn]);

    const dragRef = useRef<{
        box: EditBox;
        kind: 'move' | 'resize' | 'rotate';
        handle?: string;
        startClient: { x: number; y: number };
        startRect: MoveObjectRectPx;
        startRotation?: number;
        startAngle?: number;
        center?: { x: number; y: number };
    } | null>(null);
    const dragListenersRef = useRef<{ active: boolean; pointerId: number | null }>({ active: false, pointerId: null });

    const applyNextRect = useCallback(
        (box: EditBox, next: MoveObjectRectPx) => {
            if (box === 'source') setSourceRect(next);
            else setTargetRect(next);
        },
        []
    );

    const onGlobalPointerMove = useCallback(
        (ev: PointerEvent) => {
            const d = dragRef.current;
            const wrap = wrapRef.current;
            if (!d || !wrap) return;
            // 只处理当前拖拽指针（避免触控/多指干扰）
            if (dragListenersRef.current.pointerId != null && ev.pointerId !== dragListenersRef.current.pointerId) return;
            ev.preventDefault?.();

            const lay = layoutRef.current;
            // DOM 位移位于屏幕坐标系；wrapRect 已包含 canvas-world 的 zoom。
            // 以实际显示尺寸换算，避免在 19%/50% 等画布缩放下出现拖动滞后或过冲。
            if (!lay.width || !lay.height) return;
            const wrapRect = wrap.getBoundingClientRect();
            const renderedScaleX = previewPx.w > 0 ? wrapRect.width / previewPx.w : 1;
            const renderedScaleY = previewPx.h > 0 ? wrapRect.height / previewPx.h : 1;
            const renderedImageW = lay.width * renderedScaleX;
            const renderedImageH = lay.height * renderedScaleY;
            if (renderedImageW <= 0 || renderedImageH <= 0) return;
            const scaleX = Wn / renderedImageW;
            const scaleY = Hn / renderedImageH;
            const dx = (ev.clientX - d.startClient.x) * scaleX;
            const dy = (ev.clientY - d.startClient.y) * scaleY;

            if (d.kind === 'rotate' && d.center) {
                const wrapRect = wrap.getBoundingClientRect();
                const imageLeft = wrapRect.left + lay.left * (previewPx.w > 0 ? wrapRect.width / previewPx.w : 1);
                const imageTop = wrapRect.top + lay.top * (previewPx.h > 0 ? wrapRect.height / previewPx.h : 1);
                const imageWidth = lay.width * (previewPx.w > 0 ? wrapRect.width / previewPx.w : 1);
                const imageHeight = lay.height * (previewPx.h > 0 ? wrapRect.height / previewPx.h : 1);
                if (imageWidth <= 0 || imageHeight <= 0) return;
                const px = ((ev.clientX - imageLeft) / imageWidth) * Wn;
                const py = ((ev.clientY - imageTop) / imageHeight) * Hn;
                const angle = (Math.atan2(py - d.center.y, px - d.center.x) * 180) / Math.PI;
                const next = normalizeDeg((d.startRotation ?? 0) + (angle - (d.startAngle ?? 0)));
                setTargetRotation(next);
                return;
            }

            let nr = { ...d.startRect };
            if (d.kind === 'move') {
                nr.x = Math.round(d.startRect.x + dx);
                nr.y = Math.round(d.startRect.y + dy);
                nr = clampRectToImage(nr, Wn, Hn);
            } else if (d.kind === 'resize' && d.handle) {
                const b = d.startRect;
                switch (d.handle) {
                    case 'e':
                        nr.w = Math.max(8, Math.round(b.w + dx));
                        break;
                    case 'w':
                        nr.x = Math.round(b.x + dx);
                        nr.w = Math.max(8, Math.round(b.w - dx));
                        break;
                    case 's':
                        nr.h = Math.max(8, Math.round(b.h + dy));
                        break;
                    case 'n':
                        nr.y = Math.round(b.y + dy);
                        nr.h = Math.max(8, Math.round(b.h - dy));
                        break;
                    case 'se':
                        nr.w = Math.max(8, Math.round(b.w + dx));
                        nr.h = Math.max(8, Math.round(b.h + dy));
                        break;
                    case 'ne':
                        nr.y = Math.round(b.y + dy);
                        nr.h = Math.max(8, Math.round(b.h - dy));
                        nr.w = Math.max(8, Math.round(b.w + dx));
                        break;
                    case 'sw':
                        nr.x = Math.round(b.x + dx);
                        nr.w = Math.max(8, Math.round(b.w - dx));
                        nr.h = Math.max(8, Math.round(b.h + dy));
                        break;
                    case 'nw':
                        nr.x = Math.round(b.x + dx);
                        nr.y = Math.round(b.y + dy);
                        nr.w = Math.max(8, Math.round(b.w - dx));
                        nr.h = Math.max(8, Math.round(b.h - dy));
                        break;
                    default:
                        break;
                }
                nr = clampRectToImage(nr, Wn, Hn);
            }

            applyNextRect(d.box, nr);
        },
        [Wn, Hn, applyNextRect, previewPx.w, previewPx.h]
    );

    const stopGlobalDrag = useCallback(() => {
        if (!dragListenersRef.current.active) return;
        dragListenersRef.current.active = false;
        dragListenersRef.current.pointerId = null;
        dragRef.current = null;
        window.removeEventListener('pointermove', onGlobalPointerMove, true);
        window.removeEventListener('pointerup', stopGlobalDrag, true);
        window.removeEventListener('pointercancel', stopGlobalDrag, true);
    }, [onGlobalPointerMove]);

    /** 与文字编辑一致：框相对「舞台」百分比；多保留小数减少往返 px↔% 的累积误差 */
    const rectToPercentStyle = useCallback(
        (r: MoveObjectRectPx): React.CSSProperties => {
            const pct = (num: number, den: number) =>
                den > 0 ? ((num / den) * 100).toFixed(5) : '0';
            return {
                left: `${pct(r.x, Wn)}%`,
                top: `${pct(r.y, Hn)}%`,
                width: `${pct(r.w, Wn)}%`,
                height: `${pct(r.h, Hn)}%`,
            };
        },
        [Wn, Hn]
    );

    const selectionDrawRef = useRef<{
        pointerId: number;
        shape: MoveObjectShape;
        start: { x: number; y: number };
        points: MoveObjectPoint01[];
    } | null>(null);

    const naturalPointFromClient = useCallback(
        (clientX: number, clientY: number): { x: number; y: number } | null => {
            const wrap = wrapRef.current;
            const lay = layoutRef.current;
            if (!wrap || !lay.width || !lay.height || previewPx.w <= 0 || previewPx.h <= 0) return null;
            const wrapRect = wrap.getBoundingClientRect();
            const scaleX = wrapRect.width / previewPx.w;
            const scaleY = wrapRect.height / previewPx.h;
            const imageLeft = wrapRect.left + lay.left * scaleX;
            const imageTop = wrapRect.top + lay.top * scaleY;
            const imageWidth = lay.width * scaleX;
            const imageHeight = lay.height * scaleY;
            if (imageWidth <= 0 || imageHeight <= 0) return null;
            return {
                x: Math.max(0, Math.min(Wn, ((clientX - imageLeft) / imageWidth) * Wn)),
                y: Math.max(0, Math.min(Hn, ((clientY - imageTop) / imageHeight) * Hn)),
            };
        },
        [Wn, Hn, previewPx.w, previewPx.h]
    );

    const recognizeSubjectRef = useRef<(rect: MoveObjectRectPx, shape: MoveObjectShape, points: MoveObjectPoint01[]) => void>(
        () => {}
    );

    const onPointerDownBox = useCallback(
        (e: React.PointerEvent, box: EditBox, kind: 'move' | 'resize' | 'rotate', handle?: string) => {
            if (kind !== 'rotate' && kind === 'move' && (e.target as HTMLElement).dataset.handle) return;
            e.stopPropagation();
            e.preventDefault();
            (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
            pushUndo();
            const rect = box === 'source' ? sourceRect : targetRect;
            let center = { x: rect.x + rect.w / 2, y: rect.y + rect.h / 2 };
            if (kind === 'rotate' && lassoPoints01.length >= 3 && sourceRect.w > 0 && sourceRect.h > 0) {
                const mapped = lassoPoints01.map((p) => {
                    const u = (p.x * Wn - sourceRect.x) / sourceRect.w;
                    const v = (p.y * Hn - sourceRect.y) / sourceRect.h;
                    return { x: targetRect.x + u * targetRect.w, y: targetRect.y + v * targetRect.h };
                });
                const centroid = polygonCentroid(mapped);
                if (centroid) center = centroid;
            }
            let startAngle = 0;
            if (kind === 'rotate') {
                const point = naturalPointFromClient(e.clientX, e.clientY);
                if (point) startAngle = (Math.atan2(point.y - center.y, point.x - center.x) * 180) / Math.PI;
            }
            dragRef.current = {
                box,
                kind,
                handle,
                startClient: { x: e.clientX, y: e.clientY },
                startRect: { ...rect },
                startRotation: targetRotation,
                startAngle,
                center,
            };

            if (!dragListenersRef.current.active) {
                dragListenersRef.current.active = true;
                dragListenersRef.current.pointerId = e.pointerId;
                window.addEventListener('pointermove', onGlobalPointerMove, { capture: true, passive: false } as any);
                window.addEventListener('pointerup', stopGlobalDrag, true);
                window.addEventListener('pointercancel', stopGlobalDrag, true);
            }
        },
        [sourceRect, targetRect, targetRotation, lassoPoints01, Wn, Hn, onGlobalPointerMove, stopGlobalDrag, pushUndo, naturalPointFromClient]
    );

    const onSelectionPointerMove = useCallback(
        (event: PointerEvent) => {
            const drawing = selectionDrawRef.current;
            if (!drawing || event.pointerId !== drawing.pointerId) return;
            const point = naturalPointFromClient(event.clientX, event.clientY);
            if (!point) return;
            event.preventDefault();

            if (drawing.shape === 'rect') {
                const x0 = Math.min(drawing.start.x, point.x);
                const y0 = Math.min(drawing.start.y, point.y);
                const x1 = Math.max(drawing.start.x, point.x);
                const y1 = Math.max(drawing.start.y, point.y);
                setSourceRect(
                    clampRectToImage(
                        {
                            x: Math.floor(x0),
                            y: Math.floor(y0),
                            w: Math.max(1, Math.ceil(x1) - Math.floor(x0)),
                            h: Math.max(1, Math.ceil(y1) - Math.floor(y0)),
                        },
                        Wn,
                        Hn
                    )
                );
                return;
            }

            const nextPoint = { x: point.x / Wn, y: point.y / Hn };
            const previous = drawing.points[drawing.points.length - 1];
            const minStep01 = 1.5 / Math.max(1, Math.max(layoutRef.current.width, layoutRef.current.height));
            if (!previous || Math.hypot(nextPoint.x - previous.x, nextPoint.y - previous.y) >= minStep01) {
                drawing.points.push(nextPoint);
                setLassoPoints01([...drawing.points]);
                const bounds = lassoPoints01ToRectPx(drawing.points, Wn, Hn);
                if (bounds) setSourceRect(bounds);
            }
        },
        [naturalPointFromClient, Wn, Hn]
    );

    const stopSelectionDrawing = useCallback(
        (event?: PointerEvent) => {
            const drawing = selectionDrawRef.current;
            if (!drawing || (event && event.pointerId !== drawing.pointerId)) return;
            selectionDrawRef.current = null;
            setIsDrawingSelection(false);
            window.removeEventListener('pointermove', onSelectionPointerMove, true);
            window.removeEventListener('pointerup', stopSelectionDrawing, true);
            window.removeEventListener('pointercancel', stopSelectionDrawing, true);

            let nextSource = clampRectToImage(sourceRectRef.current, Wn, Hn);
            let nextPoints = lassoPointsRef.current;
            if (drawing.shape === 'lasso') {
                const tolerance = 1.25 / Math.max(1, Math.max(layoutRef.current.width, layoutRef.current.height));
                const simplified = simplifyLassoPoints01(drawing.points, tolerance);
                const bounds = lassoPoints01ToRectPx(simplified, Wn, Hn);
                if (!bounds || simplified.length < 3) return;
                nextPoints = simplified;
                nextSource = bounds;
                setLassoPoints01(simplified);
                setSourceRect(bounds);
            } else if (nextSource.w < 8 || nextSource.h < 8) {
                return;
            }

            pushUndo();
            setSourceRect(nextSource);
            setTargetRect(nextSource);
            setTargetRotation(0);
            setHasDrawnSource(true);
            setPhase('editing');
            setActiveBox('target');
            void refreshThumbnail(nextSource);
            recognizeSubjectRef.current(nextSource, drawing.shape, nextPoints);
        },
        [onSelectionPointerMove, Wn, Hn, pushUndo, refreshThumbnail]
    );

    const startSelectionDrawing = useCallback(
        (event: React.PointerEvent) => {
            if (phase !== 'drawing') return;
            const point = naturalPointFromClient(event.clientX, event.clientY);
            if (!point) return;
            event.stopPropagation();
            event.preventDefault();
            (event.currentTarget as HTMLElement).setPointerCapture?.(event.pointerId);
            const firstPoint = { x: point.x / Wn, y: point.y / Hn };
            selectionDrawRef.current = {
                pointerId: event.pointerId,
                shape: selectionShape,
                start: point,
                points: [firstPoint],
            };
            setIsDrawingSelection(true);
            if (selectionShape === 'lasso') {
                setLassoPoints01([firstPoint]);
            } else {
                setLassoPoints01([]);
                setSourceRect(clampRectToImage({ x: Math.floor(point.x), y: Math.floor(point.y), w: 1, h: 1 }, Wn, Hn));
            }
            window.addEventListener('pointermove', onSelectionPointerMove, { capture: true, passive: false } as any);
            window.addEventListener('pointerup', stopSelectionDrawing, true);
            window.addEventListener('pointercancel', stopSelectionDrawing, true);
        },
        [phase, naturalPointFromClient, Wn, Hn, selectionShape, onSelectionPointerMove, stopSelectionDrawing]
    );

    useEffect(
        () => () => {
            recognizeAbortRef.current?.abort();
            stopGlobalDrag();
            stopSelectionDrawing();
        },
        [stopGlobalDrag, stopSelectionDrawing]
    );

    const handleAiConfirm = useCallback(async () => {
        const chatConfig = apiConfigs.find((c) => c.id === selectedLLMModel);
        if (!chatConfig) {
            alert(tUi("请先选择 Chat 模型"));
            return;
        }
        const baseUrl = (chatConfig.url || 'https://ai.comfly.chat').replace(/\/+$/, '');
        const apiKey = resolveNodeApiKey(chatConfig.key, globalApiKey, undefined, {
            platformGroup,
            modelId: chatConfig.id,
            modelName: chatConfig.modelName || chatConfig.id,
            baseUrl,
            modelSavedApiKeyId: chatConfig.savedApiKeyId,
        });
        if (!apiKey) {
            alert(tUi("请先配置 API Key"));
            return;
        }
        try {
            setIsWorking(true);
            setProgress('正在调用模型整理参数…');
            const originalDataUrl = await getImageDataUrl();
            const safeSourceRect = clampRectToImage(sourceRect, Wn, Hn);
            const safeTargetRect = clampRectToImage(targetRect, Wn, Hn);
            const annotated = await createAnnotatedImageBase64({
                originalDataUrl,
                naturalWidth: Wn,
                naturalHeight: Hn,
                source: safeSourceRect,
                target: safeTargetRect,
            });
            const draft = {
                source: safeSourceRect,
                target: safeTargetRect,
                userHint: userHint.trim(),
            };
            const systemText = `你是图像编辑编排助手。用户要把画面主体从「源矩形」移动到「目标矩形」。
我会给你两张图：
1) 原图
2) 标注图：用「源」「目标」两个框标注了区域（用于你核对坐标是否合理）。

原图像素尺寸：宽=${Wn}, 高=${Hn}。
你必须只输出一个 JSON 对象（不要 markdown 围栏），字段结构如下（坐标必须给像素 + 归一化 0-1 两套）：
{
  "version": 1,
  "status": "confirmed",
  "imageSize": { "w": number, "h": number },
  "subject": { "label": string, "confidence": number },
  "source": { "shape": "rect", "rect": { "x": number, "y": number, "w": number, "h": number }, "rect01": { "x": number, "y": number, "w": number, "h": number } },
  "target": { "rect": { "x": number, "y": number, "w": number, "h": number }, "rect01": { "x": number, "y": number, "w": number, "h": number } },
  "blend": { "featherPx": number, "keepLighting": boolean },
  "prompts": { "instruction": string, "backgroundFixHint": string }
}
要求：
- rect 坐标均为像素，左上角 x,y，宽 w 高 h，且完全落在图像范围内。
- rect01 为 0-1（相对于 imageSize），且与 rect 对应一致。
- 在草稿合理时尽量保留用户意图，仅做边界夹取与语义补充。
- prompts.instruction 用中文，强调保持风格/光照/构图一致、主体按原比例居中放入目标框、原区域自然补背景、新位置与已有物体接触融合，禁止发明墙/窗/台面等新结构。`;

            const userPayload = `用户草稿（像素）：\n${JSON.stringify(draft, null, 2)}`;

            const messageContent: Array<{ type: string; text?: string; image_url?: { url: string } }> = [
                { type: 'text', text: `${systemText}\n\n${userPayload}` },
                { type: 'image_url', image_url: { url: originalDataUrl } },
                { type: 'image_url', image_url: { url: `data:${annotated.mime};base64,${annotated.base64}` } },
            ];

            const response = await fetch(`${baseUrl}/v1/chat/completions`, {
                method: 'POST',
                headers: {
                    Authorization: `Bearer ${apiKey}`,
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify({
                    model: chatConfig.modelName,
                    messages: [{ role: 'user', content: messageContent }],
                    max_tokens: 4096,
                    temperature: 0.2,
                    response_format: { type: 'json_object' },
                }),
            });

            if (!response.ok) {
                const t = await response.text();
                throw new Error(`请求失败 ${response.status}: ${t}`);
            }
            const data = await response.json();
            const content = data.choices?.[0]?.message?.content as string | undefined;
            if (!content) throw new Error('模型未返回内容');

            const parsed = parseMoveObjectDataFromLlm(content, Wn, Hn, {
                source: safeSourceRect,
                target: safeTargetRect,
                userHint: userHint.trim(),
            });

            // 强制补齐 rect01（即使模型返回缺失或不一致）
            parsed.source.rect01 = rectPxTo01(parsed.source.rect, Wn, Hn);
            parsed.target.rect01 = rectPxTo01(parsed.target.rect, Wn, Hn);
            const jsonStr = JSON.stringify(parsed);
            onConfirmed(jsonStr, parsed);
        } catch (err) {
            console.error('[MoveObjectPanel]', err);
            alert(err instanceof Error ? tUi(err.message) : tUi("AI 确认失败"));
        } finally {
            setIsWorking(false);
            setProgress('');
        }
    }, [
        apiConfigs,
        selectedLLMModel,
        platformGroup,
        globalApiKey,
        getImageDataUrl,
        imageMimeType,
        sourceRect,
        targetRect,
        userHint,
        Wn,
        Hn,
        onConfirmed,
    ]);

    const handleAnalyzeSubject = useCallback(
        async (rect?: MoveObjectRectPx, shape?: MoveObjectShape, points?: MoveObjectPoint01[]) => {
            const nextShape = shape ?? selectionShape;
            const nextPoints = points ?? lassoPoints01;
            const nextRect = clampRectToImage(rect ?? sourceRect, Wn, Hn);
            if (nextShape === 'lasso' && nextPoints.length < 3) return;

            const chatConfig = apiConfigs.find((c) => c.id === selectedLLMModel);
            if (!chatConfig) return;
            const baseUrl = (chatConfig.url || 'https://ai.comfly.chat').replace(/\/+$/, '');
            const apiKey = resolveNodeApiKey(chatConfig.key, globalApiKey, undefined, {
                platformGroup,
                modelId: chatConfig.id,
                modelName: chatConfig.modelName || chatConfig.id,
                baseUrl,
                modelSavedApiKeyId: chatConfig.savedApiKeyId,
            });
            if (!apiKey) return;

            recognizeAbortRef.current?.abort();
            const abort = new AbortController();
            recognizeAbortRef.current = abort;

            try {
                setIsWorking(true);
                setProgress('识别中...');
                const originalDataUrl = await getImageDataUrl();
                if (abort.signal.aborted) return;

                const annotated = await createAnnotatedImageBase64({
                    originalDataUrl,
                    naturalWidth: Wn,
                    naturalHeight: Hn,
                    source: nextRect,
                    target: nextRect,
                    shape: nextShape,
                    lassoPoints01: nextPoints,
                });
                if (abort.signal.aborted) return;

                const systemText = `你是图像主体理解助手。用户在图上框选了一个「源」矩形，表示要移动的主体所在区域。\n\n你必须只输出一个 JSON 对象（不要 markdown 围栏）：\n{\n  \"subject\": { \"label\": string, \"confidence\": number },\n  \"source\": { \"deltaPx\": { \"dx\": number, \"dy\": number, \"dw\": number, \"dh\": number } }\n}\n\n要求：\n- 你的主要任务是输出 subject.label（中文短词）。\n- deltaPx 字段可返回全 0（推荐）；客户端不会用 delta 自动移动用户框选位置。\n- 若仍返回非零 deltaPx：微调必须很小（建议绝对值 <= 80px），且不得改变用户框选语义。\n\n图像像素尺寸：宽=${Wn}, 高=${Hn}。`;

                const userPayload = `用户源框草稿(px)：${JSON.stringify(nextRect)}\n\n请结合图片理解主体名称，并给出微调量 deltaPx。`;
                const messageContent: Array<{ type: string; text?: string; image_url?: { url: string } }> = [
                    { type: 'text', text: `${systemText}\n\n${userPayload}` },
                    { type: 'image_url', image_url: { url: originalDataUrl } },
                    { type: 'image_url', image_url: { url: `data:${annotated.mime};base64,${annotated.base64}` } },
                ];

                const response = await fetch(`${baseUrl}/v1/chat/completions`, {
                    method: 'POST',
                    headers: {
                        Authorization: `Bearer ${apiKey}`,
                        'Content-Type': 'application/json',
                    },
                    body: JSON.stringify({
                        model: chatConfig.modelName,
                        messages: [{ role: 'user', content: messageContent }],
                        max_tokens: 2048,
                        temperature: 0.2,
                        response_format: { type: 'json_object' },
                    }),
                    signal: abort.signal,
                });
                if (!response.ok) {
                    const t = await response.text();
                    throw new Error(`请求失败 ${response.status}: ${t}`);
                }
                const data = await response.json();
                if (abort.signal.aborted) return;
                const content = data.choices?.[0]?.message?.content as string | undefined;
                if (!content) throw new Error('模型未返回内容');

                const jsonMatch = content.match(/\{[\s\S]*\}/);
                if (!jsonMatch) throw new Error('无法解析模型返回 JSON');
                const parsed = JSON.parse(jsonMatch[0]) as Record<string, unknown>;

                const subj = (parsed.subject as Record<string, unknown>) || {};
                const label = typeof subj.label === 'string' ? subj.label.trim() : '';
                if (label && !abort.signal.aborted) setSubjectLabel(label);
            } catch (err) {
                if (abort.signal.aborted) return;
                console.warn('[MoveObjectPanel] 主体识别跳过:', err);
            } finally {
                if (recognizeAbortRef.current === abort) {
                    recognizeAbortRef.current = null;
                    setIsWorking(false);
                    setProgress('');
                }
            }
        },
        [apiConfigs, selectedLLMModel, platformGroup, globalApiKey, getImageDataUrl, Wn, Hn, sourceRect, selectionShape, lassoPoints01]
    );

    recognizeSubjectRef.current = (rect, shape, points) => {
        void handleAnalyzeSubject(rect, shape, points);
    };

    const handleSaveLocal = useCallback(() => {
        const rot = Math.round(targetRotation);
        const rotationHint = Math.abs(rot) >= 1 ? `将主体顺时针旋转 ${rot}°` : '';
        const mergedHint = [userHint.trim(), rotationHint].filter(Boolean).join('。');
        const data = buildMoveObjectDataWithoutLlm(
            Wn,
            Hn,
            sourceRect,
            targetRect,
            mergedHint,
            subjectLabel || '主体',
            {
                shape: selectionShape,
                lassoPoints01: selectionShape === 'lasso' ? lassoPoints01 : undefined,
            }
        );
        onConfirmed(JSON.stringify(data), data);
    }, [Wn, Hn, sourceRect, targetRect, userHint, subjectLabel, selectionShape, lassoPoints01, targetRotation, onConfirmed]);

    useEffect(() => {
        if (phase !== 'editing' || !hasDrawnSource) return;
        void refreshThumbnail(sourceRectRef.current);
    }, [phase, hasDrawnSource, refreshThumbnail]);

    const lassoPathForRect = useCallback(
        (rect: MoveObjectRectPx) => {
            if (lassoPoints01.length < 3 || sourceRect.w <= 0 || sourceRect.h <= 0) return '';
            return lassoPoints01
                .map((point, index) => {
                    const sourceX = point.x * Wn;
                    const sourceY = point.y * Hn;
                    const u = (sourceX - sourceRect.x) / sourceRect.w;
                    const v = (sourceY - sourceRect.y) / sourceRect.h;
                    const x = ((rect.x + u * rect.w) / Wn) * 1000;
                    const y = ((rect.y + v * rect.h) / Hn) * 1000;
                    return `${index === 0 ? 'M' : 'L'}${x.toFixed(2)},${y.toFixed(2)}`;
                })
                .join(' ') + ' Z';
        },
        [lassoPoints01, sourceRect, Wn, Hn]
    );

    const targetGhostClipPath = useMemo(() => {
        if (selectionShape !== 'lasso' || lassoPoints01.length < 3 || sourceRect.w <= 0 || sourceRect.h <= 0) {
            return undefined;
        }
        return `polygon(${lassoPoints01
            .map((point) => {
                const x = ((point.x * Wn - sourceRect.x) / sourceRect.w) * 100;
                const y = ((point.y * Hn - sourceRect.y) / sourceRect.h) * 100;
                return `${x.toFixed(3)}% ${y.toFixed(3)}%`;
            })
            .join(',')})`;
    }, [selectionShape, lassoPoints01, sourceRect, Wn, Hn]);

    const handleStyle = (h: (typeof BOX_HANDLES)[number]): React.CSSProperties => {
        const isCorner = h.length === 2;
        const size = isCorner ? 7 : 6;
        const offset = -Math.round(size / 2);
        const base: React.CSSProperties = {
            width: size,
            height: size,
            background: '#fff',
            border: '1px solid rgba(15,23,42,0.35)',
            borderRadius: 1,
            boxShadow: '0 0 0 1px rgba(255,255,255,0.35)',
        };
        switch (h) {
            case 'nw':
                return { ...base, top: offset, left: offset, cursor: 'nw-resize' };
            case 'n':
                return { ...base, top: offset, left: '50%', transform: 'translateX(-50%)', cursor: 'n-resize' };
            case 'ne':
                return { ...base, top: offset, right: offset, cursor: 'ne-resize' };
            case 'e':
                return { ...base, top: '50%', right: offset, transform: 'translateY(-50%)', cursor: 'e-resize' };
            case 'se':
                return { ...base, bottom: offset, right: offset, cursor: 'se-resize' };
            case 's':
                return { ...base, bottom: offset, left: '50%', transform: 'translateX(-50%)', cursor: 's-resize' };
            case 'sw':
                return { ...base, bottom: offset, left: offset, cursor: 'sw-resize' };
            case 'w':
                return { ...base, top: '50%', left: offset, transform: 'translateY(-50%)', cursor: 'w-resize' };
            default:
                return base;
        }
    };

    const renderBox = (box: EditBox, rect: MoveObjectRectPx) => {
        const st = rectToPercentStyle(rect);
        const isTarget = box === 'target';
        const interactive = phase === 'editing' || (phase === 'drawing' && isDrawingSelection && box === 'source' && selectionShape === 'rect');
        const showRotate = isTarget && phase === 'editing';
        const boxRotation = showRotate ? targetRotation : 0;
        const ghostFit =
            isTarget && phase === 'editing'
                ? computeContainedDestRectPx(sourceRect, rect)
                : null;
        const ghostBoxStyle = ghostFit
            ? {
                  left: `${((ghostFit.x - rect.x) / Math.max(1, rect.w)) * 100}%`,
                  top: `${((ghostFit.y - rect.y) / Math.max(1, rect.h)) * 100}%`,
                  width: `${(ghostFit.w / Math.max(1, rect.w)) * 100}%`,
                  height: `${(ghostFit.h / Math.max(1, rect.h)) * 100}%`,
                  clipPath: targetGhostClipPath,
              }
            : undefined;

        return (
            <div
                key={box}
                className={`absolute ${interactive ? 'pointer-events-auto' : 'pointer-events-none'}`}
                style={{
                    ...st,
                    zIndex: isTarget ? 16 : 13,
                    border: 'none',
                    boxSizing: 'border-box',
                    touchAction: 'none',
                    cursor: interactive ? 'move' : 'default',
                }}
                onPointerDown={(e) => {
                    if (!interactive || phase === 'drawing') return;
                    setActiveBox(box);
                    onPointerDownBox(e, box, 'move');
                }}
                onPointerUp={() => stopGlobalDrag()}
                onPointerCancel={() => stopGlobalDrag()}
            >
                <div
                    className="absolute inset-0"
                    style={{
                        borderRadius: 1,
                        outline: isTarget ? '1.5px solid rgba(255,255,255,0.96)' : '1.5px dashed rgba(255,255,255,0.92)',
                        outlineOffset: -1,
                        background: isTarget ? 'rgba(250, 204, 21, 0.28)' : 'transparent',
                        boxShadow: isTarget ? 'inset 0 0 0 1px rgba(255,255,255,0.35)' : undefined,
                        transform: boxRotation ? `rotate(${boxRotation}deg)` : undefined,
                        transformOrigin: 'center center',
                    }}
                >
                    {ghostBoxStyle ? (
                        <div
                            className="pointer-events-none absolute overflow-hidden opacity-40 mix-blend-normal"
                            style={ghostBoxStyle}
                        >
                            <img
                                src={imageContent}
                                alt=""
                                draggable={false}
                                className="absolute max-w-none select-none"
                                style={{
                                    width: `${(Wn / Math.max(1, sourceRect.w)) * 100}%`,
                                    height: `${(Hn / Math.max(1, sourceRect.h)) * 100}%`,
                                    left: `${(-sourceRect.x / Math.max(1, sourceRect.w)) * 100}%`,
                                    top: `${(-sourceRect.y / Math.max(1, sourceRect.h)) * 100}%`,
                                }}
                            />
                        </div>
                    ) : null}
                    {showRotate ? (
                        <div
                            data-handle="rotate"
                            title={tUi("旋转")}
                            className="absolute left-1/2 z-20 flex -translate-x-1/2 flex-col items-center"
                            style={{ top: -30, cursor: 'grab' }}
                            onPointerDown={(e) => {
                                e.stopPropagation();
                                setActiveBox('target');
                                onPointerDownBox(e, 'target', 'rotate');
                            }}
                        >
                            <span
                                className="flex h-[15px] w-[15px] items-center justify-center rounded-full border border-black/25 bg-white shadow-[0_1px_4px_rgba(0,0,0,0.28)]"
                            >
                                <RotateCw size={9} className="text-zinc-700" />
                            </span>
                            <span className="h-3.5 w-px bg-white/90" />
                        </div>
                    ) : null}
                    {interactive && phase === 'editing' ? (
                        <>
                            {BOX_HANDLES.map((h) => (
                                <div
                                    key={h}
                                    data-handle={h}
                                    className="absolute"
                                    style={handleStyle(h)}
                                    onPointerDown={(e) => {
                                        e.stopPropagation();
                                        setActiveBox(box);
                                        onPointerDownBox(e, box, 'resize', h);
                                    }}
                                />
                            ))}
                        </>
                    ) : null}
                </div>
            </div>
        );
    };

    const fallbackStageWidth = Math.max(260, Math.min(920, viewportSize.w * 0.72, viewportSize.w - 40));
    const fallbackStageHeight = Math.max(
        210,
        Math.min(620, fallbackStageWidth * 0.56, viewportSize.h - 170),
    );
    const stageWidth = useCanvasPortal
        ? Math.max(1, sourceNode?.width || 260)
        : fallbackStageWidth;
    const stageHeight = useCanvasPortal
        ? Math.max(1, sourceNode?.height || 220)
        : fallbackStageHeight;
    const fallbackCenterY = Math.max(
        fallbackStageHeight / 2 + 20,
        Math.min(viewportSize.h * 0.43, viewportSize.h - fallbackStageHeight / 2 - 88),
    );
    const editorLeft = useCanvasPortal ? sourceNode?.x || 0 : viewportSize.w / 2;
    const editorTop = useCanvasPortal ? sourceNode?.y || 0 : fallbackCenterY;
    const editorCenterX = useCanvasPortal ? editorLeft + stageWidth / 2 : viewportSize.w / 2;
    // 与智能扩图一致：底栏始终锚定在节点下方，不再上浮占位
    const showSourceBox = (hasDrawnSource || isDrawingSelection) && (selectionShape === 'rect' || phase === 'editing' || isDrawingSelection);
    const showTargetBox = phase === 'editing' && hasDrawnSource;
    const canvasHint =
        phase === 'drawing' && !isDrawingSelection
            ? selectionShape === 'lasso'
                ? '在要移动的对象周围画圈'
                : '拖框选中要移动的物体'
            : '';
    const toolbarTop = editorTop + stageHeight + (useCanvasPortal ? 14 / canvasZoom : 18);
    const statusTop = useCanvasPortal
        ? editorTop - 14 / canvasZoom
        : fallbackCenterY - stageHeight / 2 - 14;
    const showStatusChip = Boolean(progress || (phase === 'editing' && (subjectLabel || hasDrawnSource)));
    const statusText = progress
        ? progress
          : subjectLabel
          ? `正在移动：${subjectLabel}`
          : '正在移动对象';

    const workspace = (
        <div
            data-move-object-panel
            data-move-object-phase={phase}
            className={useCanvasPortal ? 'absolute inset-0 pointer-events-none' : 'fixed inset-0 z-[120] pointer-events-none'}
        >
            <div
                aria-hidden
                className={`pointer-events-auto absolute backdrop-blur-[1px] ${
                    isDark ? 'bg-black/55' : 'bg-black/35'
                } ${
                    useCanvasPortal ? 'z-[118]' : 'inset-0'
                }`}
                style={useCanvasPortal ? { left: -100000, top: -100000, width: 200000, height: 200000 } : undefined}
                onPointerDown={(event) => event.stopPropagation()}
                onWheel={(event) => event.stopPropagation()}
            />

            {showStatusChip ? (
                <div
                    className={`pointer-events-none absolute z-[128] flex max-w-[min(420px,calc(100vw-32px))] items-center gap-2 whitespace-nowrap rounded-full border px-3 py-1.5 text-[11px] shadow-lg ${
                        isDark
                            ? 'border-white/10 bg-[#171717]/95 text-zinc-200'
                            : 'border-zinc-200 bg-white/95 text-zinc-700'
                    }`}
                    style={
                        useCanvasPortal
                            ? {
                                  left: editorCenterX,
                                  top: statusTop,
                                  transform: `translate(-50%, -100%) scale(${1 / canvasZoom})`,
                                  transformOrigin: 'bottom center',
                              }
                            : {
                                  left: '50%',
                                  top: statusTop,
                                  transform: 'translate(-50%, -100%)',
                              }
                    }
                >
                    {progress ? <Loader2 size={13} className="shrink-0 animate-spin" /> : <Move size={12} className="shrink-0" />}
                    <span className="min-w-0 truncate">{statusText}</span>
                </div>
            ) : null}

            <div
                className="pointer-events-auto absolute z-[125]"
                style={
                    useCanvasPortal
                        ? {
                              left: editorLeft,
                              top: editorTop,
                              width: stageWidth,
                              height: stageHeight,
                          }
                        : {
                              left: '50%',
                              top: fallbackCenterY,
                              width: stageWidth,
                              height: stageHeight,
                              transform: 'translate(-50%, -50%)',
                          }
                }
                onPointerDown={(event) => event.stopPropagation()}
                onWheel={(event) => event.stopPropagation()}
            >
                <div
                    ref={outerMeasureRef}
                    className="relative flex h-full w-full items-center justify-center overflow-visible rounded-2xl bg-black/80 outline outline-1 outline-white/55 shadow-[0_16px_48px_rgba(0,0,0,.42)] backdrop-blur-2xl"
                >
                    {previewPx.w > 0 && previewPx.h > 0 ? (
                        <div
                            ref={wrapRef}
                            className="relative shrink-0 overflow-visible bg-[radial-gradient(circle_at_50%_45%,rgba(38,34,29,.18),rgba(0,0,0,.42)_72%)]"
                            style={{ width: previewPx.w, height: previewPx.h }}
                        >
                            {layout.width > 0 && layout.height > 0 ? (
                                <>
                                    <div
                                        className="absolute pointer-events-none select-none"
                                        style={{
                                            left: layout.left,
                                            top: layout.top,
                                            width: layout.width,
                                            height: layout.height,
                                        }}
                                    >
                                        <img
                                            src={imageContent}
                                            alt={tUi("移动对象预览")}
                                            className="block h-full w-full object-contain shadow-[0_10px_42px_rgba(0,0,0,.42)]"
                                            draggable={false}
                                        />
                                    </div>
                                    <div
                                        className="absolute pointer-events-auto overflow-visible"
                                        style={{
                                            left: layout.left,
                                            top: layout.top,
                                            width: layout.width,
                                            height: layout.height,
                                        }}
                                    >
                                        {phase === 'drawing' ? (
                                            <div
                                                className="absolute inset-0 touch-none"
                                                style={{
                                                    zIndex: selectionShape === 'lasso' ? 20 : 10,
                                                    cursor: 'crosshair',
                                                }}
                                                onPointerDown={startSelectionDrawing}
                                            />
                                        ) : null}
                                        {canvasHint ? (
                                            <div
                                                className="pointer-events-none absolute inset-x-0 top-3 z-30 flex justify-center"
                                            >
                                                <span
                                                    className={`rounded-full px-3 py-1 text-[11px] shadow ${
                                                        isDark
                                                            ? 'bg-black/65 text-zinc-100'
                                                            : 'bg-white/85 text-zinc-800'
                                                    }`}
                                                >
                                                    {tUi(canvasHint)}
                                                </span>
                                            </div>
                                        ) : null}
                                        {showSourceBox ? renderBox('source', sourceRect) : null}
                                        {showTargetBox ? renderBox('target', targetRect) : null}
                                        {showSourceBox && showTargetBox ? (
                                            <svg
                                                className="pointer-events-none absolute inset-0 h-full w-full overflow-visible"
                                                viewBox="0 0 1000 1000"
                                                preserveAspectRatio="none"
                                                style={{ zIndex: 11 }}
                                                aria-hidden
                                            >
                                                {rectCornersPx(sourceRect).map((src, index) => {
                                                    const dst = rectCornersPx(targetRect, targetRotation)[index];
                                                    return (
                                                        <line
                                                            key={`move-link-${index}`}
                                                            x1={(src.x / Wn) * 1000}
                                                            y1={(src.y / Hn) * 1000}
                                                            x2={(dst.x / Wn) * 1000}
                                                            y2={(dst.y / Hn) * 1000}
                                                            stroke="rgba(255,255,255,0.88)"
                                                            strokeWidth="1.25"
                                                            strokeDasharray="5 4"
                                                            vectorEffect="non-scaling-stroke"
                                                        />
                                                    );
                                                })}
                                            </svg>
                                        ) : null}
                                        {selectionShape === 'lasso' && lassoPoints01.length >= 2 ? (
                                            <svg
                                                className="pointer-events-none absolute inset-0 h-full w-full overflow-visible"
                                                viewBox="0 0 1000 1000"
                                                preserveAspectRatio="none"
                                                style={{ zIndex: 18 }}
                                                aria-hidden
                                            >
                                                <path
                                                    d={lassoPathForRect(sourceRect)}
                                                    fill="rgba(255,255,255,0.06)"
                                                    stroke="rgba(255,255,255,0.92)"
                                                    strokeWidth="1.5"
                                                    strokeDasharray="6 5"
                                                    vectorEffect="non-scaling-stroke"
                                                />
                                                {phase === 'editing' ? (
                                                    <g
                                                        transform={
                                                            targetRotation
                                                                ? `rotate(${targetRotation} ${((targetRect.x + targetRect.w / 2) / Wn) * 1000} ${((targetRect.y + targetRect.h / 2) / Hn) * 1000})`
                                                                : undefined
                                                        }
                                                    >
                                                        <path
                                                            d={lassoPathForRect(computeContainedDestRectPx(sourceRect, targetRect))}
                                                            fill="rgba(250,204,21,0.22)"
                                                            stroke="rgba(255,255,255,0.95)"
                                                            strokeWidth="1.5"
                                                            vectorEffect="non-scaling-stroke"
                                                        />
                                                    </g>
                                                ) : null}
                                            </svg>
                                        ) : null}
                                    </div>
                                </>
                            ) : null}
                        </div>
                    ) : (
                        <div className="flex h-full w-full items-center justify-center text-xs text-white/45">
                            {tUi("加载预览…")}</div>
                    )}
                </div>
            </div>

            <div
                data-move-object-toolbar
                className={`pointer-events-auto absolute z-[130] flex max-w-[calc(100vw-32px)] flex-col overflow-visible rounded-2xl border shadow-2xl backdrop-blur-xl ${
                    isDark
                        ? 'border-white/10 bg-[#171717]/95 text-zinc-100'
                        : 'border-zinc-200 bg-white/95 text-zinc-800 shadow-md'
                }`}
                style={
                    useCanvasPortal
                        ? {
                              left: editorCenterX,
                              top: toolbarTop,
                              transform: `translateX(-50%) scale(${1 / canvasZoom})`,
                              transformOrigin: 'top center',
                          }
                        : { left: '50%', top: toolbarTop, transform: 'translateX(-50%)' }
                }
                onPointerDown={(event) => event.stopPropagation()}
                onWheel={(event) => event.stopPropagation()}
            >
                <div className="move-object-toolbar-row flex min-h-[48px] w-full min-w-0 flex-nowrap items-center gap-1.5 overflow-visible px-2.5 py-2">
                    <button
                        type="button"
                        title={tUi("关闭移动对象")}
                        aria-label={tUi("关闭移动对象")}
                        onClick={onClose}
                        className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${
                            isDark ? 'text-zinc-300 hover:bg-white/10' : 'text-zinc-700 hover:bg-black/5'
                        }`}
                    >
                        <X size={16} />
                    </button>
                    <div className={`mx-0.5 h-6 w-px shrink-0 ${isDark ? 'bg-zinc-700' : 'bg-zinc-300'}`} />

                    <div className={`flex h-8 shrink-0 items-center rounded-lg border p-0.5 ${
                        isDark ? 'border-white/20 bg-white/[0.03]' : 'border-black/15 bg-black/[0.02]'
                    }`}>
                        {phase === 'drawing' ? (
                            <>
                                <button
                                    type="button"
                                    aria-pressed={selectionShape === 'rect'}
                                    onClick={() => {
                                        setSelectionShape('rect');
                                        writeSelectMode('rect');
                                        setLassoPoints01([]);
                                        setActiveBox('source');
                                    }}
                                    className={`h-7 rounded-md px-3 text-[11px] font-medium transition-colors ${
                                        selectionShape === 'rect'
                                            ? isDark
                                                ? 'bg-white/14 text-white'
                                                : 'bg-zinc-200 text-zinc-950'
                                            : isDark
                                              ? 'text-zinc-400 hover:text-zinc-200'
                                              : 'text-zinc-500 hover:text-zinc-800'
                                    }`}
                                >
                                    {tUi("矩形")}</button>
                                <button
                                    type="button"
                                    aria-pressed={selectionShape === 'lasso'}
                                    onClick={() => {
                                        setSelectionShape('lasso');
                                        writeSelectMode('lasso');
                                        setLassoPoints01([]);
                                        setActiveBox('source');
                                    }}
                                    className={`h-7 rounded-md px-3 text-[11px] font-medium transition-colors ${
                                        selectionShape === 'lasso'
                                            ? isDark
                                                ? 'bg-white/14 text-white'
                                                : 'bg-zinc-200 text-zinc-950'
                                            : isDark
                                              ? 'text-zinc-400 hover:text-zinc-200'
                                              : 'text-zinc-500 hover:text-zinc-800'
                                    }`}
                                >
                                    {tUi("套索")}</button>
                            </>
                        ) : (
                            <label className="flex h-7 max-w-[11.5rem] items-center gap-1.5 px-1">
                                <span className={`size-6 overflow-hidden rounded ${isDark ? 'bg-white/10' : 'bg-zinc-200'}`}>
                                    {isWorking ? (
                                        <Loader2 size={12} className="m-auto mt-1.5 animate-spin opacity-70" />
                                    ) : thumbnailUrl ? (
                                        <img src={thumbnailUrl} alt="" className="size-full object-cover" />
                                    ) : (
                                        <Move size={12} className="m-auto mt-1.5 opacity-60" />
                                    )}
                                </span>
                                <input
                                    value={subjectLabel}
                                    onChange={(event) => setSubjectLabel(event.target.value)}
                                    placeholder={tUi("物体名称")}
                                    aria-label={tUi("物体名称")}
                                    className={`h-7 min-w-0 flex-1 bg-transparent text-[11px] font-medium outline-none ${
                                        isDark ? 'text-zinc-100 placeholder:text-zinc-500' : 'text-zinc-900 placeholder:text-zinc-400'
                                    }`}
                                />
                            </label>
                        )}
                    </div>

                    <button
                        type="button"
                        data-testid="move-object-reset"
                        title={tUi("重置，重新圈选")}
                        aria-label={tUi("重置")}
                        onClick={handleResetToDrawing}
                        className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${
                            isDark ? 'text-zinc-300 hover:bg-white/10' : 'text-zinc-700 hover:bg-black/5'
                        }`}
                    >
                        <RotateCcw size={14} />
                    </button>
                    <button
                        type="button"
                        title={tUi("撤销上一操作")}
                        aria-label={tUi("撤销")}
                        disabled={undoCount <= 0}
                        onClick={handleUndo}
                        className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg disabled:opacity-35 ${
                            isDark ? 'text-zinc-300 hover:bg-white/10' : 'text-zinc-700 hover:bg-black/5'
                        }`}
                    >
                        <Undo2 size={14} />
                    </button>

                    <div className={`mx-0.5 h-6 w-px shrink-0 ${isDark ? 'bg-zinc-700' : 'bg-zinc-300'}`} />

                    <div ref={chatModelDropdownRef} className="relative min-w-0 max-w-[10.5rem] shrink">
                        <button
                            type="button"
                            title={selectedChatConfig?.provider || tUi("选择 Chat 模型")}
                            className={`node-dropdown-button flex h-7 w-full min-w-[7rem] items-center justify-between gap-1 rounded-lg border px-2.5 text-[11px] ${
                                isDark
                                    ? 'border-white/30 text-zinc-100 hover:bg-white/[0.06]'
                                    : 'border-black/20 text-zinc-800 hover:bg-black/[0.04]'
                            }`}
                            onClick={() => setChatModelDropdownOpen((open) => !open)}
                        >
                            <span className="flex min-w-0 flex-1 items-center gap-1.5">
                                <ModelBrandLogo
                                    modelId={selectedLLMModel}
                                    kind="chat"
                                    isDark={isDark}
                                    config={selectedChatConfig}
                                    size={13}
                                    fallback={
                                        <MessageSquare size={13} className="shrink-0 block" aria-hidden />
                                    }
                                />
                                <span className="min-w-0 truncate text-left font-medium leading-none">
                                    {selectedChatConfig
                                        ? getModelProviderDisplayLabel(
                                              selectedChatConfig.provider ||
                                                  selectedChatConfig.modelName ||
                                                  selectedLLMModel,
                                          )
                                        : tUi("选择模型")}
                                </span>
                            </span>
                            <ChevronDown size={13} className="shrink-0 opacity-70" />
                        </button>
                        {chatModelDropdownOpen ? (
                            <div
                                ref={chatModelDropdownMenuRef}
                                className={`absolute bottom-full left-0 z-[100] mb-1 max-h-64 w-52 overflow-y-auto rounded-lg border p-1 shadow-xl rh-scroll-minimal ${
                                    isDark ? 'border-zinc-700 bg-[#18181b]' : 'border-zinc-200 bg-white'
                                }`}
                            >
                                {chatModels.map((model) => (
                                    <button
                                        key={model.id}
                                        type="button"
                                        {...(model.id === selectedLLMModel
                                            ? { [DROPDOWN_OPTION_SELECTED_ATTR]: 'true' as const }
                                            : {})}
                                        className={`flex w-full items-center gap-1.5 rounded px-2 py-1.5 text-left text-xs transition-colors ${
                                            model.id === selectedLLMModel
                                                ? isDark
                                                    ? 'bg-zinc-800 text-zinc-100'
                                                    : 'bg-zinc-100 text-zinc-900'
                                                : isDark
                                                  ? 'text-zinc-300 hover:bg-zinc-800'
                                                  : 'text-zinc-700 hover:bg-zinc-100'
                                        }`}
                                        onClick={() => {
                                            setSelectedLLMModel(model.id);
                                            const mem = getModelSettings(model.id);
                                            const nextGroup = mem?.platformGroup || PLATFORM_GROUP_AUTO;
                                            setPlatformGroup(nextGroup);
                                            onPlatformGroupChange?.(nextGroup);
                                            setChatModelDropdownOpen(false);
                                        }}
                                    >
                                        <ModelBrandLogo
                                            modelId={model.id}
                                            kind="chat"
                                            isDark={isDark}
                                            config={model}
                                            size={13}
                                            fallback={
                                                <MessageSquare
                                                    size={13}
                                                    className="shrink-0 block"
                                                    aria-hidden
                                                />
                                            }
                                        />
                                        <span className="min-w-0 truncate font-medium">
                                            {getModelProviderDisplayLabel(
                                                model.provider || model.modelName || model.id,
                                            )}
                                        </span>
                                    </button>
                                ))}
                            </div>
                        ) : null}
                    </div>

                    {showMoveObjectPlatformGroupPicker ? (
                        <PlatformGroupPicker
                            platformGroup={platformGroup}
                            modelName={selectedChatConfig?.modelName || selectedLLMModel}
                            modelId={selectedLLMModel}
                            modelConfigId={selectedChatConfig?.id}
                            isDark={isDark}
                            onGroupChange={(group) => {
                                setPlatformGroup(group);
                                onPlatformGroupChange?.(group);
                            }}
                            compact
                            buttonVariant="square"
                            menuPlacement="above"
                            className="shrink-0"
                        />
                    ) : null}

                    {phase === 'editing' ? (
                        <button
                            type="button"
                            title={tUi("确认移动并写入")}
                            onClick={handleSaveLocal}
                            className={`hidden h-7 shrink-0 rounded-lg border px-2.5 text-[10px] sm:inline-flex sm:items-center ${
                                isDark
                                    ? 'border-white/20 text-zinc-300 hover:bg-white/[0.06]'
                                    : 'border-black/15 text-zinc-600 hover:bg-black/[0.04]'
                            }`}
                        >
                            {tUi("确认写入")}</button>
                    ) : null}

                    <div className={`mx-0.5 h-6 w-px shrink-0 ${isDark ? 'bg-zinc-700' : 'bg-zinc-300'}`} />
                    <button
                        type="button"
                        title={tUi("描述要将物体移动到哪里")}
                        aria-label={tUi("描述要将物体移动到哪里")}
                        aria-expanded={isHintOpen}
                        onClick={() => setIsHintOpen((open) => !open)}
                        className={`relative inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full transition-colors ${
                            isHintOpen || userHint
                                ? isDark
                                    ? 'bg-white/12 text-white'
                                    : 'bg-black/10 text-zinc-950'
                                : isDark
                                  ? 'text-zinc-400 hover:bg-white/10 hover:text-zinc-200'
                                  : 'text-zinc-500 hover:bg-black/5 hover:text-zinc-800'
                        }`}
                    >
                        <MessageSquareText size={14} strokeWidth={1.9} />
                        {userHint ? <span className="absolute right-1 top-1 h-1.5 w-1.5 rounded-full bg-blue-400" /> : null}
                    </button>
                    {isHintOpen ? (
                        <input
                            autoFocus
                            value={userHint}
                            onChange={(event) => setUserHint(event.target.value)}
                            onKeyDown={(event) => {
                                if (event.key !== 'Enter' || phase !== 'editing') return;
                                handleSaveLocal();
                            }}
                            placeholder={tUi("描述要将物体移动到哪里")}
                            aria-label={tUi("描述要将物体移动到哪里")}
                            className={`h-8 w-48 shrink-0 rounded-full border px-3 text-[10px] outline-none ${
                                isDark
                                    ? 'border-white/15 bg-white/5 text-zinc-200 placeholder:text-zinc-500 focus:border-white/30'
                                    : 'border-gray-300 bg-white text-zinc-800 placeholder:text-zinc-400'
                            }`}
                        />
                    ) : null}
                    <button
                        type="button"
                        disabled={phase !== 'editing' || !hasDrawnSource}
                        title={phase === 'editing' ? tUi("确认移动并写入，连接绘画节点") : tUi("请先圈选要移动的物体")}
                        aria-label={phase === 'editing' ? tUi("确认移动并写入，连接绘画节点") : tUi("请先圈选要移动的物体")}
                        onClick={handleSaveLocal}
                        className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full transition-transform hover:scale-105 disabled:cursor-not-allowed disabled:opacity-40 ${
                            isDark
                                ? 'bg-white text-black hover:bg-zinc-200'
                                : 'bg-zinc-900 text-white hover:bg-black'
                        }`}
                    >
                        <ArrowUp size={16} strokeWidth={2.4} />
                    </button>
                </div>
            </div>
        </div>
    );

    if (useCanvasPortal && canvasPortalEl) return createPortal(workspace, canvasPortalEl);
    return typeof document !== 'undefined' ? createPortal(workspace, document.body) : workspace;
};
