import type { Live2dLandmarks } from './characterLive2dSplit';
import { copyRgbaRegion, findRgbaBBox, normalizedBoxToPixels, type RgbaImage } from './live2dMicroSplit';

// 在多个分辨率上提取角点，用周围 32 个小块的水平、垂直亮度差作为 64 位描述子。
type Key = { x: number; y: number; lo: number; hi: number };
type Pair = { from: Key; to: Key; error: number };
// [a -b x; b a y] 只允许等比缩放、旋转和平移，避免左右翻转或拉伸。
type Transform = { a: number; b: number; x: number; y: number };

function features(img: RgbaImage, scale: number, limit: number) {
    const { width, height, data } = img;
    const w = Math.floor(width * scale), h = Math.floor(height * scale);
    const lum = new Uint8Array(w * h);
    const corners = new Float32Array(w * h);
    for (let y = 0; y < h; y++) {
        const row = Math.floor((y + 0.5) / scale) * width;
        for (let x = 0; x < w; x++) {
            const i = (row + Math.floor((x + 0.5) / scale)) * 4;
            lum[y * w + x] = (data[i] + 2 * data[i + 1] + data[i + 2]) * data[i + 3] / 1020;
        }
    }
    // 结构张量的两个方向都要有对比度，排除单一长边。
    const candidates: number[] = [];
    for (let y = 9; y < h - 9; y++) {
        const row = Math.floor((y + 0.5) / scale) * width;
        for (let x = 9; x < w - 9; x++) {
            if (data[(row + Math.floor((x + 0.5) / scale)) * 4 + 3] < 128) continue;
            const i = y * w + x;
            let xx = 0, xy = 0, yy = 0;
            for (let v = i - w; v <= i + w; v += w) {
                for (let j = v - 1; j <= v + 1; j++) {
                    const dx = lum[j + 1] - lum[j - 1], dy = lum[j + w] - lum[j - w];
                    xx += dx * dx; xy += dx * dy; yy += dy * dy;
                }
            }
            const score = (xx * yy - xy * xy) / (1 + xx + yy);
            if (score > 3000) { corners[i] = score; candidates.push(i); }
        }
    }
    candidates.sort((a, b) => corners[b] - corners[a]);
    const keys: Key[] = [];
    for (const i of candidates) {
        if (!corners[i]) continue;
        for (let j = i - 3 * w; j <= i + 3 * w; j += w) corners.fill(0, j - 3, j + 4);
        let lo = 0, hi = 0;
        for (let v = i - 8 * w; v < i + 8 * w; v += 4 * w) {
            for (let j = v - 8; j < v + 8; j += 2) {
                const a = lum[j] + lum[j + 1] + lum[j + w] + lum[j + w + 1];
                const b = lum[j + 2] + lum[j + 3] + lum[j + w + 2] + lum[j + w + 3];
                const c = lum[j + w * 2] + lum[j + w * 2 + 1] + lum[j + w * 3] + lum[j + w * 3 + 1];
                lo = (lo << 1) | Number(a > b + 24);
                hi = (hi << 1) | Number(a > c + 24);
            }
        }
        keys.push({ x: (i % w + 0.5) / scale, y: (Math.floor(i / w) + 0.5) / scale, lo, hi });
        if (keys.length >= limit) break;
    }
    return keys;
}

