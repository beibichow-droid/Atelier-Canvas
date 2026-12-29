import type { Point } from './characterParts';

const colorGap = (a: Float32Array, i: number, j: number) =>
    Math.max(Math.abs(a[i] - a[j]), Math.abs(a[i + 1] - a[j + 1]), Math.abs(a[i + 2] - a[j + 2]), Math.abs(a[i + 3] - a[j + 3]));

/** Resolve raster rounding at a seam only when the pixels continue the adjacent material up to a real color change. */
export function resolveEdgePixels(owners: Uint8Array, rgba: Uint8ClampedArray, width: number, height: number, manual: boolean[]) {
    const result = owners.slice();
    const gap = (a: number, b: number) => Math.max(Math.abs(rgba[a * 4] - rgba[b * 4]), Math.abs(rgba[a * 4 + 1] - rgba[b * 4 + 1]), Math.abs(rgba[a * 4 + 2] - rgba[b * 4 + 2]));
    function resolve(start: number, step: number) {
        const other = start - step, outer = other - step;
        if (owners[start] <= owners[other] || owners[outer] !== owners[other] || rgba[outer * 4 + 3] !== 255 || gap(other, outer) > 20) return;
        for (let n = 1; n <= 3; n++) {
            const inner = start + n * step;
            if (owners[inner] !== owners[start] || !rgba[inner * 4 + 3]) return;
            const contrast = gap(outer, inner);
            if (contrast < 42) continue;
            for (let k = 0; k < n; k++) {
                const p = start + k * step;
                if (rgba[p * 4 + 3] !== 255) break;
                if (gap(p, outer) > 20) {
                    // Baked antialiasing can carry the backing hue onto the cut edge. Check the RGB
                    // mixture against both local colors so a distinct colored ink remains on the part.
                    let dot = 0, length = 0;
                    for (let c = 0; c < 3; c++) {
                        const delta = rgba[outer * 4 + c] - rgba[inner * 4 + c];
                        dot += delta * (rgba[p * 4 + c] - rgba[inner * 4 + c]); length += delta * delta;
                    }
                    const mix = dot / length;
                    let residual = 0;
                    for (let c = 0; c < 3; c++) {
                        const target = rgba[inner * 4 + c] * (1 - mix) + rgba[outer * 4 + c] * mix;
                        residual = Math.max(residual, Math.abs(rgba[p * 4 + c] - target));
                    }
                    if (mix < .37 || mix > 1.05 || residual > 7) break;
                }
                result[p] = owners[other];
            }
            return;
        }
    }
    function seam(p: number, step: number) {
        if (owners[p] === owners[p + step] || manual[owners[p]] || manual[owners[p + step]] || rgba[p * 4 + 3] !== 255 || rgba[(p + step) * 4 + 3] !== 255) return;
        resolve(p, -step); resolve(p + step, step);
    }
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
        const p = y * width + x;
        if (x >= 3 && x + 4 < width) seam(p, 1);
        if (y >= 3 && y + 4 < height) seam(p, width);
    }
    return result;
}

