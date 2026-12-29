import type { MatteMedia } from '../imageMatte/imageMatte';

export type FrameBuffer = { data: Uint8ClampedArray; width: number; height: number };
export type TweenQuality = 'fast' | 'balanced' | 'fine';
export type TweenOptions = { count: number; quality: TweenQuality; bothWays: boolean; smooth: boolean; hardEdge: boolean; motionLimit: number };
export type TweenDraft = { start?: MatteMedia; end?: MatteMedia; options: TweenOptions };
export type TweenRecipe = { draft: TweenDraft; batchId: string; index: number; count: number };
export const MAX_TWEEN_EDGE = 512;
export const TWEEN_DEFAULTS: TweenOptions = { count: 1, quality: 'balanced', bothWays: true, smooth: true, hardEdge: false, motionLimit: 35 };
const TILE = 4;
const DEPTH = { fast: 2, balanced: 3, fine: 4 } as const;

const clamp = (value: unknown, min: number, max: number, fallback: number) => {
    const number = typeof value === 'number' ? value : Number(value);
    return Number.isFinite(number) ? Math.max(min, Math.min(max, Math.round(number))) : fallback;
};
const guard = (frame: FrameBuffer) => {
    if (!Number.isInteger(frame.width) || !Number.isInteger(frame.height) || frame.width < 1 || frame.height < 1 || frame.width > MAX_TWEEN_EDGE || frame.height > MAX_TWEEN_EDGE || frame.data.length !== frame.width * frame.height * 4) throw new Error(`两帧都需要在 ${MAX_TWEEN_EDGE}×${MAX_TWEEN_EDGE} 以内。`);
};

export function parseTweenDraft(raw: string | null): TweenDraft {
    let value: Partial<TweenDraft> = {};
    try { value = JSON.parse(raw || '{}') || {}; } catch { /* Empty draft. */ }
    const input = value.options || {} as Partial<TweenOptions>;
    const options: TweenOptions = { ...TWEEN_DEFAULTS };
    options.count = clamp(input.count, 1, 5, 1);
    options.motionLimit = clamp(input.motionLimit, 10, 80, 35);
    if (input.quality === 'fast' || input.quality === 'fine') options.quality = input.quality;
    options.bothWays = input.bothWays !== false;
    options.smooth = input.smooth !== false;
    options.hardEdge = input.hardEdge === true;
    const media = (slot: MatteMedia | undefined) => {
        if (!slot) return undefined;
        const stable = typeof slot.assetId === 'string' && slot.assetId || typeof slot.url === 'string' && /^(https?:|data:image\/|asset:)/.test(slot.url);
        if (!stable || !Number.isInteger(slot.width) || !Number.isInteger(slot.height) || slot.width < 1 || slot.height < 1 || slot.width > MAX_TWEEN_EDGE || slot.height > MAX_TWEEN_EDGE) return undefined;
        return { url: slot.url || '', assetId: slot.assetId, thumbnailUrl: slot.thumbnailUrl, name: slot.name || '帧', width: slot.width, height: slot.height };
    };
    return { start: media(value.start), end: media(value.end), options };
}

export function tweenProblem(draft: TweenDraft): string {
    if (!draft.start || !draft.end) return '请放入起始帧和结束帧。';
    if (draft.start.width !== draft.end.width || draft.start.height !== draft.end.height) return '两帧宽高必须相同。可以先用一键与精细处理把它们收成一样大。';
    return '';
}

const brightness = (frame: FrameBuffer) => {
    const values = new Float32Array(frame.width * frame.height);
    for (let index = 0, pixel = 0; pixel < frame.data.length; index += 1, pixel += 4) {
        const cover = frame.data[pixel + 3] / 255;
        values[index] = (0.299 * frame.data[pixel] + 0.587 * frame.data[pixel + 1] + 0.114 * frame.data[pixel + 2]) * cover;
    }
    return values;
};

