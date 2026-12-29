import type { MatteMedia } from '../imageMatte/imageMatte';

export type FlowPixels = { data: Uint8ClampedArray; width: number; height: number };
export type FlowKind = 'draw' | 'slant' | 'islands' | 'tighten' | 'board' | 'cells' | 'tiles' | 'twins';
export type FlowStep = {
    id: string; kind: FlowKind; prompt: string; lineByLine: boolean; useUpstream: boolean;
    modelId: string; ratio: string; resolution: string; group: string; savedApiKeyId: string;
    minArea: number; margin: number; gap: number; columns: number; rows: number;
    cellWidth: number; cellHeight: number; overlap: number; matchShape: boolean; tolerance: number;
};
export type FlowDraft = { source?: MatteMedia; steps: FlowStep[]; activeId: string };
export type FlowRecipe = { draft: FlowDraft; batchId: string; index: number; count: number; note: string };
export const MAX_FLOW_PIXELS = 2048 * 2048;
export const MAX_FLOW_OUTPUTS = 32;
export const FLOW_KINDS: { id: FlowKind; label: string; hint: string }[] = [
    { id: 'draw', label: '按提示出图', hint: '使用当前画布的图像模型。整段是一条说明，也可以一行一张。' },
    { id: 'slant', label: '斜视菱形', hint: '把正面方块收成 2:1 等距菱形，四个角留空。' },
    { id: 'islands', label: '散点分离', hint: '按不透明连通区域切开。斜向相贴不算同一块。' },
    { id: 'tighten', label: '帧带收紧', hint: '去掉整列透明的空隙，把横向帧重新排紧。身体里若有整列透明，会被拆成两帧。' },
    { id: 'board', label: '统一画布', hint: '以这批图的最大宽高做一块画布，每张居中叠上去。' },
    { id: 'cells', label: '格心取样', hint: '按行列分格，每格只保留中心区域，再拼回一张。' },
    { id: 'tiles', label: '重叠切块', hint: '按行列切开，相邻块多留一圈，方便以后对齐接缝。' },
    { id: 'twins', label: '去掉重复帧', hint: '空白帧丢掉。像素相同只留第一张；勾上轮廓时，换色但外形接近的帧也只留一张。' },
];

const clamp = (value: unknown, min: number, max: number, fallback: number) => {
    const number = typeof value === 'number' ? value : Number(value);
    return Number.isFinite(number) ? Math.max(min, Math.min(max, Math.round(number))) : fallback;
};
const guard = (image: FlowPixels) => {
    if (!Number.isInteger(image.width) || !Number.isInteger(image.height) || image.width < 1 || image.height < 1 || image.width * image.height > MAX_FLOW_PIXELS || image.data.length !== image.width * image.height * 4) {
        throw new Error('图片尺寸无效，或超过 419 万像素。');
    }
};
const cut = (image: FlowPixels, x: number, y: number, width: number, height: number): FlowPixels => {
    const data = new Uint8ClampedArray(width * height * 4);
    for (let row = 0; row < height; row++) data.set(image.data.subarray(((y + row) * image.width + x) * 4, ((y + row) * image.width + x + width) * 4), row * width * 4);
    return { data, width, height };
};

export function createFlowStep(kind: FlowKind, id = ''): FlowStep {
    return {
        id: id || (typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : `step-${kind}`),
        kind, prompt: '', lineByLine: false, useUpstream: kind === 'draw', modelId: '', ratio: '1:1', resolution: '2K', group: 'auto', savedApiKeyId: '',
        minArea: 8, margin: 2, gap: 2, columns: 2, rows: 2, cellWidth: 32, cellHeight: 32, overlap: 8, matchShape: true, tolerance: 8,
    };
}

