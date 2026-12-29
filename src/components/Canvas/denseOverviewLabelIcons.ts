import { resolveInputImageHeaderKind } from './nodeTitleLabels';

export type DenseOverviewIconKey =
    | 'image'
    | 'palette'
    | 'video'
    | 'eye'
    | 'music'
    | 'audio-lines'
    | 'text'
    | 'scissors'
    | 'layout-grid'
    | 'table'
    | 'pencil'
    | 'bot'
    | 'cloud'
    | 'workflow'
    | 'git-compare'
    | 'grid-3x3'
    | 'globe'
    | 'sparkles'
    | 'maximize'
    | 'save'
    | 'orbit'
    | 'box'
    | 'boxes'
    | 'upload'
    | 'clapperboard';

type IconPrimitive =
    | { kind: 'path'; d: string }
    | { kind: 'rect'; x: number; y: number; w: number; h: number; rx?: number; ry?: number }
    | { kind: 'circle'; cx: number; cy: number; r: number; fillCurrent?: boolean }
    | { kind: 'line'; x1: number; y1: number; x2: number; y2: number }
    | { kind: 'polyline'; points: readonly number[] };

/**
 * 与 `nodeTitleIcon.tsx`（lucide-react 0.468.0）保持逐图元一致。
 * 用 Canvas 矢量路径绘制，无需运行时序列化 SVG 或异步 Image 解码，任意 DPR 下都清晰。
 */
