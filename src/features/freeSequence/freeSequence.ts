import { parseProcessDraft, resizeProcessImage, type ProcessImage } from '../gameImageProcess/gameImageProcess';
import { clearDirectionBackground } from '../eightDirections/eightDirections';
import { erodeAlpha } from '../imageCutout/cutoutCore';
import { optimizePixels, parsePixelDraft } from '../pixelOptimize/pixelOptimize';
import { GIFEncoder, applyPalette } from '../videoToGif/vendor/gifenc.js';
import type { MatteMedia } from '../imageMatte/imageMatte';

export type SequencePost = { every: number; skipCutout: boolean; radius: number; alpha: number; clean: boolean; strength: number; scale: number; colors: number; columns: number };
export type SequenceDraft = { reference?: MatteMedia; description: string; duration: 2 | 3 | 4; loop: boolean; style: 'pixel' | 'reference'; color: string; cellSize: 128 | 256; sourceScale: number;
    modelId: string; group: string; savedApiKeyId: string; resolution: string; post: SequencePost; resultId: string };
export type SequenceCell = { sourceIndex: number; x: number; y: number; width: number; height: number; delayMs: number; preview: string; previewAssetId?: string };
export type SequenceRecipe = { draft: SequenceDraft; raw: MatteMedia; original: MatteMedia; cells: SequenceCell[]; digest: string; prompt: string };
export const SEQUENCE_POST: SequencePost = { every: 1, skipCutout: false, radius: 2, alpha: 24, clean: false, strength: 50, scale: 100, colors: 64, columns: 6 };
const n = (v: unknown, initial: number, min: number, max: number) => typeof v === 'number' && Number.isFinite(v) ? Math.max(min, Math.min(max, Math.round(v))) : initial;
export function parseSequenceDraft(raw: string | null): SequenceDraft {
    let v: any = {}; try { v = JSON.parse(raw || '{}') || {}; } catch { /* Empty draft. */ }
    const p = v.post || {}, post = { ...SEQUENCE_POST }, ranges = { every: [1, 6], radius: [0, 6], alpha: [0, 128], strength: [0, 100], scale: [1, 100], columns: [1, 12] };
    for (const key of Object.keys(ranges) as (keyof typeof ranges)[]) post[key] = n(p[key], post[key], ranges[key][0], ranges[key][1]);
    post.skipCutout = p.skipCutout === true; post.clean = p.clean === true; post.colors = [0, 16, 32, 64, 128, 256].includes(p.colors) ? p.colors : 64;
    const text = (key: string, initial = '') => typeof v[key] === 'string' ? v[key] : initial;
    return { reference: parseProcessDraft(JSON.stringify({ source: v.reference })).source, description: text('description').slice(0, 2000), duration: [2, 3, 4].includes(v.duration) ? v.duration : 2,
        loop: v.loop !== false, style: v.style === 'reference' ? 'reference' : 'pixel', color: /^#[\da-f]{6}$/i.test(v.color) ? v.color : '#00ff00', cellSize: v.cellSize === 256 ? 256 : 128,
        sourceScale: n(v.sourceScale, 100, 25, 100), modelId: text('modelId'), group: text('group') === 'auto' ? '' : text('group'), savedApiKeyId: text('savedApiKeyId'), resolution: text('resolution', '2K'), post, resultId: text('resultId') };
}
export function sequenceLayout(duration: number) { const count = duration * 6; return { count, grid: Math.ceil(Math.sqrt(count)) }; }
export function sequencePlan(duration: number, post: SequencePost) {
    const count = duration * 6, kept = Array.from({ length: Math.ceil(count / post.every) }, (_, i) => i * post.every);
    return kept.map((sourceIndex, i) => ({ sourceIndex, delayMs: (Math.round((kept[i + 1] ?? count) / 6 * 100) - Math.round(sourceIndex / 6 * 100)) * 10 }));
}
export function sequenceSize(draft: SequenceDraft) {
    const count = sequencePlan(draft.duration, draft.post).length, cell = Math.max(1, Math.floor(draft.cellSize * draft.post.scale / 100)), columns = Math.min(draft.post.columns, count), rows = Math.ceil(count / columns);
    return { count, cell, columns, rows, width: columns * cell, height: rows * cell };
}
export function parseSequenceRecipe(value: unknown): SequenceRecipe | null {
    const recipe = value as SequenceRecipe;
    if (!recipe || !recipe.draft || !Array.isArray(recipe.cells)) return null;
    const draft = parseSequenceDraft(JSON.stringify(recipe.draft)), raw = parseProcessDraft(JSON.stringify({ source: recipe.raw })).source, original = parseProcessDraft(JSON.stringify({ source: recipe.original })).source;
    if (!raw || !original || raw.width !== draft.cellSize * 6 || raw.height !== draft.cellSize * draft.duration || !/^[\da-f]{64}$/i.test(recipe.digest)) return null;
    const plan = sequencePlan(draft.duration, draft.post), size = sequenceSize(draft), cells: SequenceCell[] = [];
    if (recipe.cells.length !== plan.length) return null;
    for (const [i, cell] of recipe.cells.entries()) {
        if (!cell || cell.sourceIndex !== plan[i].sourceIndex || cell.delayMs !== plan[i].delayMs || cell.x !== i % size.columns * size.cell || cell.y !== Math.floor(i / size.columns) * size.cell || cell.width !== size.cell || cell.height !== size.cell) return null;
        cells.push({ ...plan[i], x: cell.x, y: cell.y, width: cell.width, height: cell.height,
            preview: typeof cell.preview === 'string' && /^(data:image\/|https?:|asset:)/.test(cell.preview) ? cell.preview : '', previewAssetId: typeof cell.previewAssetId === 'string' ? cell.previewAssetId : undefined });
    }
    return { draft, raw, original, cells, digest: recipe.digest, prompt: typeof recipe.prompt === 'string' ? recipe.prompt.slice(0, 12000) : '' };
}
export function sequenceProblem(draft: SequenceDraft) {
    return !draft.reference ? '请先添加角色参考图。' : !draft.description.trim() ? '请描述角色要完成的动作。' : '';
}
export function sequencePrompt(draft: SequenceDraft, page = sequenceLayout(draft.duration)) {
    const count = draft.duration * 6;
    return [
        `绘制同一角色的游戏动作序列。本次动作总长 ${draft.duration} 秒，按时间均匀拆成 ${count} 帧，本次需要完整绘制全部帧。`,
        `动作描述：${draft.description.trim()}`,
        '第一张输入图确定角色身份。逐帧保留体型、脸部、服装、配色、装备与左右非对称细节；自由改变肢体姿态，不把参考图简单旋转、平移或缩放来充当动作。',
        `第二张图是格位示意，仅参考布局。返回一张方形图，严格等分为 ${page.grid} × ${page.grid} 格，按从左到右、从上到下排列前 ${page.count} 格；剩余格子保持底色。示意图的文字、格线和标记都不能出现在结果里。`,
        '从动作的起始状态开始，逐渐展开准备、运动和收势；各帧需要清楚可辨的姿态变化，并覆盖完整动作的全局进度。',
        '锁定相机、画面缩放、角色大小和脚底基准；跳跃或位移按描述发生，不能把每帧独立居中。头发、手脚与装备均完整留在格内，四边留约 10% 余量。每格仅一个角色，不串格，不添加环境或投影。',
        draft.loop ? '整段动作自然循环，末帧能接回第一帧，但不复制第一帧作为末帧。' : '动作单向完成，在最后一帧自然收势，不强制回到初始姿态。',
        draft.style === 'pixel' ? '使用清晰像素簇、有限且稳定的配色与硬边，不添加抗锯齿、运动模糊或摄影景深。' : '保持参考图的线条、材质与渲染方式，所有帧使用一致的细节密度。',
        `所有背景均为纯 ${draft.color}，不要增加该颜色的服装饰品。禁止棋盘格、背景渐变、文字、编号、网格、水印、箭头和额外人物。只返回动作序列图。`,
    ].join('\n\n');
}
/** Only touch the transparent contour band; retain interior colours and components larger than two pixels. */
export function cleanSequenceEdge(image: ProcessImage, post: SequencePost, key: number[]): ProcessImage {
    const data = new Uint8ClampedArray(image.data), { width, height } = image;
    if (!post.radius || !post.strength) return { ...image, data };
    const mask = new Uint8ClampedArray(data); erodeAlpha(mask, width, height, post.radius);
    const channel = key.indexOf(Math.max(...key)), other = [0, 1, 2].filter(c => c !== channel), chroma = key[channel] - Math.max(...other.map(c => key[c]));
    for (let p = 0; p < data.length; p += 4) {
        if (!data[p + 3] || mask[p + 3] >= data[p + 3]) continue;
        if (data[p + 3] < post.alpha) { data[p + 3] = 0; continue; }
        if (chroma > 80) { const base = Math.max(...other.map(c => data[p + c])); data[p + channel] -= Math.max(0, data[p + channel] - base) * post.strength / 100; }
    }
    if (post.clean) {
        const visited = new Uint8Array(width * height), queue = new Uint32Array(width * height);
        for (let first = 0; first < visited.length; first++) {
            if (visited[first] || !data[first * 4 + 3]) continue;
            let head = 0, tail = 1; queue[0] = first; visited[first] = 1;
            while (head < tail) { const p = queue[head++], x = p % width, y = Math.floor(p / width);
                for (let yy = Math.max(0, y - 1); yy <= Math.min(height - 1, y + 1); yy++) for (let xx = Math.max(0, x - 1); xx <= Math.min(width - 1, x + 1); xx++) { const next = yy * width + xx; if (!visited[next] && data[next * 4 + 3]) { visited[next] = 1; queue[tail++] = next; } }
            }
            if (tail <= 2) for (let i = 0; i < tail; i++) data[queue[i] * 4 + 3] = 0;
        }
    }
    return { ...image, data };
}
export function processSequenceFrame(image: ProcessImage, draft: SequenceDraft) {
    let result: ProcessImage = { ...image, data: new Uint8ClampedArray(image.data) };
    const key = [1, 3, 5].map(i => parseInt(draft.color.slice(i, i + 2), 16));
    if (!draft.post.skipCutout) clearDirectionBackground(result.data, image.width, image.height, key, 36);
    result = cleanSequenceEdge(result, draft.post, key);
    const size = Math.max(1, Math.floor(draft.cellSize * draft.post.scale / 100));
    return resizeProcessImage(result, size, size, true, true);
}
export function packSequencePixels(frames: ProcessImage[], columns: number): ProcessImage {
    if (!frames.length || frames.length > 24) throw new Error('动作帧数无效。');
    columns = Math.min(Math.max(1, Math.round(columns)), frames.length);
    const cell = frames[0], width = columns * cell.width, height = Math.ceil(frames.length / columns) * cell.height;
    if (!Number.isInteger(cell.width) || !Number.isInteger(cell.height) || cell.width < 1 || cell.height < 1 || width * height > 16777216 || frames.some(f => f.width !== cell.width || f.height !== cell.height || f.data.length !== f.width * f.height * 4)) throw new Error('动作帧尺寸不一致或序列图过大。');
    const data = new Uint8ClampedArray(width * height * 4);
    frames.forEach((frame, index) => { for (let y = 0; y < frame.height; y++) data.set(frame.data.subarray(y * frame.width * 4, (y + 1) * frame.width * 4), ((Math.floor(index / columns) * frame.height + y) * width + index % columns * frame.width) * 4); });
    return { data, width, height };
}
export function quantizeSequence(image: ProcessImage, colors: number) {
    return colors ? optimizePixels(image, parsePixelDraft(JSON.stringify({ mode: 'colors', options: { colors, metric: 'rgb', dither: false } }))) : image;
}
export function sequenceGif(frames: ProcessImage[], delays: number[], loop: boolean) {
    const packed = packSequencePixels(frames, 6), optimized = optimizePixels(packed, parsePixelDraft(JSON.stringify({ mode: 'colors', options: { colors: 255, metric: 'rgb', dither: false } })));
    const opaque = optimized.palette.length ? optimized.palette : [[0, 0, 0]], palette = [[0, 0, 0], ...opaque], encoder = GIFEncoder();
    const write = encoder.writeFrame as (data: Uint8Array, width: number, height: number, options: { palette: number[][]; delay: number; transparent: boolean; transparentIndex: number; dispose: number; repeat: number }) => void;
    frames.forEach((frame, i) => { const pixels = applyPalette(frame.data, opaque); for (let p = 0; p < pixels.length; p++) pixels[p] = frame.data[p * 4 + 3] < 128 ? 0 : pixels[p] + 1;
        write(pixels, frame.width, frame.height, { palette, delay: delays[i], transparent: true, transparentIndex: 0, dispose: 2, repeat: loop ? 0 : -1 }); });
    encoder.finish(); return new Blob([new Uint8Array(encoder.bytes())], { type: 'image/gif' });
}
