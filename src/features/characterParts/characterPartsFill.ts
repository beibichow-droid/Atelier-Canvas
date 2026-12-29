import type { CutLayer } from './characterParts';

type Rgb = [number, number, number];
const magenta: Rgb = [255, 0, 255];
const closeTo = (rgba: Uint8ClampedArray, i: number, color: Rgb, tolerance: number) =>
    Math.max(Math.abs(rgba[i] - color[0]), Math.abs(rgba[i + 1] - color[1]), Math.abs(rgba[i + 2] - color[2])) <= tolerance;

export function partGuideMarker(rgba: Uint8ClampedArray): Rgb {
    const colors: Rgb[] = [magenta, [0, 255, 48], [0, 225, 255], [255, 150, 0]];
    const counts = colors.map(color => {
        let count = 0;
        for (let i = 0; i < rgba.length; i += 4) if (rgba[i + 3] && closeTo(rgba, i, color, 52)) count++;
        return count;
    });
    return colors[counts.indexOf(Math.min(...counts))];
}

// Flood from all seeds, optionally only as far as a narrow strip around them.
function grow(labels: Uint8Array, width: number, candidate: number, reached: number, queue: Int32Array, steps = Infinity, second = candidate) {
    let head = 0, end = 0;
    for (let p = 0; p < labels.length; p++) if (labels[p] === reached) queue[end++] = p;
    const seeds = end;
    function visit(p: number) {
        if (labels[p] === candidate || labels[p] === second) { labels[p] = reached; queue[end++] = p; }
    }
    function neighbors(p: number) {
        const x = p % width;
        if (x) visit(p - 1);
        if (x + 1 < width) visit(p + 1);
        if (p >= width) visit(p - width);
        if (p + width < labels.length) visit(p + width);
    }
    for (let level = 0; head < end && level < steps; level++) {
        const stop = end;
        while (head < stop) neighbors(queue[head++]);
    }
    return end - seeds;
}

/** Continue short occluded strips of slender, flat-colored artwork using the actual colored cross-sections. */
export function extendNarrowPart(layer: CutLayer): Uint8ClampedArray | null {
    const { width, height, rgba, hidden, missing } = layer;
    if (!missing) return null;
    const palette = new Uint32Array(4096);
    let count = 0, sumX = 0, sumY = 0, sumXX = 0, sumXY = 0, sumYY = 0;
    for (let p = 0; p < hidden.length; p++) {
        const i = p * 4;
        if (rgba[i + 3] < 192) continue;
        const x = p % width, y = Math.floor(p / width);
        count++; sumX += x; sumY += y; sumXX += x * x; sumXY += x * y; sumYY += y * y;
        palette[(rgba[i] >> 4) * 256 + (rgba[i + 1] >> 4) * 16 + (rgba[i + 2] >> 4)]++;
    }
    if (!count || missing > count * .30) return null;
    const xx = sumXX / count - (sumX / count) ** 2, yy = sumYY / count - (sumY / count) ** 2;
    const xy = sumXY / count - sumX * sumY / (count * count), spread = Math.hypot(xx - yy, 2 * xy);
    const minor = (xx + yy - spread) / 2, major = (xx + yy + spread) / 2;
    if (minor < 1 || major < 8 * minor) return null;
    if (palette.sort().slice(-5).reduce((a, b) => a + b, 0) < count * .90) return null;

    // Every missing pixel must be a short, connected walk from visible paint.
    const radius = Math.min(32, Math.ceil(2 * Math.sqrt(minor)));
    const labels = hidden.map((h, p) => h ? 1 : rgba[p * 4 + 3] >= 192 ? 2 : 0);
    if (grow(labels, width, 1, 2, new Int32Array(hidden.length), Math.ceil(radius * Math.SQRT2)) !== missing) return null;

    const axis = Math.atan2(2 * xy, xx - yy) / 2, inset = Math.max(1, Math.round(Math.sqrt(minor) * .38));
    const offsets: { x: number; y: number; innerX: number; innerY: number }[] = [];
    for (let d = 1; d <= radius; d++) {
        for (const angle of [axis, axis - .10, axis + .10]) for (const sign of [-1, 1]) {
            const dx = sign * Math.cos(angle), dy = sign * Math.sin(angle);
            offsets.push({ x: Math.round(d * dx), y: Math.round(d * dy), innerX: Math.round((d + inset) * dx), innerY: Math.round((d + inset) * dy) });
        }
    }
    const result = rgba.slice();
    let painted = 0;
    for (let p = 0; p < hidden.length; p++) if (hidden[p]) {
        const x = p % width, y = Math.floor(p / width);
        for (const offset of offsets) {
            const sx = x + offset.x, sy = y + offset.y, ix = x + offset.innerX, iy = y + offset.innerY;
            if (sx < 0 || sy < 0 || sx >= width || sy >= height || ix < 0 || iy < 0 || ix >= width || iy >= height) continue;
            const source = (iy * width + ix) * 4;
            if (rgba[(sy * width + sx) * 4 + 3] < 128 || rgba[source + 3] < 128) continue;
            result.set(rgba.subarray(source, source + 4), p * 4);
            painted++;
            break;
        }
    }
    if (painted < missing * .20) return null;
    try { return applyPartFill(layer, result, null); }
    catch { return null; } // An unfinished silhouette still needs the selected image model.
}

