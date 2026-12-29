/** 框选 / 成组共用：包围框视觉与间距 */

export const FRAME_ABOVE_LABEL_GAP = 6;
/** 组名标签 text-xs 行高约 18px，用于避让悬浮提示词面板 */
export const GROUP_FRAME_LABEL_HEIGHT = 22;
export const FRAME_ABOVE_TOOLBAR_GAP = 14;

export type GroupToolbarBounds = { x: number; y: number; width: number; height: number };

/** 画布 zoom 较小时工具条反向缩放，避免过小不可点 */
export function getGroupToolbarZoomCompScale(zoom: number): number {
    const z = Number(zoom || 1);
    if (!Number.isFinite(z) || z <= 0) return 1;
    if (z >= 0.88) return 1;
    const inv = 1 / z;
    return Math.min(Math.max(inv, 1), 2.6);
}

/** 框选/成组工具条：仅外层锚点定位（不含 zoom 补偿 scale）
 * 屏幕尺寸锁定由内层 useApplyCanvasLockedUiScale 同帧直写，与绘画节点顶部工具栏一致。
 */
/** gap 可传 CSS 长度（如框选工具条要越过节点标题时的 canvasToolbarClearance） */
export function getFrameAboveToolbarWrapStyle(bounds: GroupToolbarBounds, gap: string = `${FRAME_ABOVE_TOOLBAR_GAP}px`) {
    const centerX = bounds.x + bounds.width / 2;
    const topY = bounds.y;
    return {
        left: centerX,
        top: topY,
        transform: `translate(-50%, calc(-100% - ${gap}))`,
        transformOrigin: 'bottom center' as const,
    };
}

/** 松手后将框选工具条外层 left/top/transform 写回（不含 scale） */
export function applyFrameAboveToolbarWrapStyleToElement(
    el: HTMLElement,
    bounds: GroupToolbarBounds,
    gap?: string,
) {
    const style = getFrameAboveToolbarWrapStyle(bounds, gap);
    el.style.left = `${style.left}px`;
    el.style.top = `${style.top}px`;
    el.style.transform = style.transform;
    el.style.transformOrigin = style.transformOrigin;
}

/** 组工具条外层定位（GroupToolbarLayer 与松手 DOM 同步共用）
 * 修复：使用 calc() 确保位置计算在缩放和平移变换后仍保持准确
 */
export function getGroupToolbarWrapStyle(bounds: GroupToolbarBounds, zoom: number) {
    const scale = getGroupToolbarZoomCompScale(zoom);
    const base = getFrameAboveToolbarWrapStyle(bounds);
    return {
        ...base,
        transform: `${base.transform}${scale !== 1 ? ` scale(${scale})` : ''}`,
    };
}

/** 松手后将工具条 DOM 写回与 React 渲染一致的 left/top/transform */
export function applyGroupToolbarWrapStyleToElement(
    el: HTMLElement,
    bounds: GroupToolbarBounds,
    zoom: number,
) {
    const style = getGroupToolbarWrapStyle(bounds, zoom);
    el.style.left = `${style.left}px`;
    el.style.top = `${style.top}px`;
    el.style.transform = style.transform;
    el.style.transformOrigin = style.transformOrigin;
}

export function selectionFrameBorderClass(isDark: boolean): string {
    return isDark
        ? 'rounded-2xl border border-white/[0.376] bg-white/[0.125]'
        : 'rounded-2xl border border-black/20 bg-black/[0.06]';
}

/** 框选拉框 / 松手包围框：1px #ffffff60 + 填充 #ffffff20 + 16px 圆角 */
export const BOX_SELECT_MARQUEE_RECT_CLASS = 'box-select-marquee-rect';

export function selectionFrameLabelClass(isDark: boolean): string {
    return `text-[13px] font-medium leading-none whitespace-nowrap pointer-events-auto select-none px-2 py-1 ${
        isDark ? 'text-white/90' : 'text-zinc-800/90'
    }`;
}

/** 与左侧工具栏 LeftToolbar 胶囊条底/描边一致（实色，无磨砂） */
export function leftToolbarSurfaceClass(isDark: boolean): string {
    return isDark ? 'bg-zinc-900 border-zinc-800' : 'bg-[#f6f6f6] border-zinc-200';
}

/**
 * 节点顶部圆弧胶囊：与上传节点顶栏一致的实色底。
 * 暗色在 `.node-wrapper` 内会被映射为 `--qiaodomayi-node-surface`（#1f1f1f）。
 */
