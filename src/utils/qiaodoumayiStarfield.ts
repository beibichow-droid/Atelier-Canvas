/** 生成中星光点阵：关键帧、四臂延迟、512 星上限、全局 rAF。 */
import { getCanvasPanning, getCanvasZooming, subscribeCanvasPanActivity, subscribeCanvasZoomActivity } from './canvasDragState';

export const STAR_CYCLE_SECONDS = 2.65;
export const STAR_DRAW_SIZE = 12;
export const MAX_STARS = 512;
export const DEFAULT_SPACING = 29;
export const STAR_GRID_INSET = 18.5;
export const MAX_FRAME_DELTA_MS = 64;
export const STATIC_STAR = { alpha: 0.12, scale: 0.78 } as const;

export const STAR_KEYFRAMES = [
    { alpha: 0, progress: 0, scale: 0.62 },
    { alpha: 0, progress: 0.08, scale: 0.62 },
    { alpha: 0.12, progress: 0.17, scale: 0.78 },
    { alpha: 0.48, progress: 0.32, scale: 1 },
    { alpha: 0.18, progress: 0.62, scale: 0.94 },
    { alpha: 0.04, progress: 0.82, scale: 0.74 },
    { alpha: 0, progress: 1, scale: 0.62 },
] as const;

export type StarKeyframe = (typeof STAR_KEYFRAMES)[number];

export type StarPlan = {
    bitmapHeight: number;
    bitmapWidth: number;
    logicalHeight: number;
    logicalWidth: number;
    spacing: number;
    stars: Array<{ delaySeconds: number; x: number; y: number }>;
};

export function cubicBezierEase(x: number): number {
    let t = x;
    for (let i = 0; i < 5; i += 1) {
        const oneMinusT = 1 - t;
        const xAt = 3 * oneMinusT * t * t * 0.58 + t * t * t;
        const dxAt = 6 * oneMinusT * t * 0.58 + 3 * t * t * 0.42;
        if (dxAt <= 1e-6) break;
        t = Math.min(1, Math.max(0, t - (xAt - x) / dxAt));
    }
    return 3 * (1 - t) * t * t + t * t * t;
}

export function lerp(from: number, to: number, ratio: number): number {
    return from + (to - from) * ratio;
}

export function resolveStarFrame(
    elapsedSeconds: number,
    delaySeconds: number,
): { alpha: number; scale: number } {
    const since = elapsedSeconds - delaySeconds;
    if (since < 0) return { alpha: 0, scale: 0.68 };
    const progress = (since % STAR_CYCLE_SECONDS) / STAR_CYCLE_SECONDS;
    for (let i = 1; i < STAR_KEYFRAMES.length; i += 1) {
        const next = STAR_KEYFRAMES[i];
        if (progress > next.progress) continue;
        const prev = STAR_KEYFRAMES[i - 1];
        const eased = cubicBezierEase((progress - prev.progress) / (next.progress - prev.progress));
        return {
            alpha: lerp(prev.alpha, next.alpha, eased),
            scale: lerp(prev.scale, next.scale, eased),
        };
    }
    return { alpha: 0, scale: 0.62 };
}

const finiteOr = (v: number, fallback: number) => (Number.isFinite(v) ? v : fallback);
const positiveOr1 = (v: number) => Math.max(1, finiteOr(v, 1));

export function countAlong(length: number, spacing: number): number {
    return Math.max(0, Math.ceil((length - STAR_GRID_INSET) / spacing));
}

export function resolveSpacing(width: number, height: number): number {
    if (MAX_STARS >= countAlong(width, DEFAULT_SPACING) * countAlong(height, DEFAULT_SPACING)) {
        return DEFAULT_SPACING;
    }
    let lo = DEFAULT_SPACING;
    let hi = Math.max(DEFAULT_SPACING, width, height);
    for (let i = 0; i < 48; i += 1) {
        const mid = (lo + hi) / 2;
        if (MAX_STARS >= countAlong(width, mid) * countAlong(height, mid)) hi = mid;
        else lo = mid;
    }
    return hi;
}

export function resolveStarDelaySeconds(
    px: number,
    py: number,
    centerX: number,
    centerY: number,
    halfDiagonal: number,
): number {
    const dx = px - centerX;
    const dy = py - centerY;
    const modulation = 0.55 + 0.5 * ((Math.cos(4 * (Math.atan2(dy, dx) - 0.72)) + 1) / 2) ** 2.2;
    const radial = Math.hypot(dx, dy) / (halfDiagonal * modulation);
    return Math.round(1000 * (STAR_CYCLE_SECONDS * Math.min(radial, 1.15) * 0.62)) / 1000;
}

