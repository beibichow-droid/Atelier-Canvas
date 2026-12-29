import type { ViewState } from '../types';
import { getCanvasLockedUiScale, getQiaodoumayiFloatOffsetPx } from '../constants/genPromptComposerLayout';

/** 避免平移每帧重复写相同 --canvas-locked-ui-scale，减轻整棵画布样式重算 */
const lastCanvasLockedUiScaleZoom = new WeakMap<HTMLElement, number>();

/**
 * 画布世界层 CSS 变量：四角缩放弧线等「屏幕锁定」UI 用 scale(1/zoom)，
 * 与提示词输入框反向补偿同帧同步。
 * zoom 未变时跳过 setProperty（平移热路径 zoom 恒定）。
 */
export function syncCanvasLockedUiScaleVar(
    el: HTMLElement | null | undefined,
    zoom: number,
): void {
    if (!el) return;
    const prev = lastCanvasLockedUiScaleZoom.get(el);
    if (prev === zoom) return;
    lastCanvasLockedUiScaleZoom.set(el, zoom);
    const scale = getCanvasLockedUiScale(zoom);
    el.style.setProperty('--canvas-locked-ui-scale', String(scale));
    el.style.setProperty('--float-scale', String(scale));
    el.style.setProperty('--float-offset', `${getQiaodoumayiFloatOffsetPx(zoom)}px`);
}

/**
 * 【拖动优化】格式化视口transform，用于DOM直驱（拖动过程中）
 * 这里不做Math.round四舍五入，保持原始浮点值以获得流畅的拖动感
 */
export function formatViewportTransform(view: ViewState): {
    x: number;
    y: number;
    zoom: number;
    transform: string;
} {
    // 确保zoom是有效值，但不四舍五入
    const safeZoom = Number.isFinite(view.zoom) ? view.zoom : 1;
    
    // 【关键修复】拖动时保持浮点精度，不进行Math.round
    // 这消除了"粘滞"效应，让拖动更流畅
    // 只对齐到设备像素网格（≤0.5 物理像素），既不粘滞，又避免合成层亚像素重采样发虚
    const x = snapToDevicePixel(Number.isFinite(view.x) ? view.x : 0);
    const y = snapToDevicePixel(Number.isFinite(view.y) ? view.y : 0);
    
    return {
        x,
        y,
        zoom: safeZoom,
        // 与 React Flow 视口同一条：translate + scale，不升 translate3d 整层纹理。
        transform: `translate(${x}px, ${y}px) scale(${safeZoom})`,
    };
}

/** 平移位移对齐到设备像素：合成层按非整数像素偏移会被逐帧重采样，文字/线发虚抖动。 */
export function snapToDevicePixel(v: number): number {
    const dpr = typeof window !== 'undefined' && window.devicePixelRatio > 0 ? window.devicePixelRatio : 1;
    return Math.round(v * dpr) / dpr;
}

type StaticConnectionsScreenFollow = (view: { x: number; y: number; zoom: number }) => void;
let staticConnectionsScreenFollow: StaticConnectionsScreenFollow | null = null;
let denseLabelsScreenFollow: StaticConnectionsScreenFollow | null = null;

/** 静态连线在屏幕层跟手。不挂在带 scale 的世界层里，避免低缩放再套一层 scale(1/zoom)。 */
export function registerStaticConnectionsScreenFollow(fn: StaticConnectionsScreenFollow | null): void {
    staticConnectionsScreenFollow = fn;
}

/** 远景节点标题在屏幕层跟手，与静态连线同一帧同步，缩放不走世界层 scale。 */
export function registerDenseLabelsScreenFollow(fn: StaticConnectionsScreenFollow | null): void {
    denseLabelsScreenFollow = fn;
}

const worldLayerChildrenCache = new WeakMap<HTMLElement, { childCount: number; layers: HTMLElement[] }>();

/** 只看直接子节点并缓存；避免平移每帧遍历 children 和重复分配数组 */
function worldLayerChildren(el: HTMLElement): HTMLElement[] {
    const children = el.children;
    if (!children) return [];
    const cached = worldLayerChildrenCache.get(el);
    if (cached && cached.childCount === children.length) {
        let valid = true;
        for (let i = 0; i < cached.layers.length; i++) {
            if (cached.layers[i].parentElement !== el) {
                valid = false;
                break;
            }
        }
        if (valid) return cached.layers;
    }
    const layers: HTMLElement[] = [];
    for (let i = 0; i < children.length; i++) {
        const child = children[i] as HTMLElement;
        if (child.hasAttribute('data-canvas-world-layer')) layers.push(child);
    }
    worldLayerChildrenCache.set(el, { childCount: children.length, layers });
    return layers;
}

function compositorTargets(el: HTMLElement): HTMLElement[] {
    const layers = worldLayerChildren(el);
    return layers.length > 0 ? layers : [el];
}

function writeWorldTransform(el: HTMLElement, transform: string): void {
    const layers = worldLayerChildren(el);
    if (layers.length === 0) {
        el.style.transform = transform;
        return;
    }
    if (el.style.transform) el.style.transform = '';
    for (let i = 0; i < layers.length; i++) layers[i].style.transform = transform;
}

/** 手势起手：只提升真正带 transform 的层，不翻 #canvas-bg class（会脏 3000+ 后代） */
export function primeCanvasWorldCompositor(el: HTMLElement | null | undefined): void {
    if (!el) return;
    for (const node of compositorTargets(el)) {
        if (node.style.willChange === 'transform') continue;
        node.style.willChange = 'transform';
    }
}

/** 手势结束：摘掉合成层，按当前 zoom 重新栅格化，文字恢复锐利 */
export function releaseCanvasWorldCompositor(el: HTMLElement | null | undefined): void {
    if (!el) return;
    for (const node of compositorTargets(el)) {
        if (!node.style.willChange) continue;
        node.style.willChange = '';
    }
}

/** 缩放跟手：只写 transform。不改 1/zoom CSS 变量，避免每个节点每帧重算样式。 */
export function applyCanvasWorldZoomTransform(
    el: HTMLElement | null | undefined,
    view: Pick<ViewState, 'x' | 'y' | 'zoom'>,
): void {
    if (!el) return;
    const formatted = formatViewportTransform(view as ViewState);
    writeWorldTransform(el, formatted.transform);
    staticConnectionsScreenFollow?.(formatted);
    denseLabelsScreenFollow?.(formatted);
}

/** 写入 canvas-world 的 transform，并同步屏幕锁定 UI 的 1/zoom 变量 */
export function applyCanvasWorldViewTransform(
    el: HTMLElement | null | undefined,
    view: Pick<ViewState, 'x' | 'y' | 'zoom'>,
): void {
    if (!el) return;
    const formatted = formatViewportTransform(view as ViewState);
    writeWorldTransform(el, formatted.transform);
    syncCanvasLockedUiScaleVar(el, formatted.zoom);
    staticConnectionsScreenFollow?.(formatted);
    denseLabelsScreenFollow?.(formatted);
}

/** 纯平移热路径：只改 transform 字符串，不分配对象、不写 CSS 变量（zoom 不变） */
export function applyCanvasWorldPanTransform(
    el: HTMLElement | null | undefined,
    x: number,
    y: number,
    zoom: number,
): void {
    if (!el) return;
    const sx = snapToDevicePixel(x);
    const sy = snapToDevicePixel(y);
    const transform = `translate(${sx}px, ${sy}px) scale(${zoom})`;
    writeWorldTransform(el, transform);
    const next = { x: sx, y: sy, zoom };
    staticConnectionsScreenFollow?.(next);
    denseLabelsScreenFollow?.(next);
}