function readStep(value: Partial<FlowStep> | undefined, index: number): FlowStep | null {
    if (!value || !FLOW_KINDS.some(kind => kind.id === value.kind)) return null;
    const step = createFlowStep(value.kind as FlowKind, typeof value.id === 'string' && value.id ? value.id : `step-${index + 1}`);
    step.prompt = typeof value.prompt === 'string' ? value.prompt.slice(0, 4000) : '';
    step.lineByLine = value.lineByLine === true;
    step.useUpstream = value.useUpstream !== false;
    step.modelId = typeof value.modelId === 'string' ? value.modelId : '';
    step.ratio = typeof value.ratio === 'string' ? value.ratio : '1:1';
    step.resolution = typeof value.resolution === 'string' ? value.resolution : '2K';
    step.group = typeof value.group === 'string' ? value.group : 'auto';
    step.savedApiKeyId = typeof value.savedApiKeyId === 'string' ? value.savedApiKeyId : '';
    step.minArea = clamp(value.minArea, 1, 10000, 8);
    step.margin = clamp(value.margin, 0, 64, 2);
    step.gap = clamp(value.gap, 0, 64, 2);
    step.columns = clamp(value.columns, 1, 16, 2);
    step.rows = clamp(value.rows, 1, 16, 2);
    step.cellWidth = clamp(value.cellWidth, 1, 512, 32);
    step.cellHeight = clamp(value.cellHeight, 1, 512, 32);
    step.overlap = clamp(value.overlap, 0, 256, 8);
    step.matchShape = value.matchShape !== false;
    step.tolerance = clamp(value.tolerance, 0, 40, 8);
    return step;
}

export function parseFlowDraft(raw: string | null): FlowDraft {
    let value: Partial<FlowDraft> = {};
    try { value = JSON.parse(raw || '{}') || {}; } catch { /* Empty draft. */ }
    const steps = (Array.isArray(value.steps) ? value.steps : []).slice(0, 6).map(readStep).filter((step): step is FlowStep => !!step);
    const media = value.source;
    const stable = media && (typeof media.assetId === 'string' && media.assetId || typeof media.url === 'string' && /^(https?:|data:image\/|asset:)/.test(media.url));
    const source = stable && Number.isInteger(media.width) && Number.isInteger(media.height) && media.width > 0 && media.height > 0 && media.width * media.height <= MAX_FLOW_PIXELS
        ? { url: typeof media.url === 'string' ? media.url : '', assetId: typeof media.assetId === 'string' ? media.assetId : undefined, thumbnailUrl: media.thumbnailUrl, name: media.name || '输入图', width: media.width, height: media.height } : undefined;
    const activeId = steps.some(step => step.id === value.activeId) ? String(value.activeId) : steps[0]?.id || '';
    return { source, steps, activeId };
}

/** One block is one picture. A blank line never becomes a picture. */
export function flowPromptLines(text: string, lineByLine: boolean): string[] {
    const normalized = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
    if (!lineByLine) return normalized.trim() ? [normalized.trim()] : [];
    return normalized.split('\n').map(line => line.trim()).filter(Boolean).slice(0, 8);
}

/** Wrap the user's notes so the canvas image model treats them as one game frame. */
export function flowDrawInstruction(note: string, hasReference: boolean): string {
    return [
        hasReference
            ? 'The attached picture is the only visual reference. Keep its subject, colors and silhouette unless the notes explicitly change them.'
            : 'No reference picture is attached. The plain gray image is only a carrier. Invent the subject from the notes.',
        'Deliver one game-ready frame. Keep the whole subject inside the picture, on a flat background that can be removed later.',
        'Do not add captions, arrows, logos, watermarks, extra copies or a second character.',
        `Notes:\n${note.trim()}`,
    ].join('\n\n');
}

export function flowProblem(draft: FlowDraft): string {
    if (!draft.steps.length) return '请先添加一个步骤。';
    const first = draft.steps[0];
    if (!draft.source && !(first.kind === 'draw' && !first.useUpstream)) return '请添加输入图，或把「按提示出图」放在最前并关闭参考上游。';
    if (draft.steps.some(step => step.kind === 'draw' && !flowPromptLines(step.prompt, step.lineByLine).length)) return '按提示出图还没有可使用的提示词。';
    return '';
}