export function resolveBitmapScale(width: number, height: number, devicePixelRatio: number): number {
    const dpr = Math.min(2, Math.max(1, finiteOr(devicePixelRatio, 1)));
    return Math.min(dpr, 2048 / width, 2048 / height, Math.sqrt(2097152 / (width * height)));
}

export function planStarField(
    logicalWidth: number,
    logicalHeight: number,
    devicePixelRatio: number,
): StarPlan {
    const width = positiveOr1(logicalWidth);
    const height = positiveOr1(logicalHeight);
    const spacing = resolveSpacing(width, height);
    const cols = countAlong(width, spacing);
    const rows = countAlong(height, spacing);
    const centerX = 0.5 * width;
    const centerY = 0.5 * height;
    const halfDiagonal = Math.hypot(0.5 * width, 0.5 * height);
    const stars: StarPlan['stars'] = [];
    for (let row = 0; row < rows; row += 1) {
        const y = STAR_GRID_INSET + row * spacing;
        for (let col = 0; col < cols; col += 1) {
            const x = STAR_GRID_INSET + col * spacing;
            stars.push({
                delaySeconds: resolveStarDelaySeconds(x, y, centerX, centerY, halfDiagonal),
                x,
                y,
            });
        }
    }
    const scale = resolveBitmapScale(width, height, devicePixelRatio);
    return {
        bitmapHeight: Math.max(1, Math.floor(height * scale)),
        bitmapWidth: Math.max(1, Math.floor(width * scale)),
        logicalHeight: height,
        logicalWidth: width,
        spacing,
        stars,
    };
}

const STAR_PATH: ReadonlyArray<
    | ['moveTo', number, number]
    | ['lineTo', number, number]
    | ['bezierCurveTo', number, number, number, number, number, number]
    | ['closePath']
> = [
    ['moveTo', 10.5789, 6.59777],
    ['bezierCurveTo', 10.5764, 6.4234, 10.4558, 6.27331, 10.2807, 6.23039],
    ['bezierCurveTo', 7.93679, 5.65455, 6.69041, 4.27062, 6.28756, 1.26855],
    ['bezierCurveTo', 6.28683, 1.26291, 6.2856, 1.25726, 6.28437, 1.25187],
    ['bezierCurveTo', 6.26742, 1.11012, 6.14681, 1, 6.00016, 1],
    ['bezierCurveTo', 5.85352, 1, 5.73291, 1.10987, 5.71596, 1.25187],
    ['bezierCurveTo', 5.71473, 1.25751, 5.7135, 1.26291, 5.71277, 1.26855],
    ['bezierCurveTo', 5.30992, 4.27062, 4.06354, 5.65455, 1.71965, 6.23039],
    ['bezierCurveTo', 1.54476, 6.27307, 1.42415, 6.4234, 1.42144, 6.59777],
    ['lineTo', 1.42144, 6.61396],
    ['bezierCurveTo', 1.41825, 6.79888, 1.54746, 6.96344, 1.73414, 7.01224],
    ['bezierCurveTo', 3.3846, 7.44142, 5.15983, 8.44792, 5.68378, 10.0229],
    ['bezierCurveTo', 5.72701, 10.1529, 5.85008, 10.2446, 5.99083, 10.25],
    ['bezierCurveTo', 5.99378, 10.25, 6.00581, 10.25, 6.00901, 10.25],
    ['bezierCurveTo', 6.15001, 10.2446, 6.27282, 10.1529, 6.31606, 10.0229],
    ['bezierCurveTo', 6.84001, 8.44792, 8.61524, 7.44142, 10.2657, 7.01224],
    ['bezierCurveTo', 10.4526, 6.96344, 10.5818, 6.79888, 10.5786, 6.61396],
    ['lineTo', 10.5786, 6.59777],
    ['lineTo', 10.5789, 6.59777],
    ['closePath'],
];

const spriteCache = new Map<string, HTMLCanvasElement>();

export function getStarSprite(scale: number, color: string): HTMLCanvasElement | null {
    if (typeof document === 'undefined') return null;
    const key = `${scale}:${color}`;
    const cached = spriteCache.get(key);
    if (cached) return cached;
    const size = Math.max(1, Math.ceil(STAR_DRAW_SIZE * scale));
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    ctx.translate(6, 6);
    ctx.scale(7 / 12, 7 / 12);
    ctx.translate(-6, -6);
    ctx.fillStyle = color;
    ctx.beginPath();
    for (const cmd of STAR_PATH) {
        if (cmd[0] === 'moveTo') ctx.moveTo(cmd[1], cmd[2]);
        else if (cmd[0] === 'lineTo') ctx.lineTo(cmd[1], cmd[2]);
        else if (cmd[0] === 'bezierCurveTo') {
            ctx.bezierCurveTo(cmd[1], cmd[2], cmd[3], cmd[4], cmd[5], cmd[6]);
        } else ctx.closePath();
    }
    ctx.fill();
    spriteCache.set(key, canvas);
    return canvas;
}

