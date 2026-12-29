import type { RepairBox } from './cutoutRepair';

/** A source-coordinate edit area independent of imperfect or shifted generated foregrounds. */
export function repairSelectionAlpha(boxes: RepairBox[], width: number, height: number) {
    if (!boxes.length) throw new Error('请先框选或识别要移除的目标。');
    const alpha = new Uint8ClampedArray(width * height);
    for (const [left, top, right, bottom] of boxes) {
        const x1 = Math.max(0, Math.floor(left * width)), x2 = Math.min(width, Math.ceil(right * width));
        for (let y = Math.max(0, Math.floor(top * height)); y < Math.min(height, Math.ceil(bottom * height)); y++) alpha.fill(255, y * width + x1, y * width + x2);
    }
    return alpha;
}

/** Two-pass distance field: linear cost even for large source images. */
export function repairMask(alpha: Uint8ClampedArray, width: number, height: number, padding: number, feather: number) {
    const distance = new Uint16Array(alpha.length);
    const limit = Math.ceil(padding + feather + 10);
    for (let p = 0; p < distance.length; p++) distance[p] = alpha[p] > 8 ? 0 : limit;
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
        const p = y * width + x;
        if (x) distance[p] = Math.min(distance[p], distance[p - 1] + 1);
        if (y) distance[p] = Math.min(distance[p], distance[p - width] + 1);
    }
    for (let y = height - 1; y >= 0; y--) for (let x = width - 1; x >= 0; x--) {
        const p = y * width + x;
        if (x + 1 < width) distance[p] = Math.min(distance[p], distance[p + 1] + 1);
        if (y + 1 < height) distance[p] = Math.min(distance[p], distance[p + width] + 1);
    }
    const mask = new Uint8ClampedArray(alpha.length);
    for (let p = 0; p < mask.length; p++) mask[p] = distance[p] <= padding ? 255 : Math.max(0, 255 * (1 - (distance[p] - padding) / Math.max(1, feather)));
    return { mask, distance };
}

/** Match boundary color with robust medians, blend only in the silhouette and its feathered margin. */
export function blendRepairBackground(original: Uint8ClampedArray, generated: Uint8ClampedArray,
    alpha: Uint8ClampedArray, mask: Uint8ClampedArray, distance: Uint16Array, outer: number) {
    const hist = [new Uint32Array(511), new Uint32Array(511), new Uint32Array(511)];
    let samples = 0;
    for (let p = 0; p < mask.length; p++) if (distance[p] >= outer && distance[p] < outer + 6) {
        const i = p * 4;
        if (original[i + 3] < 250 || generated[i + 3] < 250) continue;
        for (let c = 0; c < 3; c++) hist[c][original[i + c] - generated[i + c] + 255]++;
        samples++;
    }
    const offsets = hist.map(h => {
        if (samples < 16) return 0;
        let count = 0;
        for (let i = 0; i < h.length; i++) { count += h[i]; if (count >= samples / 2) return Math.max(-32, Math.min(32, i - 255)); }
        return 0;
    });
    const result = new Uint8ClampedArray(original);
    let difference = 0, foreground = 0, unchanged = 0, holes = 0;
    for (let p = 0; p < mask.length; p++) {
        if (!mask[p]) continue;
        const i = p * 4, mix = mask[p] / 255;
        let delta = 0;
        for (let c = 0; c < 3; c++) {
            const corrected = Math.max(0, Math.min(255, generated[i + c] + offsets[c]));
            delta += Math.abs(corrected - original[i + c]);
            result[i + c] = original[i + c] * (1 - mix) + corrected * mix;
        }
        result[i + 3] = original[i + 3] * (1 - mix) + generated[i + 3] * mix;
        if (alpha[p] > 128) { difference += delta / 3; foreground++; if (delta < 9) unchanged++; if (generated[i + 3] < 240) holes++; }
    }
    if (!foreground || difference / foreground < 2 || unchanged / foreground > .985) throw new Error('背景基本未变化，原目标可能仍在；结果未保存，请重做背景或切换绘图通道。');
    if (holes / foreground > .01) throw new Error('背景仍有透明空洞，未完成修复，请重做背景。');
    return result;
}
