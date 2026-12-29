/**
 * 画布坐标换算与 Canvas 2D 背板 DPR 工具
 */

/** 2D / 3D 画布后备缓冲的 DPR 上限（再高只耗显存，清晰度不再涨） */
export const MAX_CANVAS_DPR = 2;

export function getRealDevicePixelRatio(): number {
    if (typeof window === 'undefined') return 1;
    return window.devicePixelRatio || 1;
}

/** 供连线偏移等旧调用安全使用；默认画布不再做 CSS zoom 缩放 */
export function getAppliedCanvasRenderScale(_el?: HTMLElement | null): number {
    return 1;
}

export function getEffectiveCanvasDpr(): number {
    return Math.min(getRealDevicePixelRatio(), MAX_CANVAS_DPR);
}

/** 吸附到设备像素栅格，避免停在半像素上发虚 */
export function snapToDevicePixels(value: number, dpr = getRealDevicePixelRatio()): number {
    const ratio = dpr > 0 ? dpr : 1;
    return Math.round(value * ratio) / ratio;
}

/** 按 CSS 尺寸 + effectiveDpr 配置 2D Canvas，坐标系仍为 CSS 像素 */
export function setupCanvas2dBackingStore(
    canvas: HTMLCanvasElement,
    cssWidth: number,
    cssHeight: number,
): CanvasRenderingContext2D | null {
    const effectiveDpr = getEffectiveCanvasDpr();
    const w = Math.max(1, Math.round(cssWidth * effectiveDpr));
    const h = Math.max(1, Math.round(cssHeight * effectiveDpr));
    canvas.width = w;
    canvas.height = h;
    canvas.style.width = `${cssWidth}px`;
    canvas.style.height = `${cssHeight}px`;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.setTransform(effectiveDpr, 0, 0, effectiveDpr, 0, 0);
    return ctx;
}

export function getCanvasInnerViewportSize(screenWidth: number, screenHeight: number): {
    width: number;
    height: number;
} {
    return {
        width: screenWidth,
        height: screenHeight,
    };
}

export function canvasPanScreenDeltaToView(
    deltaX: number,
    deltaY: number,
    _canvasEl?: HTMLElement | null,
): { dx: number; dy: number } {
    return { dx: deltaX, dy: deltaY };
}

/**
 * 内层缩放（offsetWidth / rect.width）缓存：
 * mousemove 热路径每帧调用 canvasClientToInner，原实现读取 offsetWidth/offsetHeight
 * 会触发强制 layout（火焰图：mousemove → canvasClientToInner → get offsetWidth → 重新计算样式 + 布局）。
 *
 * 默认画布不做 CSS transform: scale，sx/sy 都为 1，缓存命中后直接走单位分支返回。
 * 缩放/缩窄侧栏/窗口大小变化会让 rect 改变，cache 通过 rect.width 比对自动失效；
 * 此外 window resize 主动失效一次以兜底（如全屏切换、devtools 开合）。
 */
type CanvasInnerScaleCache = {
    el: HTMLElement;
    rectW: number;
    rectH: number | null;
    sx: number;
    sy: number;
    isUnit: boolean;
};

let cachedInnerScale: CanvasInnerScaleCache | null = null;

export type CanvasClientRect = {
    left: number;
    top: number;
    width: number;
    height: number;
};

type CachedCanvasClientRect = CanvasClientRect & { el: HTMLElement };

/**
 * #canvas-bg 屏幕矩形缓存。平移/缩放只改 canvas-world transform，容器几何不变。
 * mousemove 热路径若现场 getBoundingClientRect，会在样式脏时强制重排整棵子树
 *（长时间使用后 2000+ 节点可达 12ms+，表现为拖动画布掉帧；刷新后 DOM 变瘦又顺）。
 */
let cachedCanvasClientRect: CachedCanvasClientRect | null = null;

export function invalidateCanvasInnerScale(): void {
    cachedInnerScale = null;
}