export function drawStarField(
    ctx: CanvasRenderingContext2D,
    plan: StarPlan,
    elapsedSeconds: number,
    options?: { staticFrame?: boolean; color?: string },
): void {
    const scale = plan.bitmapWidth / plan.logicalWidth;
    const sprite = getStarSprite(scale, options?.color ?? '#ffffff');
    ctx.clearRect(0, 0, plan.bitmapWidth, plan.bitmapHeight);
    if (!sprite) return;
    for (const star of plan.stars) {
        const frame = options?.staticFrame
            ? STATIC_STAR
            : resolveStarFrame(elapsedSeconds, star.delaySeconds);
        if (frame.alpha <= 0) continue;
        const size = STAR_DRAW_SIZE * frame.scale * scale;
        ctx.globalAlpha = frame.alpha;
        ctx.drawImage(sprite, star.x * scale - size / 2, star.y * scale - size / 2, size, size);
    }
    ctx.globalAlpha = 1;
}

type SchedulerClient = {
    elapsedMs: number;
    render: (elapsedMs: number) => void;
    started: boolean;
};

class FrameScheduler {
    private readonly clients = new Map<number, SchedulerClient>();
    private frameId = 0;
    private lastTimestamp: number | null = null;
    private nextClientId = 1;
    private stopActivity?: () => void;

    register(render: (elapsedMs: number) => void, elapsedMs = 0): () => void {
        const id = this.nextClientId++;
        this.clients.set(id, { elapsedMs, render, started: elapsedMs > 0 });
        if (!this.stopActivity) {
            const stopPan = subscribeCanvasPanActivity(this.syncActivity);
            const stopZoom = subscribeCanvasZoomActivity(this.syncActivity);
            this.stopActivity = () => { stopPan(); stopZoom(); };
        }
        // 手势中刚挂载的节点也要有静态生成提示。
        if (getCanvasPanning() || getCanvasZooming()) render(elapsedMs);
        this.requestFrame();
        let done = false;
        return () => {
            if (done) return;
            done = true;
            this.clients.delete(id);
            if (this.clients.size === 0) {
                if (this.frameId) cancelAnimationFrame(this.frameId);
                this.frameId = 0;
                this.lastTimestamp = null;
                this.stopActivity?.();
                this.stopActivity = undefined;
            }
        };
    }

    private requestFrame(): void {
        if (!this.frameId && this.clients.size !== 0 && !getCanvasPanning() && !getCanvasZooming()) {
            this.frameId = requestAnimationFrame(this.drawFrame);
        }
    }

    private readonly syncActivity = (): void => {
        if (getCanvasPanning() || getCanvasZooming()) {
            if (this.frameId) cancelAnimationFrame(this.frameId);
            this.frameId = 0;
            this.lastTimestamp = null;
        } else this.requestFrame();
    };

    private readonly drawFrame = (timestamp: number): void => {
        this.frameId = 0;
        let delta = 0;
        if (this.lastTimestamp !== null) {
            delta = Math.min(MAX_FRAME_DELTA_MS, Math.max(0, timestamp - this.lastTimestamp));
        }
        this.lastTimestamp = timestamp;
        for (const client of [...this.clients.values()]) {
            if (client.started) client.elapsedMs += delta;
            else client.started = true;
            client.render(client.elapsedMs);
        }
        if (this.clients.size > 0) this.requestFrame();
        else this.lastTimestamp = null;
    };
}

let scheduler: FrameScheduler | null = null;

export function registerQiaodoumayiStarFieldClient(
    render: (elapsedMs: number) => void,
    elapsedMs = 0,
): () => void {
    if (typeof requestAnimationFrame === 'undefined') return () => {};
    if (!scheduler) scheduler = new FrameScheduler();
    return scheduler.register(render, elapsedMs);
}

export function resolveBorderBegin(elapsedSeconds: number, capSeconds = 20): string {
    const elapsed = Math.min(capSeconds, Math.max(0, elapsedSeconds));
    return elapsed === 0 ? '0s' : `-${elapsed}s`;
}