const ICON_PRIMITIVES: Record<DenseOverviewIconKey, readonly IconPrimitive[]> = {
    image: [
        { kind: 'rect', x: 3, y: 3, w: 18, h: 18, rx: 2, ry: 2 },
        { kind: 'circle', cx: 9, cy: 9, r: 2 },
        { kind: 'path', d: 'm21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21' },
    ],
    palette: [
        { kind: 'circle', cx: 13.5, cy: 6.5, r: 0.5, fillCurrent: true },
        { kind: 'circle', cx: 17.5, cy: 10.5, r: 0.5, fillCurrent: true },
        { kind: 'circle', cx: 8.5, cy: 7.5, r: 0.5, fillCurrent: true },
        { kind: 'circle', cx: 6.5, cy: 12.5, r: 0.5, fillCurrent: true },
        {
            kind: 'path',
            d: 'M12 2C6.5 2 2 6.5 2 12s4.5 10 10 10c.926 0 1.648-.746 1.648-1.688 0-.437-.18-.835-.437-1.125-.29-.289-.438-.652-.438-1.125a1.64 1.64 0 0 1 1.668-1.668h1.996c3.051 0 5.555-2.503 5.555-5.554C21.965 6.012 17.461 2 12 2z',
        },
    ],
    video: [
        { kind: 'path', d: 'm16 13 5.223 3.482a.5.5 0 0 0 .777-.416V7.87a.5.5 0 0 0-.752-.432L16 10.5' },
        { kind: 'rect', x: 2, y: 6, w: 14, h: 12, rx: 2 },
    ],
    eye: [
        {
            kind: 'path',
            d: 'M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0',
        },
        { kind: 'circle', cx: 12, cy: 12, r: 3 },
    ],
    music: [
        { kind: 'path', d: 'M9 18V5l12-2v13' },
        { kind: 'circle', cx: 6, cy: 18, r: 3 },
        { kind: 'circle', cx: 18, cy: 16, r: 3 },
    ],
    'audio-lines': [
        { kind: 'path', d: 'M2 10v3' },
        { kind: 'path', d: 'M6 6v11' },
        { kind: 'path', d: 'M10 3v18' },
        { kind: 'path', d: 'M14 8v7' },
        { kind: 'path', d: 'M18 5v13' },
        { kind: 'path', d: 'M22 10v3' },
    ],
    text: [
        { kind: 'path', d: 'M17 6.1H3' },
        { kind: 'path', d: 'M21 12.1H3' },
        { kind: 'path', d: 'M15.1 18H3' },
    ],
    scissors: [
        { kind: 'circle', cx: 6, cy: 6, r: 3 },
        { kind: 'path', d: 'M8.12 8.12 12 12' },
        { kind: 'path', d: 'M20 4 8.12 15.88' },
        { kind: 'circle', cx: 6, cy: 18, r: 3 },
        { kind: 'path', d: 'M14.8 14.8 20 20' },
    ],
    'layout-grid': [
        { kind: 'rect', x: 3, y: 3, w: 7, h: 7, rx: 1 },
        { kind: 'rect', x: 14, y: 3, w: 7, h: 7, rx: 1 },
        { kind: 'rect', x: 14, y: 14, w: 7, h: 7, rx: 1 },
        { kind: 'rect', x: 3, y: 14, w: 7, h: 7, rx: 1 },
    ],
    table: [
        { kind: 'path', d: 'M12 3v18' },
        { kind: 'rect', x: 3, y: 3, w: 18, h: 18, rx: 2 },
        { kind: 'path', d: 'M3 9h18' },
        { kind: 'path', d: 'M3 15h18' },
    ],
    pencil: [
        {
            kind: 'path',
            d: 'M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z',
        },
        { kind: 'path', d: 'm15 5 4 4' },
    ],
    bot: [
        { kind: 'path', d: 'M12 8V4H8' },
        { kind: 'rect', x: 4, y: 8, w: 16, h: 12, rx: 2 },
        { kind: 'path', d: 'M2 14h2' },
        { kind: 'path', d: 'M20 14h2' },
        { kind: 'path', d: 'M15 13v2' },
        { kind: 'path', d: 'M9 13v2' },
    ],
    cloud: [{ kind: 'path', d: 'M17.5 19H9a7 7 0 1 1 6.71-9h1.79a4.5 4.5 0 1 1 0 9Z' }],
    workflow: [
        { kind: 'rect', x: 3, y: 3, w: 8, h: 8, rx: 2 },
        { kind: 'path', d: 'M7 11v4a2 2 0 0 0 2 2h4' },
        { kind: 'rect', x: 13, y: 13, w: 8, h: 8, rx: 2 },
    ],
    'git-compare': [
        { kind: 'circle', cx: 18, cy: 18, r: 3 },
        { kind: 'circle', cx: 6, cy: 6, r: 3 },
        { kind: 'path', d: 'M13 6h3a2 2 0 0 1 2 2v7' },
        { kind: 'path', d: 'M11 18H8a2 2 0 0 1-2-2V9' },
    ],
    'grid-3x3': [
        { kind: 'rect', x: 3, y: 3, w: 18, h: 18, rx: 2 },
        { kind: 'path', d: 'M3 9h18' },
        { kind: 'path', d: 'M3 15h18' },
        { kind: 'path', d: 'M9 3v18' },
        { kind: 'path', d: 'M15 3v18' },
    ],
    globe: [
        { kind: 'circle', cx: 12, cy: 12, r: 10 },
        { kind: 'path', d: 'M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20' },
        { kind: 'path', d: 'M2 12h20' },
    ],
    'maximize': [
        { kind: 'path', d: 'M8 3H5a2 2 0 0 0-2 2v3' },
        { kind: 'path', d: 'M21 8V5a2 2 0 0 0-2-2h-3' },
        { kind: 'path', d: 'M3 16v3a2 2 0 0 0 2 2h3' },
        { kind: 'path', d: 'M16 21h3a2 2 0 0 0 2-2v-3' },
    ],
    sparkles: [
        {
            kind: 'path',
            d: 'M9.937 15.5A2 2 0 0 0 8.5 14.063l-6.135-1.582a.5.5 0 0 1 0-.962L8.5 9.936A2 2 0 0 0 9.937 8.5l1.582-6.135a.5.5 0 0 1 .963 0L14.063 8.5A2 2 0 0 0 15.5 9.937l6.135 1.581a.5.5 0 0 1 0 .964L15.5 14.063a2 2 0 0 0-1.437 1.437l-1.582 6.135a.5.5 0 0 1-.963 0z',
        },
        { kind: 'path', d: 'M20 3v4' },
        { kind: 'path', d: 'M22 5h-4' },
        { kind: 'path', d: 'M4 17v2' },
        { kind: 'path', d: 'M5 18H3' },
    ],
    save: [
        {
            kind: 'path',
            d: 'M15.2 3a2 2 0 0 1 1.4.6l3.8 3.8a2 2 0 0 1 .6 1.4V19a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z',
        },
        { kind: 'path', d: 'M17 21v-7a1 1 0 0 0-1-1H8a1 1 0 0 0-1 1v7' },
        { kind: 'path', d: 'M7 3v4a1 1 0 0 0 1 1h7' },
    ],
    orbit: [
        { kind: 'circle', cx: 12, cy: 12, r: 3 },
        { kind: 'circle', cx: 19, cy: 5, r: 2 },
        { kind: 'circle', cx: 5, cy: 19, r: 2 },
        { kind: 'path', d: 'M10.4 21.9a10 10 0 0 0 9.941-15.416' },
        { kind: 'path', d: 'M13.5 2.1a10 10 0 0 0-9.841 15.416' },
    ],
    box: [
        {
            kind: 'path',
            d: 'M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z',
        },
        { kind: 'path', d: 'm3.3 7 8.7 5 8.7-5' },
        { kind: 'path', d: 'M12 22V12' },
    ],
    boxes: [
        {
            kind: 'path',
            d: 'M2.97 12.92A2 2 0 0 0 2 14.63v3.24a2 2 0 0 0 .97 1.71l3 1.8a2 2 0 0 0 2.06 0L12 19v-5.5l-5-3-4.03 2.42Z',
        },
        { kind: 'path', d: 'm7 16.5-4.74-2.85' },
        { kind: 'path', d: 'm7 16.5 5-3' },
        { kind: 'path', d: 'M7 16.5v5.17' },
        {
            kind: 'path',
            d: 'M12 13.5V19l3.97 2.38a2 2 0 0 0 2.06 0l3-1.8a2 2 0 0 0 .97-1.71v-3.24a2 2 0 0 0-.97-1.71L17 10.5l-5 3Z',
        },
        { kind: 'path', d: 'm17 16.5-5-3' },
        { kind: 'path', d: 'm17 16.5 4.74-2.85' },
        { kind: 'path', d: 'M17 16.5v5.17' },
        {
            kind: 'path',
            d: 'M7.97 4.42A2 2 0 0 0 7 6.13v4.37l5 3 5-3V6.13a2 2 0 0 0-.97-1.71l-3-1.8a2 2 0 0 0-2.06 0l-3 1.8Z',
        },
        { kind: 'path', d: 'M12 8 7.26 5.15' },
        { kind: 'path', d: 'm12 8 4.74-2.85' },
        { kind: 'path', d: 'M12 13.5V8' },
    ],
    upload: [
        { kind: 'path', d: 'M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4' },
        { kind: 'polyline', points: [17, 8, 12, 3, 7, 8] },
        { kind: 'line', x1: 12, y1: 3, x2: 12, y2: 15 },
    ],
    clapperboard: [
        {
            kind: 'path',
            d: 'M20.2 6 3 11l-.9-2.4c-.3-1.1.3-2.2 1.3-2.5l13.5-4c1.1-.3 2.2.3 2.5 1.3Z',
        },
        { kind: 'path', d: 'm6.2 5.3 3.1 3.9' },
        { kind: 'path', d: 'm12.4 3.4 3.1 4' },
        { kind: 'path', d: 'M3 11h18v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z' },
    ],
};