const shrink = (values: Float32Array, width: number, height: number) => {
    const nextWidth = Math.max(1, width >> 1), nextHeight = Math.max(1, height >> 1), next = new Float32Array(nextWidth * nextHeight);
    for (let y = 0; y < nextHeight; y++) for (let x = 0; x < nextWidth; x++) {
        const x0 = Math.min(width - 1, x * 2), y0 = Math.min(height - 1, y * 2);
        const x1 = Math.min(width - 1, x0 + 1), y1 = Math.min(height - 1, y0 + 1);
        next[y * nextWidth + x] = (values[y0 * width + x0] + values[y0 * width + x1] + values[y1 * width + x0] + values[y1 * width + x1]) / 4;
    }
    return { values: next, width: nextWidth, height: nextHeight };
};

const read = (values: Float32Array, width: number, height: number, x: number, y: number) => {
    const cx = Math.max(0, Math.min(width - 1, x)), cy = Math.max(0, Math.min(height - 1, y));
    const x0 = Math.floor(cx), y0 = Math.floor(cy), x1 = Math.min(width - 1, x0 + 1), y1 = Math.min(height - 1, y0 + 1);
    const tx = cx - x0, ty = cy - y0;
    const top = values[y0 * width + x0] * (1 - tx) + values[y0 * width + x1] * tx;
    const bottom = values[y1 * width + x0] * (1 - tx) + values[y1 * width + x1] * tx;
    return top * (1 - ty) + bottom * ty;
};

const enlarge = (coarse: Float32Array, coarseColumns: number, coarseRows: number, coarseWidth: number, columns: number, rows: number, width: number) => {
    const lifted = new Float32Array(columns * rows * 2), scale = width / coarseWidth;
    for (let row = 0; row < rows; row++) {
        const gy = rows <= 1 ? 0 : row / (rows - 1) * Math.max(0, coarseRows - 1);
        const y0 = Math.min(coarseRows - 1, Math.floor(gy)), y1 = Math.min(coarseRows - 1, y0 + 1), ty = gy - y0;
        for (let column = 0; column < columns; column++) {
            const gx = columns <= 1 ? 0 : column / (columns - 1) * Math.max(0, coarseColumns - 1);
            const x0 = Math.min(coarseColumns - 1, Math.floor(gx)), x1 = Math.min(coarseColumns - 1, x0 + 1), tx = gx - x0;
            for (let channel = 0; channel < 2; channel++) {
                const upper = coarse[(y0 * coarseColumns + x0) * 2 + channel] * (1 - tx) + coarse[(y0 * coarseColumns + x1) * 2 + channel] * tx;
                const lower = coarse[(y1 * coarseColumns + x0) * 2 + channel] * (1 - tx) + coarse[(y1 * coarseColumns + x1) * 2 + channel] * tx;
                lifted[(row * columns + column) * 2 + channel] = (upper * (1 - ty) + lower * ty) * scale;
            }
        }
    }
    return lifted;
};

/** Tile search. Equal scores keep the previous guess, so flat areas stay still. */
const searchTiles = (source: Float32Array, target: Float32Array, width: number, height: number, radius: number, guess: Float32Array | null) => {
    const columns = Math.ceil(width / TILE), rows = Math.ceil(height / TILE), motion = new Float32Array(columns * rows * 2);
    const cost = (cx: number, cy: number, dx: number, dy: number) => {
        let total = 0;
        for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) {
            const x = cx + ox, y = cy + oy;
            if (x < 0 || y < 0 || x >= width || y >= height) continue;
            total += Math.abs(source[y * width + x] - read(target, width, height, x + dx, y + dy));
        }
        return total;
    };
    for (let row = 0; row < rows; row++) for (let column = 0; column < columns; column++) {
        const cx = Math.min(width - 1, column * TILE + 2), cy = Math.min(height - 1, row * TILE + 2);
        const slot = (row * columns + column) * 2;
        const originX = guess ? Math.round(guess[slot]) : 0, originY = guess ? Math.round(guess[slot + 1]) : 0;
        let best = cost(cx, cy, originX, originY), bestX = originX, bestY = originY;
        for (let dy = -radius; dy <= radius; dy++) for (let dx = -radius; dx <= radius; dx++) {
            if (!dx && !dy) continue;
            const next = cost(cx, cy, originX + dx, originY + dy);
            if (next < best) { best = next; bestX = originX + dx; bestY = originY + dy; }
        }
        motion[slot] = bestX;
        motion[slot + 1] = bestY;
    }
    return { motion, columns, rows, width };
};