export function flowSummary(draft: FlowDraft): string {
    const names = draft.steps.map(step => FLOW_KINDS.find(kind => kind.id === step.kind)!.label);
    return `${names.join(' → ')}${draft.source?.name ? ` · ${draft.source.name}` : ''}`;
}

/** Front square becomes a 2:1 diamond. Sampling walks the destination, so the corners stay empty. */
export function slantDiamond(image: FlowPixels): FlowPixels {
    guard(image);
    const width = image.width + image.height - 1, height = image.height;
    if (width * height > MAX_FLOW_PIXELS) throw new Error('斜视后的画面超过像素上限。');
    const data = new Uint8ClampedArray(width * height * 4), origin = image.width - 1;
    for (let y = 0; y < height; y++) {
        const doubled = y * 2;
        for (let x = 0; x < width; x++) {
            const across = x - origin;
            const sx = Math.round((across + doubled) / 2), sy = Math.round((doubled - across) / 2);
            if (sx < 0 || sy < 0 || sx >= image.width || sy >= image.height) continue;
            const from = (sy * image.width + sx) * 4;
            data.set(image.data.subarray(from, from + 4), (y * width + x) * 4);
        }
    }
    return { data, width, height };
}

/** Four-connected opaque islands. Touching only at a corner stays two pieces. */
export function separateIslands(image: FlowPixels, minArea: number): FlowPixels[] {
    guard(image);
    const floor = clamp(minArea, 1, 10000, 8), seen = new Uint8Array(image.width * image.height);
    const boxes: { x: number; y: number; width: number; height: number }[] = [];
    for (let index = 0; index < seen.length; index++) {
        if (seen[index] || image.data[index * 4 + 3] <= 8) { seen[index] = 1; continue; }
        const queue = [index];
        seen[index] = 1;
        let head = 0, area = 0, minX = index % image.width, maxX = minX, minY = Math.floor(index / image.width), maxY = minY;
        while (head < queue.length) {
            const current = queue[head++], x = current % image.width, y = (current - x) / image.width;
            area += 1;
            if (x < minX) minX = x;
            if (x > maxX) maxX = x;
            if (y < minY) minY = y;
            if (y > maxY) maxY = y;
            for (const [nx, ny] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]] as const) {
                if (nx < 0 || ny < 0 || nx >= image.width || ny >= image.height) continue;
                const next = ny * image.width + nx;
                if (seen[next]) continue;
                seen[next] = 1;
                if (image.data[next * 4 + 3] > 8) queue.push(next);
            }
        }
        if (area >= floor) boxes.push({ x: minX, y: minY, width: maxX - minX + 1, height: maxY - minY + 1 });
    }
    boxes.sort((a, b) => a.y - b.y || a.x - b.x);
    if (!boxes.length) throw new Error('没有达到最小面积的图块，可以调低最小面积。');
    if (boxes.length > MAX_FLOW_OUTPUTS) throw new Error('图块超过 32 个，请提高最小面积。');
    return boxes.map(box => cut(image, box.x, box.y, box.width, box.height));
}