export function canvasCapsuleToolbarClass(isDark: boolean): string {
    return `rounded-full border overflow-hidden ${leftToolbarSurfaceClass(isDark)}`;
}

/** 浮层条：h-12 / p-1 / 40px 圆钮。overflow 由 CSS 强制 visible，避免裁切光泽与 tooltip。 */
export function canvasFloatToolbarClass(isDark: boolean): string {
    return `input-node-fast-tooltip ${
        isDark ? 'input-node-fast-tooltip--dark' : 'input-node-fast-tooltip--light'
    } flex h-12 items-center gap-1 p-1 ${canvasCapsuleToolbarClass(isDark)}`;
}

/** 浮层圆钮：h-10 / rounded-full。悬停光泽由 [data-canvas-float-toolbar] CSS 绘制。 */
export function canvasFloatToolbarBtnClass(isDark: boolean, active = false, extra = ''): string {
    return `relative z-0 w-10 h-10 flex items-center justify-center rounded-full ${extra} ${
        active ? 'text-white' : isDark ? 'text-white/90' : 'text-zinc-700'
    }`.replace(/\s+/g, ' ').trim();
}

/** 工具组与标签/下载组之间的竖线：左右留白，避免贴住 40px 光泽圆。 */
export function canvasFloatToolbarDividerClass(isDark: boolean): string {
    return `w-px h-[18px] mx-2 shrink-0 self-center ${isDark ? 'bg-white/10' : 'bg-black/10'}`;
}

/** 预设分组色 → 低饱和高级氛围色（填充 / 描边 / 色块展示） */
const GROUP_FRAME_PALETTE: Record<
    string,
    {
        fillDark: string;
        fillLight: string;
        borderDark: string;
        borderLight: string;
        swatchDark: string;
        swatchLight: string;
    }
> = {
    '#ffffff': {
        fillDark: 'rgba(255, 255, 255, 0.045)',
        fillLight: 'rgba(0, 0, 0, 0.028)',
        borderDark: 'rgba(255, 255, 255, 0.2)',
        borderLight: 'rgba(0, 0, 0, 0.2)',
        swatchDark: '#525252',
        swatchLight: '#a3a3a3',
    },
    '#ef4444': {
        fillDark: 'rgba(58, 38, 38, 0.72)',
        fillLight: 'rgba(180, 120, 120, 0.1)',
        borderDark: 'rgba(108, 68, 68, 0.38)',
        borderLight: 'rgba(160, 90, 90, 0.22)',
        swatchDark: '#8b5050',
        swatchLight: '#c49090',
    },
    '#f97316': {
        fillDark: 'rgba(62, 42, 32, 0.7)',
        fillLight: 'rgba(190, 130, 100, 0.1)',
        borderDark: 'rgba(118, 72, 52, 0.36)',
        borderLight: 'rgba(170, 110, 80, 0.22)',
        swatchDark: '#946040',
        swatchLight: '#c89878',
    },
    '#eab308': {
        fillDark: 'rgba(52, 48, 28, 0.68)',
        fillLight: 'rgba(190, 170, 100, 0.1)',
        borderDark: 'rgba(108, 96, 52, 0.34)',
        borderLight: 'rgba(160, 140, 70, 0.22)',
        swatchDark: '#8a7840',
        swatchLight: '#c4b070',
    },
    '#22c55e': {
        fillDark: 'rgba(32, 48, 38, 0.68)',
        fillLight: 'rgba(110, 160, 130, 0.1)',
        borderDark: 'rgba(55, 95, 72, 0.36)',
        borderLight: 'rgba(90, 140, 110, 0.22)',
        swatchDark: '#4a7558',
        swatchLight: '#88b898',
    },
    '#06b6d4': {
        fillDark: 'rgba(28, 44, 52, 0.68)',
        fillLight: 'rgba(100, 150, 170, 0.1)',
        borderDark: 'rgba(50, 88, 102, 0.36)',
        borderLight: 'rgba(80, 130, 150, 0.22)',
        swatchDark: '#3d6878',
        swatchLight: '#78a8b8',
    },
    '#3b82f6': {
        fillDark: 'rgba(32, 40, 58, 0.68)',
        fillLight: 'rgba(110, 140, 190, 0.1)',
        borderDark: 'rgba(55, 75, 110, 0.36)',
        borderLight: 'rgba(90, 120, 170, 0.22)',
        swatchDark: '#4a6088',
        swatchLight: '#88a0c8',
    },
    '#8b5cf6': {
        fillDark: 'rgba(42, 36, 56, 0.68)',
        fillLight: 'rgba(150, 130, 190, 0.1)',
        borderDark: 'rgba(85, 72, 110, 0.36)',
        borderLight: 'rgba(120, 100, 160, 0.22)',
        swatchDark: '#645080',
        swatchLight: '#a090c0',
    },
};