/** 与 `canvasNodeMenuTypeIcon` 分支一一对应。 */
export function resolveDenseOverviewIconKey(node: {
    type: string;
    content?: string;
    settings?: Record<string, unknown>;
}): DenseOverviewIconKey | null {
    switch (node.type) {
        case 'input-image': {
            const kind = resolveInputImageHeaderKind(node);
            if (kind === 'video') return 'video';
            if (kind === 'audio') return 'music';
            if (kind === 'image') return 'image';
            return 'upload';
        }
        case 'text-node':
        case 'script-parse':
            return 'text';
        case 'video-input':
        case 'gen-video':
        case 'motion-control':
        case 'video-relight':
            return 'video';
        case 'video-analyze':
        case 'video-timeline':
        case 'inpaint-crop':
        case 'inpaint-stitch':
            return 'scissors';
        case 'shot-breakdown':
        case 'previs-stage':
            return 'clapperboard';
        case 'storyboard-node':
        case 'storyboard-chart-node':
            return 'layout-grid';
        case 'table-editor-node':
            return 'table';
        case 'doodle-canvas':
            return 'pencil';
        case 'director-3d':
            return 'orbit';
        case 'gen-3d':
        case 'three-d-studio':
            return 'box';
        case 'world-3d':
            return 'boxes';
        case 'gen-image':
            return 'palette';
        case 'gen-music':
        case 'gen-speech':
            return 'audio-lines';
        case 'custom-agent':
            return 'bot';
        case 'rh-app':
            return 'cloud';
        case 'rh-comfy':
            return 'workflow';
        case 'image-compare':
            return 'git-compare';
        case 'image-tile':
            return 'grid-3x3';
        case 'global-perspective':
            return 'globe';
        case 'image-upscale':
            return 'maximize';
        case 'image-wash':
        case 'jimeng-super-resolution':
            return 'sparkles';
        case 'topaz-upscale':
            return (node.settings as { superResMode?: string } | undefined)?.superResMode === 'video'
                ? 'video'
                : 'image';
        case 'fal-rembg':
        case 'virtual-try-on':
            return 'image';
        case 'preview':
            return 'eye';
        case 'local-save':
            return 'save';
        default:
            return null;
    }
}