const toPixels = (tiles: Float32Array, columns: number, rows: number, width: number, height: number) => {
    const field = new Float32Array(width * height * 2);
    for (let y = 0; y < height; y++) {
        const fy = Math.min(rows - 1, Math.max(0, y / TILE - 0.5)), y0 = Math.floor(fy), y1 = Math.min(rows - 1, y0 + 1), ty = fy - y0;
        for (let x = 0; x < width; x++) {
            const fx = Math.min(columns - 1, Math.max(0, x / TILE - 0.5)), x0 = Math.floor(fx), x1 = Math.min(columns - 1, x0 + 1), tx = fx - x0;
            for (let channel = 0; channel < 2; channel++) {
                const upper = tiles[(y0 * columns + x0) * 2 + channel] * (1 - tx) + tiles[(y0 * columns + x1) * 2 + channel] * tx;
                const lower = tiles[(y1 * columns + x0) * 2 + channel] * (1 - tx) + tiles[(y1 * columns + x1) * 2 + channel] * tx;
                field[(y * width + x) * 2 + channel] = upper * (1 - ty) + lower * ty;
            }
        }
    }
    return field;
};

export function measureMotion(from: FrameBuffer, to: FrameBuffer, depth: number): Float32Array {
    guard(from); guard(to);
    if (from.width !== to.width || from.height !== to.height) throw new Error('两帧宽高必须相同。');
    const stack = [{ values: brightness(from), width: from.width, height: from.height }];
    const other = [{ values: brightness(to), width: to.width, height: to.height }];
    while (stack.length < depth && stack[stack.length - 1].width >= 48 && stack[stack.length - 1].height >= 48) {
        stack.push(shrink(stack[stack.length - 1].values, stack[stack.length - 1].width, stack[stack.length - 1].height));
        other.push(shrink(other[other.length - 1].values, other[other.length - 1].width, other[other.length - 1].height));
    }
    let coarse: ReturnType<typeof searchTiles> | null = null;
    for (let level = stack.length - 1; level >= 0; level--) {
        const guess = coarse ? enlarge(coarse.motion, coarse.columns, coarse.rows, coarse.width, Math.ceil(stack[level].width / TILE), Math.ceil(stack[level].height / TILE), stack[level].width) : null;
        coarse = searchTiles(stack[level].values, other[level].values, stack[level].width, stack[level].height, coarse ? 2 : 6, guess);
    }
    return toPixels(coarse!.motion, coarse!.columns, coarse!.rows, from.width, from.height);
}

export function capMotion(field: Float32Array, limit: number) {
    const capped = new Float32Array(field.length);
    for (let index = 0; index < field.length; index += 2) {
        const length = Math.hypot(field[index], field[index + 1]);
        const scale = length > limit && length > 0 ? limit / length : 1;
        capped[index] = field[index] * scale;
        capped[index + 1] = field[index + 1] * scale;
    }
    return capped;
}

export function softenMotion(field: Float32Array, width: number, height: number) {
    const soft = new Float32Array(field.length);
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
        let sx = 0, sy = 0, count = 0;
        for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) {
            const nx = x + ox, ny = y + oy;
            if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
            sx += field[(ny * width + nx) * 2];
            sy += field[(ny * width + nx) * 2 + 1];
            count += 1;
        }
        soft[(y * width + x) * 2] = sx / count;
        soft[(y * width + x) * 2 + 1] = sy / count;
    }
    return soft;
}