/** Register the generated crop against the visible source, then take pixels only inside occlusions. */
export function applyPartFill(layer: CutLayer, generated: Uint8ClampedArray, marker: Rgb | null = magenta, pad = 0): Uint8ClampedArray {
    const { width, height, rgba, hidden } = layer;
    const gw = width + pad * 2, gh = height + pad * 2;
    if (!layer.missing || generated.length !== gw * gh * 4) throw new Error('补图蒙版与回图尺寸不匹配。');
    const anchors: number[] = [];
    const stride = Math.max(1, Math.floor(Math.sqrt(width * height / 650)));
    for (let y = 0; y < height; y += stride) for (let x = 0; x < width; x += stride) {
        const p = y * width + x;
        if (rgba[p * 4 + 3] > 200) anchors.push(p);
    }
    function error(dx: number, dy: number) {
        let total = 0;
        for (const p of anchors) {
            const x = p % width + dx + pad, y = Math.floor(p / width) + dy + pad;
            if (x < 0 || x >= gw || y < 0 || y >= gh) { total += 765; continue; }
            const i = p * 4, j = (y * gw + x) * 4;
            total += generated[j + 3] < 64 ? 765 : Math.abs(rgba[i] - generated[j]) + Math.abs(rgba[i + 1] - generated[j + 1]) + Math.abs(rgba[i + 2] - generated[j + 2]);
        }
        return total / (anchors.length || 1) + (Math.abs(dx) + Math.abs(dy)) * .04;
    }
    let dx = 0, dy = 0, best = error(0, 0);
    const radius = Math.min(24, Math.ceil(Math.max(width, height) * .05));
    const search = (cx: number, cy: number, r: number, step: number) => {
        for (let y = cy - r; y <= cy + r; y += step) for (let x = cx - r; x <= cx + r; x += step) {
            const value = error(x, y);
            if (value < best) { dx = x; dy = y; best = value; }
        }
    };
    if (anchors.length) { search(0, 0, radius, 3); search(dx, dy, 2, 1); }
    if (best > 190) throw new Error('回图与可见部件没有对齐，请重补或更换图像模型。');
    const paint = 1, attached = 2, blank = 3, exterior = 4, matte = 5;
    const labels = new Uint8Array(hidden.length), queue = new Int32Array(hidden.length);
    const result = rgba.slice();
    const corners = [0, gw - 1, (gh - 1) * gw, gw * gh - 1];
    const gray: Rgb = [238, 238, 238];
    const flatBackground = pad > 0 && corners.filter(p => generated[p * 4 + 3] > 220 && closeTo(generated, p * 4, gray, 10)).length >= 3;
    let residue = 0;
    for (let p = 0; p < hidden.length; p++) {
        if (!hidden[p]) { labels[p] = rgba[p * 4 + 3] ? attached : exterior; continue; }
        const x = p % width + dx + pad, y = Math.floor(p / width) + dy + pad;
        labels[p] = blank;
        if (x < 0 || x >= gw || y < 0 || y >= gh) continue;
        const j = (y * gw + x) * 4;
        if (generated[j + 3] < 16) continue;
        if (marker && closeTo(generated, j, marker, 40)) { residue++; continue; }
        labels[p] = flatBackground && closeTo(generated, j, gray, 8) ? matte : paint;
        result.set(generated.subarray(j, j + 4), p * 4);
    }
    if (residue > Math.max(1, layer.missing * .01)) throw new Error('回图仍有补图标记色，原部件已保留。');
    // Transparent pixels connected to the outside are the generated silhouette's exterior.
    // A transparent pocket entirely surrounded by this part is an unfinished hole.
    for (let p = 0; p < labels.length; p++) if ((labels[p] === blank || labels[p] === matte)
        && (p < width || p >= (height - 1) * width || p % width === 0 || p % width === width - 1)) labels[p] = exterior;
    grow(labels, width, blank, exterior, queue, Infinity, matte);
    if (flatBackground) {
        const hasPaint = labels.includes(paint) || anchors.some(p => closeTo(rgba, p * 4, gray, 20));
        for (let p = 0; p < labels.length; p++) if (labels[p] === matte) labels[p] = hasPaint ? paint : blank;
    }
    grow(labels, width, paint, attached, queue);
    let solid = 0, core = 0, corePaint = 0, holes = 0;
    for (let p = 0; p < labels.length; p++) if (hidden[p]) {
        const opaque = labels[p] === attached && result[p * 4 + 3] >= 128;
        if (opaque) solid++;
        if (labels[p] === blank) holes++;
        if (labels[p] !== attached) result.fill(0, p * 4, p * 4 + 4);
        const x = p % width;
        if (x >= 3 && x + 3 < width && p >= 3 * width && p < (height - 3) * width
            && hidden[p - 3] && hidden[p + 3] && hidden[p - 3 * width] && hidden[p + 3 * width]) {
            core++;
            if (opaque) corePaint++;
        }
    }
    if (solid < Math.min(20, Math.ceil(layer.missing * .15)) || (core >= 32 && corePaint < Math.ceil(core * .04)))
        throw new Error('回图只保留了可见部分，遮挡处缺少连续的新笔画，可单独重补。');
    if (holes > Math.min(12, Math.max(1, layer.missing * .005))) throw new Error('回图在部件内部留下了透明空洞，可单独重补。');
    return result;
}