export function tightenBands(image: FlowPixels, margin: number, gap: number): FlowPixels {
    guard(image);
    const empty = Array.from({ length: image.width }, (_, x) => {
        for (let y = 0; y < image.height; y++) if (image.data[(y * image.width + x) * 4 + 3] > 8) return false;
        return true;
    });
    const bands: { start: number; width: number }[] = [];
    let cursor = 0;
    while (cursor < image.width) {
        while (cursor < image.width && empty[cursor]) cursor += 1;
        if (cursor >= image.width) break;
        const start = cursor;
        while (cursor < image.width && !empty[cursor]) cursor += 1;
        bands.push({ start, width: cursor - start });
    }
    if (!bands.length) throw new Error('画面是全透明的，没有可收紧的帧。');
    const pad = clamp(margin, 0, 64, 0), space = clamp(gap, 0, 64, 0);
    const width = pad * 2 + bands.reduce((sum, band) => sum + band.width, 0) + space * Math.max(0, bands.length - 1);
    if (width * image.height > MAX_FLOW_PIXELS) throw new Error('收紧后的画面超过像素上限。');
    const data = new Uint8ClampedArray(width * image.height * 4);
    let left = pad;
    for (const band of bands) {
        for (let y = 0; y < image.height; y++) data.set(image.data.subarray((y * image.width + band.start) * 4, (y * image.width + band.start + band.width) * 4), (y * width + left) * 4);
        left += band.width + space;
    }
    return { data, width, height: image.height };
}

export function stackBoard(images: FlowPixels[]): FlowPixels {
    if (!images.length) throw new Error('统一画布需要至少一张上游图片。');
    images.forEach(guard);
    const width = Math.max(...images.map(image => image.width)), height = Math.max(...images.map(image => image.height));
    if (width * height > MAX_FLOW_PIXELS) throw new Error('统一后的画布超过像素上限。');
    const data = new Uint8ClampedArray(width * height * 4);
    for (const image of images) {
        const ox = Math.floor((width - image.width) / 2), oy = Math.floor((height - image.height) / 2);
        for (let y = 0; y < image.height; y++) for (let x = 0; x < image.width; x++) {
            const from = (y * image.width + x) * 4;
            if (image.data[from + 3] <= 8) continue;
            data.set(image.data.subarray(from, from + 4), ((oy + y) * width + ox + x) * 4);
        }
    }
    return { data, width, height };
}

export function sampleCellCenters(image: FlowPixels, columns: number, rows: number, cellWidth: number, cellHeight: number): FlowPixels {
    guard(image);
    const cols = clamp(columns, 1, 16, 2), lines = clamp(rows, 1, 16, 2), tileW = clamp(cellWidth, 1, 512, 32), tileH = clamp(cellHeight, 1, 512, 32);
    const width = cols * tileW, height = lines * tileH;
    if (width * height > MAX_FLOW_PIXELS) throw new Error('格心取样的结果超过像素上限。');
    const data = new Uint8ClampedArray(width * height * 4), spanW = image.width / cols, spanH = image.height / lines;
    for (let row = 0; row < lines; row++) for (let col = 0; col < cols; col++) {
        const takeW = Math.min(tileW, Math.floor(spanW)), takeH = Math.min(tileH, Math.floor(spanH));
        if (!takeW || !takeH) continue;
        const srcX = Math.floor(col * spanW + Math.max(0, (spanW - takeW) / 2));
        const srcY = Math.floor(row * spanH + Math.max(0, (spanH - takeH) / 2));
        const dstX = col * tileW + Math.floor(Math.max(0, tileW - takeW) / 2);
        const dstY = row * tileH + Math.floor(Math.max(0, tileH - takeH) / 2);
        for (let y = 0; y < takeH; y++) data.set(image.data.subarray(((srcY + y) * image.width + srcX) * 4, ((srcY + y) * image.width + srcX + takeW) * 4), ((dstY + y) * width + dstX) * 4);
    }
    return { data, width, height };
}