const pull = (frame: FrameBuffer, field: Float32Array, scale: number, hardEdge: boolean) => {
    const { width, height, data } = frame, out = new Uint8ClampedArray(data.length);
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
        const motion = (y * width + x) * 2, sx = x - field[motion] * scale, sy = y - field[motion + 1] * scale;
        if (sx < 0 || sy < 0 || sx > width - 1 || sy > height - 1) continue;
        const target = (y * width + x) * 4;
        if (hardEdge) {
            const source = (Math.round(sy) * width + Math.round(sx)) * 4;
            out.set(data.subarray(source, source + 4), target);
            continue;
        }
        const x0 = Math.floor(sx), y0 = Math.floor(sy), x1 = Math.min(width - 1, x0 + 1), y1 = Math.min(height - 1, y0 + 1), tx = sx - x0, ty = sy - y0;
        for (let channel = 0; channel < 4; channel++) {
            const upper = data[(y0 * width + x0) * 4 + channel] * (1 - tx) + data[(y0 * width + x1) * 4 + channel] * tx;
            const lower = data[(y1 * width + x0) * 4 + channel] * (1 - tx) + data[(y1 * width + x1) * 4 + channel] * tx;
            out[target + channel] = Math.round(upper * (1 - ty) + lower * ty);
        }
    }
    return out;
};

const composite = (start: Uint8ClampedArray, end: Uint8ClampedArray, endWeight: number) => {
    const startWeight = 1 - endWeight, out = new Uint8ClampedArray(start.length);
    for (let index = 0; index < start.length; index += 4) {
        const startAlpha = start[index + 3] / 255 * startWeight, endAlpha = end[index + 3] / 255 * endWeight, alpha = startAlpha + endAlpha;
        if (alpha <= 0) continue;
        for (let channel = 0; channel < 3; channel++) out[index + channel] = Math.round((start[index + channel] * startAlpha + end[index + channel] * endAlpha) / alpha);
        out[index + 3] = Math.round(Math.min(1, alpha) * 255);
    }
    return out;
};

export function frameAt(start: FrameBuffer, end: FrameBuffer, alpha: number, forward: Float32Array, backward: Float32Array | null, hardEdge: boolean): FrameBuffer {
    const t = Math.max(0, Math.min(1, alpha));
    const fromStart = pull(start, forward, t, hardEdge);
    if (!backward) return { data: fromStart, width: start.width, height: start.height };
    const fromEnd = pull(end, backward, 1 - t, hardEdge);
    return { data: composite(fromStart, fromEnd, t), width: start.width, height: start.height };
}

export function tweenFrames(start: FrameBuffer, end: FrameBuffer, options: TweenOptions, progress?: (value: number) => void): FrameBuffer[] {
    guard(start); guard(end);
    if (start.width !== end.width || start.height !== end.height) throw new Error('两帧宽高必须相同。');
    const depth = DEPTH[options.quality] || DEPTH.balanced;
    let forward = measureMotion(start, end, depth);
    if (options.smooth) forward = softenMotion(forward, start.width, start.height);
    forward = capMotion(forward, Math.min(start.width, start.height) * options.motionLimit / 100);
    progress?.(options.bothWays ? 40 : 70);
    let backward: Float32Array | null = null;
    if (options.bothWays) {
        backward = measureMotion(end, start, depth);
        if (options.smooth) backward = softenMotion(backward, start.width, start.height);
        backward = capMotion(backward, Math.min(start.width, start.height) * options.motionLimit / 100);
        progress?.(70);
    }
    const frames: FrameBuffer[] = [];
    for (let index = 1; index <= options.count; index++) {
        frames.push(frameAt(start, end, index / (options.count + 1), forward, backward, options.hardEdge));
        progress?.(70 + Math.round(index / options.count * 25));
    }
    return frames;
}