export function invalidateCachedCanvasClientRect(): void {
    cachedCanvasClientRect = null;
}

export function setCachedCanvasClientRect(el: HTMLElement, rect: CanvasClientRect): void {
    cachedCanvasClientRect = {
        el,
        left: rect.left,
        top: rect.top,
        width: rect.width,
        height: rect.height,
    };
}

export function getCachedCanvasClientRect(el?: HTMLElement | null): CachedCanvasClientRect | null {
    const cache = cachedCanvasClientRect;
    if (!cache) return null;
    if (!cache.el.isConnected) {
        cachedCanvasClientRect = null;
        return null;
    }
    if (el && cache.el !== el) return null;
    return cache;
}

/**
 * 滚轮起手用。缓存没有时读一次几何并记下内缩放。
 * 必须在 setCanvasZooming 之前调用：缩放标记会把样式标脏，之后的 getBoundingClientRect 会重算整棵画布。
 */
export function ensureCanvasClientGeometry(el: HTMLElement): CachedCanvasClientRect | null {
    const cached = getCachedCanvasClientRect(el);
    if (cached) return cached;
    const live = el.getBoundingClientRect();
    if (live.width <= 0 || live.height <= 0) return null;
    setCachedCanvasClientRect(el, {
        left: live.left,
        top: live.top,
        width: live.width,
        height: live.height,
    });
    rememberCanvasInnerScale(el, live);
    return getCachedCanvasClientRect(el);
}

/** Agent 快照等空闲路径：只用缓存尺寸，禁止现场 getBoundingClientRect。 */
export function getCachedCanvasClientSize(el?: HTMLElement | null): { width: number; height: number } | undefined {
    const cached = getCachedCanvasClientRect(el);
    if (!cached) return undefined;
    return { width: cached.width, height: cached.height };
}

export type CanvasPointerToWorldOptions = {
    /** false：缓存未命中时不要 getBoundingClientRect（hover / pan 热路径） */
    allowLayoutRead?: boolean;
};

if (typeof window !== 'undefined') {
    // 一次性挂载：窗口大小变化时清掉缓存（侧栏切换通常也会触发 resize）
    window.addEventListener(
        'resize',
        () => {
            cachedInnerScale = null;
            cachedCanvasClientRect = null;
        },
        { passive: true },
    );
}

/** 屏幕像素位移 → 画布世界坐标位移（与单节点拖拽 / canvasClientToWorld 同一套缩放） */
export function canvasScreenDeltaToWorld(
    deltaX: number,
    deltaY: number,
    zoom: number,
    canvasEl?: HTMLElement | null,
): { dx: number; dy: number } {
    const z = zoom > 0 ? zoom : 1;
    const target =
        canvasEl ?? (typeof document !== 'undefined' ? document.getElementById('canvas-bg') : null);
    if (cachedInnerScale && target && cachedInnerScale.el === target && !cachedInnerScale.isUnit) {
        return {
            dx: (deltaX * cachedInnerScale.sx) / z,
            dy: (deltaY * cachedInnerScale.sy) / z,
        };
    }
    return { dx: deltaX / z, dy: deltaY / z };
}

/**
 * 拖动开始时强制重测屏幕→世界比例。
 * API 回传后历史栏/侧栏布局变化可能让旧 cachedInnerScale 失效；
 * canvasScreenDeltaToWorld 在 cache 命中时会跳过 getBoundingClientRect，导致整段拖动比例错误。
 */
export function measureFreshCanvasWorldPerScreen(
    zoom: number,
    canvasEl?: HTMLElement | null,
): { dx: number; dy: number } {
    invalidateCanvasInnerScale();
    const target =
        canvasEl ?? (typeof document !== 'undefined' ? document.getElementById('canvas-bg') : null);
    if (target) {
        const rect = target.getBoundingClientRect();
        rememberCanvasInnerScale(target, rect);
    }
    return canvasScreenDeltaToWorld(1, 1, zoom, target);
}