const path2DCache = new Map<string, Path2D>();

function getCachedPath2D(d: string): Path2D | null {
    if (typeof Path2D !== 'function') return null;
    let cached = path2DCache.get(d);
    if (!cached) {
        cached = new Path2D(d);
        path2DCache.set(d, cached);
    }
    return cached;
}

export function traceRoundedRect(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    w: number,
    h: number,
    rx: number,
    ry: number,
): void {
    const rX = Math.max(0, Math.min(rx, w / 2));
    const rY = Math.max(0, Math.min(ry, h / 2));
    if (rX === 0 && rY === 0) {
        ctx.rect(x, y, w, h);
        return;
    }
    ctx.moveTo(x + rX, y);
    ctx.lineTo(x + w - rX, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + rY);
    ctx.lineTo(x + w, y + h - rY);
    ctx.quadraticCurveTo(x + w, y + h, x + w - rX, y + h);
    ctx.lineTo(x + rX, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - rY);
    ctx.lineTo(x, y + rY);
    ctx.quadraticCurveTo(x, y, x + rX, y);
    ctx.closePath();
}

/** 在指定 CSS 像素矩形内绘制 lucide 图标（viewBox 24x24, strokeWidth 1.75）。 */
export function drawDenseOverviewIcon(
    ctx: CanvasRenderingContext2D,
    iconKey: DenseOverviewIconKey,
    x: number,
    y: number,
    size: number,
    color: string,
): void {
    const primitives = ICON_PRIMITIVES[iconKey];
    if (!primitives) return;
    const scale = size / 24;
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(scale, scale);
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = 1.75;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    for (let i = 0; i < primitives.length; i++) {
        const p = primitives[i];
        if (p.kind === 'path') {
            const path = getCachedPath2D(p.d);
            if (path) ctx.stroke(path);
            continue;
        }
        ctx.beginPath();
        if (p.kind === 'rect') {
            traceRoundedRect(ctx, p.x, p.y, p.w, p.h, p.rx ?? 0, p.ry ?? p.rx ?? 0);
            ctx.stroke();
        } else if (p.kind === 'circle') {
            ctx.arc(p.cx, p.cy, p.r, 0, Math.PI * 2);
            if (p.fillCurrent) ctx.fill();
            ctx.stroke();
        } else if (p.kind === 'line') {
            ctx.moveTo(p.x1, p.y1);
            ctx.lineTo(p.x2, p.y2);
            ctx.stroke();
        } else if (p.kind === 'polyline') {
            if (p.points.length >= 2) {
                ctx.moveTo(p.points[0], p.points[1]);
                for (let j = 2; j < p.points.length; j += 2) {
                    ctx.lineTo(p.points[j], p.points[j + 1]);
                }
                ctx.stroke();
            }
        }
    }
    ctx.restore();
}