function hexToRgb(hex: string): { r: number; g: number; b: number } | null {
    if (!/^#[0-9a-fA-F]{6}$/.test(hex)) return null;
    return {
        r: parseInt(hex.slice(1, 3), 16),
        g: parseInt(hex.slice(3, 5), 16),
        b: parseInt(hex.slice(5, 7), 16),
    };
}

/** 将高饱和 hex 转为低饱和 rgba 填充 */
function genericGroupFrameFill(hex: string, isDark: boolean): string {
    const rgb = hexToRgb(hex);
    if (!rgb) return isDark ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.03)';
    const mix = isDark ? 0.28 : 0.72;
    const r = Math.round(rgb.r * mix + (isDark ? 26 : 248) * (1 - mix));
    const g = Math.round(rgb.g * mix + (isDark ? 26 : 248) * (1 - mix));
    const b = Math.round(rgb.b * mix + (isDark ? 26 : 248) * (1 - mix));
    return `rgba(${r}, ${g}, ${b}, ${isDark ? 0.62 : 0.11})`;
}

function genericGroupFrameBorder(hex: string, isDark: boolean): string {
    const rgb = hexToRgb(hex);
    if (!rgb) return isDark ? 'rgba(255,255,255,0.14)' : 'rgba(0,0,0,0.1)';
    const mix = isDark ? 0.38 : 0.58;
    const r = Math.round(rgb.r * mix + (isDark ? 38 : 225) * (1 - mix));
    const g = Math.round(rgb.g * mix + (isDark ? 38 : 225) * (1 - mix));
    const b = Math.round(rgb.b * mix + (isDark ? 38 : 225) * (1 - mix));
    return `rgba(${r}, ${g}, ${b}, ${isDark ? 0.36 : 0.2})`;
}

function genericGroupSwatch(hex: string, isDark: boolean): string {
    const rgb = hexToRgb(hex);
    if (!rgb) return isDark ? '#525252' : '#a3a3a3';
    const mix = isDark ? 0.42 : 0.55;
    const r = Math.round(rgb.r * mix + (isDark ? 45 : 210) * (1 - mix));
    const g = Math.round(rgb.g * mix + (isDark ? 45 : 210) * (1 - mix));
    const b = Math.round(rgb.b * mix + (isDark ? 45 : 210) * (1 - mix));
    return `rgb(${r}, ${g}, ${b})`;
}

/** 打组氛围框内填充色（选中分组颜色后生效） */
export function groupFrameFillColor(color: string, isDark: boolean): string {
    const preset = GROUP_FRAME_PALETTE[color.toLowerCase()];
    if (preset) return isDark ? preset.fillDark : preset.fillLight;
    return genericGroupFrameFill(color, isDark);
}

export function groupFrameBorderColor(color: string, isDark: boolean): string {
    const preset = GROUP_FRAME_PALETTE[color.toLowerCase()];
    if (preset) return isDark ? preset.borderDark : preset.borderLight;
    if (color === '#ffffff') {
        return isDark ? 'rgba(255,255,255,0.2)' : 'rgba(0,0,0,0.2)';
    }
    return genericGroupFrameBorder(color, isDark);
}

/** 选中组框：2px 白 40% */
export function groupFrameSelectedBorderColor(color: string, isDark: boolean): string {
    if (color.toLowerCase() === '#ffffff') {
        return isDark ? 'rgba(255,255,255,0.4)' : 'rgba(0,0,0,0.4)';
    }
    return groupFrameBorderColor(color, isDark);
}

/** 悬停组框：白 35% */
export function groupFrameHoverBorderColor(color: string, isDark: boolean): string {
    if (color.toLowerCase() === '#ffffff') {
        return isDark ? 'rgba(255,255,255,0.35)' : 'rgba(0,0,0,0.35)';
    }
    return groupFrameBorderColor(color, isDark);
}

/** 颜色选择器 / 工具栏色块：低饱和展示色 */
export function groupColorSwatchDisplay(color: string, isDark: boolean): string {
    const preset = GROUP_FRAME_PALETTE[color.toLowerCase()];
    if (preset) return isDark ? preset.swatchDark : preset.swatchLight;
    return genericGroupSwatch(color, isDark);
}