/** 只给主动重测用。平移/滚轮/悬停不要调用：offsetWidth 会强制重算已脏样式。 */
function rememberCanvasInnerScale(
    target: HTMLElement,
    rect: { width: number; height?: number },
): void {
    const ow = target.offsetWidth;
    if (ow <= 0 || rect.width <= 0) return;
    const sx = ow / rect.width;
    const oh = target.offsetHeight;
    const rectH = rect.height ?? null;
    const sy = rectH != null && rectH > 0 && oh > 0 ? oh / rectH : sx;
    const isUnit = Math.abs(sx - 1) < 0.001 && Math.abs(sy - 1) < 0.001;
    cachedInnerScale = {
        el: target,
        rectW: rect.width,
        rectH,
        sx,
        sy,
        isUnit,
    };
}

export function canvasClientToInner(
    clientX: number,
    clientY: number,
    rect: { left: number; top: number; width?: number; height?: number },
    canvasEl?: HTMLElement | null,
): { x: number; y: number } {
    const target =
        canvasEl ?? (typeof document !== 'undefined' ? document.getElementById('canvas-bg') : null);
    const dx = clientX - rect.left;
    const dy = clientY - rect.top;

    if (!target || rect.width == null || rect.width <= 0) {
        return { x: dx, y: dy };
    }

    let cache = cachedInnerScale;
    const rectH = rect.height ?? null;
    const cacheValid =
        !!cache &&
        cache.el === target &&
        Math.abs(cache.rectW - rect.width) <= 0.5 &&
        (rectH == null
            ? cache.rectH == null
            : cache.rectH != null && Math.abs(cache.rectH - rectH) <= 0.5);

    if (!cacheValid || !cache) {
        // 热路径不读 offsetWidth。样式已被交互 class 标脏时，这一读会强制重算
        // #canvas-bg 下 4000+ 元素（按下/滚轮/悬停约 20ms）。未测量按 1:1。
        return { x: dx, y: dy };
    }

    if (cache.isUnit) {
        return { x: dx, y: dy };
    }
    return { x: dx * cache.sx, y: dy * cache.sy };
}

export function canvasClientToWorld(
    clientX: number,
    clientY: number,
    rect: { left: number; top: number; width?: number; height?: number },
    view: { x: number; y: number; zoom: number },
    canvasEl?: HTMLElement | null,
): { x: number; y: number } {
    const inner = canvasClientToInner(clientX, clientY, rect, canvasEl);
    const z = view.zoom > 0 ? view.zoom : 1;
    return {
        x: (inner.x - view.x) / z,
        y: (inner.y - view.y) / z,
    };
}

/** client 坐标 → 画布世界坐标 — 拖放等场景的便捷入口 */
export function canvasPointerEventToWorld(
    clientX: number,
    clientY: number,
    view: { x: number; y: number; zoom: number },
    canvasEl?: HTMLElement | null,
    options?: CanvasPointerToWorldOptions,
): { x: number; y: number } | null {
    const target =
        canvasEl ?? (typeof document !== 'undefined' ? document.getElementById('canvas-bg') : null);
    if (!target) return null;
    const cached = getCachedCanvasClientRect(target);
    if (cached) {
        return canvasClientToWorld(clientX, clientY, cached, view, target);
    }
    if (options?.allowLayoutRead === false) return null;
    const rect = target.getBoundingClientRect();
    setCachedCanvasClientRect(target, rect);
    return canvasClientToWorld(clientX, clientY, rect, view, target);
}

export function canvasViewCenteredOnWorld(
    worldX: number,
    worldY: number,
    zoom: number,
    screenViewport: { width: number; height: number },
): { x: number; y: number; zoom: number } {
    const inner = getCanvasInnerViewportSize(screenViewport.width, screenViewport.height);
    return {
        x: inner.width / 2 - worldX * zoom,
        y: inner.height / 2 - worldY * zoom,
        zoom,
    };
}