/** Trace the visible contour at source resolution. The editable polygon still defines the hidden side of the part. */
export function tracePartEdge(polygon: Point[], owner: number, front: Uint8Array, rgba: Uint8ClampedArray, width: number, height: number): Point[] {
    const points: Point[] = polygon.map(([x, y]) => [x * width / 1000, y * height / 1000]);
    const radius = Math.min(24, Math.max(5, Math.round(Math.max(width, height) / 85)));
    const xs = points.map(p => p[0]), ys = points.map(p => p[1]);
    if (Math.min(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) < 2 * radius + 2) return polygon;

    const lengths = points.map(([x, y], i) => Math.hypot(points[(i + 1) % points.length][0] - x, points[(i + 1) % points.length][1] - y));
    const spacing = Math.max(1.5, radius / 7, lengths.reduce((sum, n) => sum + n, 0) / 8192);
    const samples: Point[] = [];
    let area = 0;
    for (let i = 0; i < points.length; i++) {
        const [x, y] = points[i], [bx, by] = points[(i + 1) % points.length];
        area += x * by - bx * y;
        const steps = Math.max(1, Math.round(lengths[i] / spacing));
        for (let j = 0; j < steps; j++) samples.push([x + (bx - x) * j / steps, y + (by - y) * j / steps]);
    }
    const count = samples.length, direction = Math.sign(area);
    const normals: Point[] = samples.map((_, i) => {
        const a = samples[(i + count - 2) % count], b = samples[(i + 2) % count];
        const length = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
        return [direction * (b[1] - a[1]) / length, direction * (a[0] - b[0]) / length];
    });

    function label(x: number, y: number) {
        return front[Math.max(0, Math.min(height - 1, Math.floor(y))) * width + Math.max(0, Math.min(width - 1, Math.floor(x)))];
    }
    // Bilinear premultiplied samples keep hue changes and transparent antialiasing comparable.
    function sample(x: number, y: number, out: Float32Array, at: number) {
        x = Math.max(0, Math.min(width - 1, x - .5)); y = Math.max(0, Math.min(height - 1, y - .5));
        const left = Math.floor(x), top = Math.floor(y), fx = x - left, fy = y - top;
        const a = (top * width + left) * 4, b = left + 1 < width ? a + 4 : a;
        const down = top + 1 < height ? width * 4 : 0, c = a + down, d = b + down;
        const wa = (1 - fx) * (1 - fy) * rgba[a + 3], wb = fx * (1 - fy) * rgba[b + 3];
        const wc = (1 - fx) * fy * rgba[c + 3], wd = fx * fy * rgba[d + 3];
        for (let k = 0; k < 3; k++) out[at + k] = (wa * rgba[a + k] + wb * rgba[b + k] + wc * rgba[c + k] + wd * rgba[d + k]) / 255;
        out[at + 3] = wa + wb + wc + wd;
    }

    const states = 2 * radius + 1, evidence = new Float32Array(count * states);
    const range = radius + 10, profile = new Float32Array((range * 2 + 1) * 4), tangent = new Float32Array(8);
    for (let i = 0; i < count; i++) {
        const [x, y] = samples[i], [nx, ny] = normals[i];
        if (label(x, y) > owner || label(x - 3 * nx, y - 3 * ny) > owner) continue;
        for (let t = -range; t <= range; t++) sample(x + t * nx, y + t * ny, profile, (t + range) * 4);
        for (let t = -radius; t <= radius; t++) {
            const px = x + t * nx, py = y + t * ny;
            if (label(px - nx, py - ny) > owner) continue;
            const p = (t + range) * 4, inside = p - 4, outside = p + 4;
            const edge = colorGap(profile, inside, outside);
            if (edge < 12 || profile[inside + 3] < 16) continue;
            sample(px + 1.5 * ny, py - 1.5 * nx, tangent, 0);
            sample(px - 1.5 * ny, py + 1.5 * nx, tangent, 4);
            // A boundary crossing the contour at an angle belongs to a different stroke.
            const alignment = Math.max(0, Math.min(1, 1.2 - 1.7 * colorGap(tangent, 0, 4) / edge));
            const outerNoise = (Math.min(100, colorGap(profile, outside, p + 12)) + Math.min(100, colorGap(profile, outside, p + 24))
                + Math.min(100, colorGap(profile, outside, p + 40))) / 3;
            const light = (profile[outside] + profile[outside + 1] + profile[outside + 2] - profile[inside] - profile[inside + 1] - profile[inside + 2]) / 3;
            const ink = Math.min(115, colorGap(profile, inside, p - 24), colorGap(profile, inside, p - 40));
            const contrast = Math.min(edge, 150) - .9 * outerNoise + .43 * Math.max(-140, Math.min(140, light)) + .24 * (profile[inside + 3] - profile[outside + 3]) + .20 * ink;
            evidence[i * states + t + radius] = alignment * Math.max(0, contrast - 32);
        }
    }

    // Choose a continuous path instead of picking the strongest edge on each independent ray.
    // Traverse twice so the first vertex does not introduce a seam in the closed path.
    const previous = new Uint8Array(evidence.length), offsets = new Float32Array(count), strong = new Uint8Array(count);
    let scores = new Float32Array(states), next = new Float32Array(states);
    for (let row = 0; row < 2 * count; row++) {
        const base = (row % count) * states;
        for (let s = 0; s < states; s++) {
            let best = scores[s], from = s;
            for (let k = Math.max(0, s - 3); k <= Math.min(states - 1, s + 3); k++) {
                const value = scores[k] - 21 * (k - s) ** 2;
                if (value > best) { best = value; from = k; }
            }
            next[s] = best + evidence[base + s] - .33 * Math.abs(s - radius);
            previous[base + s] = from;
        }
        [scores, next] = [next, scores];
    }
    let best = scores.indexOf(Math.max(...scores));
    for (let i = count - 1; i >= 0; i--) {
        offsets[i] = best - radius;
        strong[i] = evidence[i * states + best] > 34 ? 1 : 0;
        best = previous[i * states + best];
    }
    const anchors: number[] = [];
    for (let i = 0; i < count; i++) if (strong[i] && ((strong[(i + count - 1) % count] && strong[(i + count - 2) % count])
        || (strong[(i + 1) % count] && strong[(i + 2) % count]))) anchors.push(i);
    if (!anchors.length) return polygon;
    for (let i = 0; i < anchors.length; i++) {
        const a = anchors[i], b = anchors[(i + 1) % anchors.length], gap = (b - a + count) % count;
        if (gap <= 18) {
            // At a T-junction the outer ink disappears. Bridge the two visible ends.
            for (let j = 1; j < gap; j++) offsets[(a + j) % count] = offsets[a] + (offsets[b] - offsets[a]) * j / gap;
        } else {
            for (let j = 1; j < gap; j++) offsets[(a + j) % count] = offsets[a] * Math.max(0, 1 - j / 10) + offsets[b] * Math.max(0, 1 - (gap - j) / 10);
        }
    }
    return samples.map(([x, y], i) => {
        const shift = (offsets[(i + count - 1) % count] + 2 * offsets[i] + offsets[(i + 1) % count]) / 4;
        return [Math.max(0, Math.min(1000, (x + normals[i][0] * shift) * 1000 / width)), Math.max(0, Math.min(1000, (y + normals[i][1] * shift) * 1000 / height))];
    });
}