export function splitOverlap(image: FlowPixels, columns: number, rows: number, overlap: number): FlowPixels[] {
    guard(image);
    const cols = clamp(columns, 1, 16, 2), lines = clamp(rows, 1, 16, 2);
    const baseW = Math.floor(image.width / cols), baseH = Math.floor(image.height / lines);
    if (baseW < 1 || baseH < 1) throw new Error('切块太碎，请减少行列。');
    const extra = clamp(overlap, 0, Math.min(baseW, baseH) - 1, 0), tiles: FlowPixels[] = [];
    for (let row = 0; row < lines; row++) for (let col = 0; col < cols; col++) {
        const x = col * baseW - (col > 0 ? extra : 0), y = row * baseH - (row > 0 ? extra : 0);
        const width = Math.min(image.width - x, baseW + (col > 0 ? extra : 0) + (col < cols - 1 ? extra : 0));
        const height = Math.min(image.height - y, baseH + (row > 0 ? extra : 0) + (row < lines - 1 ? extra : 0));
        tiles.push(cut(image, x, y, width, height));
    }
    if (tiles.length > MAX_FLOW_OUTPUTS) throw new Error('切块超过 32 张，请减少行列。');
    return tiles;
}

const digest = (data: Uint8ClampedArray) => {
    let hash = 5381;
    for (let i = 0; i < data.length; i++) hash = (Math.imul(hash, 33) + data[i]) >>> 0;
    return hash;
};
const shapeGrid = (image: FlowPixels) => {
    const cells = new Float32Array(64);
    for (let y = 0; y < image.height; y++) for (let x = 0; x < image.width; x++) {
        if (image.data[(y * image.width + x) * 4 + 3] <= 8) continue;
        cells[Math.min(7, Math.floor(y * 8 / image.height)) * 8 + Math.min(7, Math.floor(x * 8 / image.width))] += 1;
    }
    let peak = 0;
    for (const value of cells) if (value > peak) peak = value;
    if (peak) for (let i = 0; i < cells.length; i++) cells[i] /= peak;
    return cells;
};
const shapeGap = (a: Float32Array, b: Float32Array) => {
    let total = 0;
    for (let i = 0; i < a.length; i++) total += Math.abs(a[i] - b[i]);
    return total / a.length;
};
const visible = (image: FlowPixels) => {
    for (let i = 3; i < image.data.length; i += 4) if (image.data[i] > 8) return true;
    return false;
};

export function dropTwinFrames(images: FlowPixels[], matchShape: boolean, tolerance: number): FlowPixels[] {
    const limit = clamp(tolerance, 0, 40, 8) / 100, kept: FlowPixels[] = [], shapes: Float32Array[] = [], seen = new Set<number>();
    for (const image of images) {
        guard(image);
        if (!visible(image)) continue;
        const hash = digest(image.data);
        if (seen.has(hash)) continue;
        seen.add(hash);
        if (matchShape) {
            const shape = shapeGrid(image);
            if (shapes.some(previous => shapeGap(previous, shape) <= limit)) continue;
            shapes.push(shape);
        }
        kept.push(image);
    }
    if (!kept.length) throw new Error('这些帧都是空的，没有可保留的画面。');
    if (kept.length > MAX_FLOW_OUTPUTS) throw new Error('保留的帧超过 32 张。');
    return kept;
}

export function runLocalStep(images: FlowPixels[], step: FlowStep): FlowPixels[] {
    if (!images.length) throw new Error('这一步没有上游图片。');
    if (step.kind === 'board') return [stackBoard(images)];
    if (step.kind === 'twins') return dropTwinFrames(images, step.matchShape, step.tolerance);
    const next: FlowPixels[] = [];
    for (const image of images) {
        if (step.kind === 'slant') next.push(slantDiamond(image));
        else if (step.kind === 'islands') next.push(...separateIslands(image, step.minArea));
        else if (step.kind === 'tighten') next.push(tightenBands(image, step.margin, step.gap));
        else if (step.kind === 'cells') next.push(sampleCellCenters(image, step.columns, step.rows, step.cellWidth, step.cellHeight));
        else if (step.kind === 'tiles') next.push(...splitOverlap(image, step.columns, step.rows, step.overlap));
        else throw new Error('出图步骤需要模型，不能在本地直接计算。');
        if (next.length > MAX_FLOW_OUTPUTS) throw new Error('结果超过 32 张，请减少切开的数量或提示词。');
    }
    return next;
}