function popcount(v: number) {
    v -= (v >>> 1) & 0x55555555;
    v = (v & 0x33333333) + ((v >>> 2) & 0x33333333);
    return (((v + (v >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24;
}

function pairs(layer: Key[], master: Key[]) {
    const out: Pair[] = [];
    for (const from of layer) {
        let first = 65, second = 65, best: Key | undefined;
        for (const to of master) {
            const d = popcount(from.lo ^ to.lo) + popcount(from.hi ^ to.hi);
            if (d < first) { second = first; first = d; best = to; }
            else if (d < second) second = d;
        }
        if (best && first <= 11 && first < 0.85 * second) out.push({ from, to: best, error: first / second });
    }
    return out;
}

function fit(points: Pair[]) {
    let x = 0, y = 0, u = 0, v = 0;
    const n = points.length;
    for (const { from, to } of points) { x += from.x; y += from.y; u += to.x; v += to.y; }
    x /= n; y /= n; u /= n; v /= n;
    let dot = 0, cross = 0, len = 0;
    for (const { from, to } of points) {
        const dx = from.x - x, dy = from.y - y;
        dot += dx * (to.x - u) + dy * (to.y - v);
        cross += dx * (to.y - v) - dy * (to.x - u);
        len += dx * dx + dy * dy;
    }
    const a = dot / len, b = cross / len;
    return { a, b, x: u - a * x + b * y, y: v - b * x - a * y, inliers: n };
}

// 按最近和次近距离之比排序。在最可靠的匹配中枚举点对，再用所有内点拟合。
function consensus(matches: Pair[], threshold: number, expected: number, minSpan: number) {
    const seen = new Set<Key>();
    const candidates = matches.sort((p, q) => p.error - q.error).filter(p => {
        if (seen.has(p.to)) return false;
        seen.add(p.to);
        return true;
    });
    const inliers = (m: Transform) => candidates.filter(({ from, to }) => {
        const dx = m.a * from.x - m.b * from.y + m.x - to.x;
        const dy = m.b * from.x + m.a * from.y + m.y - to.y;
        return dx * dx + dy * dy <= threshold * threshold;
    });
    if (candidates.length < 10) return;
    let best: Pair[] = [];
    const n = Math.min(45, candidates.length);
    for (let i = 0; i < n; i++) {
        for (let j = 0; j < i; j++) {
            const m = fit([candidates[i], candidates[j]]);
            if (!(Math.abs(m.a / expected - 1) < 0.3 && Math.abs(m.b) < m.a * 0.3)) continue;
            const group = inliers(m);
            if (group.length > best.length) best = group;
        }
    }
    if (best.length < 9 || best.length < candidates.length * 0.15) return;
    const refined = inliers(fit(best));
    if (refined.length < 10) return;
    // 不能仅凭同一颗纽扣或一小段重复花纹决定整个部件的位置。
    const xs = refined.map(p => p.from.x), ys = refined.map(p => p.from.y);
    if (Math.hypot(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) < minSpan) return;
    const m = fit(refined);
    const zoom = Math.hypot(m.a, m.b);
    if (zoom >= 0.2 && zoom <= 4 && Math.abs(m.b) < m.a * 0.3) return m;
}

export function createSheetMatcher(master: RgbaImage) {
    const scale = Math.min(1, 1500 / Math.max(master.width, master.height));
    const scales = [1, 0.8, 0.64, 0.51, 0.41, 0.33, 0.26];
    const ref = scales.map(s => features(master, s * scale, 1800));
    return (layer: RgbaImage) => {
        if (layer.width !== master.width || layer.height !== master.height) return;
        const box = findRgbaBBox(layer, 128);
        if (!box) return;
        const span = Math.hypot(box.width, box.height) * 0.2;
        const first = features(layer, scale, 800);
        let best = consensus(pairs(first, ref[0]), 3 / scale, 1, span);
        if (!best) {
            for (let i = 1; i < scales.length; i++) {
                const s = scales[i];
                const down = consensus(pairs(features(layer, s * scale, 800), ref[0]), 3 / scale, s, span);
                const up = consensus(pairs(first, ref[i]), 3 / scale, 1 / s, span);
                for (const m of [down, up]) if (m && (!best || m.inliers > best.inliers)) best = m;
            }
        }
        if (!best) return;
        const x = box.x + box.width / 2, y = box.y + box.height / 2;
        const u = best.a * x - best.b * y + best.x, v = best.b * x + best.a * y + best.y;
        if (u >= 0 && u < layer.width && v >= 0 && v < layer.height) return best;
    };
}

// 以部件中心的实际位移判断是否需要重采样，避免绕画布原点旋转造成误判。
export function needsTransform(img: RgbaImage, m: Transform) {
    const box = findRgbaBBox(img, 128);
    if (!box) return false;
    const x = box.x + box.width / 2, y = box.y + box.height / 2;
    const offset = Math.hypot((m.a - 1) * x - m.b * y + m.x, m.b * x + (m.a - 1) * y + m.y);
    return offset > 2 || Math.hypot(m.a - 1, m.b) * Math.max(box.width, box.height) > 3;
}

// 闭眼和张口与原图不是同一纹理。两个外眼角决定比例，嘴部中心决定位置。
export function expressionTransform(img: RgbaImage, lm: Pick<Live2dLandmarks, 'eyeR' | 'eyeL' | 'mouth'>): Transform | undefined {
    const box = findRgbaBBox(img, 128);
    if (!box) return;
    const { width: w, height: h } = img;
    const left = lm.eyeR[0] * w / 1000, right = lm.eyeL[2] * w / 1000;
    const a = (right - left) / box.width;
    if (a < 0.15 || a > 4) return;
    const cx = box.x + box.width / 2;
    const mouth = findRgbaBBox(copyRgbaRegion(img, (x, y) =>
        Math.abs(x - cx) < box.width / 6 && y > box.y + box.height * 2 / 3), 128);
    if (!mouth || mouth.width > box.width * 0.3) return;
    const x = (left + right) / 2 - cx * a;
    const y = (lm.mouth[1] + lm.mouth[3]) * h / 2000 - (mouth.y + mouth.height / 2) * a;
    if (Math.abs(a - 1) < 0.2 && Math.abs(left - box.x) < box.width * 0.2
        && Math.abs((a - 1) * mouth.y + y) < box.height * 0.2) return;
    for (const eye of [lm.eyeR, lm.eyeL]) {
        let count = 0;
        const y0 = Math.max(0, Math.floor((eye[1] * h / 1000 - y) / a));
        const y1 = Math.min(h, Math.ceil((eye[3] * h / 1000 - y) / a));
        const x0 = Math.max(0, Math.floor((eye[0] * w / 1000 - x) / a));
        const x1 = Math.min(w, Math.ceil((eye[2] * w / 1000 - x) / a));
        for (let j = y0; j < y1; j++) for (let i = x0; i < x1; i++) {
            if (img.data[(j * w + i) * 4 + 3] > 128) count++;
        }
        if (count < 5) return;
    }
    return { a, b: 0, x, y };
}

// 原有的眼框外扩后可能覆盖眉毛和嘴角，只取闭眼笔画所在的连续行。
export function closedEyeLayer(img: RgbaImage, eye: Live2dLandmarks['eyeR']) {
    const { x0, y0, x1, y1 } = normalizedBoxToPixels(eye, img.width, img.height, 0.22);
    const rows = new Uint32Array(img.height);
    let peak = y0;
    for (let y = y0; y <= y1; y++) {
        for (let x = x0; x <= x1; x++) if (img.data[(y * img.width + x) * 4 + 3] >= 16) rows[y]++;
        if (rows[y] > rows[peak]) peak = y;
    }
    let top = peak, bottom = peak;
    while (top > y0 && rows[top - 1]) top--;
    while (bottom < y1 && rows[bottom + 1]) bottom++;
    return copyRgbaRegion(img, (x, y) => x >= x0 && x <= x1 && y >= top && y <= bottom);
}
