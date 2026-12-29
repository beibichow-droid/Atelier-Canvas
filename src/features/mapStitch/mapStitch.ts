import { parseProcessDraft } from '../gameImageProcess/gameImageProcess';
import { SCENE_STYLES } from '../sceneGeneration/sceneGeneration';
import type { MatteMedia } from '../imageMatte/imageMatte';
import { PLATFORM_GROUP_AUTO } from '../../utils/platformGroupTokens';

export const MAP_VIEWS = [{ id: 'topdown', label: '正俯视', rule: '镜头垂直向下，以正交俯视绘制；没有地平线、天空、透视消失点或远景。' },
    { id: 'isometric', label: '45°', rule: '使用固定 45° 等距投影，建筑朝向与原图一致；平行线不汇聚，比例不随距离变化，不添加天空或远景虚化。' },
    { id: 'side', label: '横板', rule: '使用严格正交前视，地形与建筑正面平行于画面；禁止俯视、斜视、等距角、消失点与向纵深收缩的线条。' }] as const;
export const MAP_DIRECTIONS = [{ id: 'up', label: '向上' }, { id: 'left', label: '向左' }, { id: 'right', label: '向右' }, { id: 'down', label: '向下' }] as const;
export type MapDirection = typeof MAP_DIRECTIONS[number]['id'];
export type MapMark = { kind: 'rect'; erase: boolean; x: number; y: number; width: number; height: number } | { kind: 'brush'; erase: boolean; size: number; points: { x: number; y: number }[] };
export type MapDocument = { media: MatteMedia; offsetX: number; offsetY: number; marks: MapMark[] };
export type MapDraft = { document?: MapDocument; previous?: MapDocument; view: typeof MAP_VIEWS[number]['id']; style: typeof SCENE_STYLES[number]['id']; description: string;
    direction: MapDirection; band: number; split: number; modelId: string; group: string; savedApiKeyId: string; ratio: string; resolution: string };
export type MapRecipe = { draft: MapDraft; operation: string; seam?: number };
export const MAX_MAP_PIXELS = 4096 * 4096;
const n = (value: unknown, fallback: number, min: number, max: number) => typeof value === 'number' && Number.isFinite(value) ? Math.max(min, Math.min(max, Math.round(value))) : fallback;
export function mapMarks(raw: unknown): MapMark[] {
    if (!Array.isArray(raw)) return [];
    return raw.slice(0, 128).flatMap((m): MapMark[] => {
        if (!m || typeof m !== 'object') return [];
        if (m.kind === 'rect') return [{ kind: 'rect', erase: m.erase === true, x: n(m.x, 0, 0, 16384), y: n(m.y, 0, 0, 16384), width: n(m.width, 1, 1, 16384), height: n(m.height, 1, 1, 16384) }];
        if (m.kind === 'brush' && Array.isArray(m.points) && m.points.length) return [{ kind: 'brush', erase: m.erase === true, size: n(m.size, 24, 1, 512), points: m.points.slice(0, 256).map((p: any) => ({ x: n(p?.x, 0, 0, 16384), y: n(p?.y, 0, 0, 16384) })) }];
        return [];
    });
}
function mapDocument(value: any): MapDocument | undefined {
    const media = parseProcessDraft(JSON.stringify({ source: value?.media })).source;
    return media ? { media, offsetX: n(value.offsetX, 0, -1000000, 1000000), offsetY: n(value.offsetY, 0, -1000000, 1000000), marks: mapMarks(value.marks) } : undefined;
}
export function parseMapDraft(raw: string | null): MapDraft {
    let v: any = {}; try { v = JSON.parse(raw || '{}') || {}; } catch { /* Empty draft. */ }
    const text = (key: string, fallback = '') => typeof v[key] === 'string' ? v[key] : fallback;
    return { document: mapDocument(v.document), previous: mapDocument(v.previous), view: MAP_VIEWS.some(view => view.id === v.view) ? v.view : 'topdown', style: SCENE_STYLES.some(style => style.id === v.style) ? v.style : 'pixel',
        description: text('description').slice(0, 4000), direction: MAP_DIRECTIONS.some(d => d.id === v.direction) ? v.direction : 'right', band: n(v.band, 256, 16, 2048), split: [1, 4, 8, 12].includes(v.split) ? v.split : 1,
        modelId: text('modelId'), group: text('group', PLATFORM_GROUP_AUTO) === 'auto' ? PLATFORM_GROUP_AUTO : text('group', PLATFORM_GROUP_AUTO), savedApiKeyId: text('savedApiKeyId'), ratio: text('ratio', '1:1'), resolution: text('resolution', '1K') };
}
export function mapExpansion(width: number, height: number, direction: MapDirection, band: number) {
    const horizontal = direction === 'left' || direction === 'right', x = direction === 'left' ? band : 0, y = direction === 'up' ? band : 0;
    return { width: width + (horizontal ? band : 0), height: height + (horizontal ? 0 : band), x, y,
        band: { x: direction === 'right' ? width : 0, y: direction === 'down' ? height : 0, width: horizontal ? band : width, height: horizontal ? height : band } };
}
/** Chunks include neighbouring context, but their write regions partition the new band exactly. */
export function mapPatches(width: number, height: number, direction: MapDirection, band: number, split: number) {
    const horizontal = direction === 'left' || direction === 'right', length = horizontal ? height : width, count = Math.min(split, length), context = Math.min(256, horizontal ? width : height), overlap = Math.min(64, Math.floor(length / count / 4));
    return Array.from({ length: count }, (_, i) => {
        const a = Math.floor(i * length / count), b = Math.floor((i + 1) * length / count), low = Math.max(0, a - overlap), high = Math.min(length, b + overlap);
        const source = horizontal ? { x: direction === 'left' ? 0 : width - context, y: low, width: context, height: high - low } : { x: low, y: direction === 'up' ? 0 : height - context, width: high - low, height: context };
        const place = { x: direction === 'left' ? band : 0, y: direction === 'up' ? band : 0 };
        const target = horizontal ? { x: direction === 'left' ? 0 : context, y: a - low, width: band, height: b - a } : { x: a - low, y: direction === 'up' ? 0 : context, width: b - a, height: band };
        const destination = horizontal ? { x: direction === 'left' ? 0 : width, y: a } : { x: a, y: direction === 'up' ? 0 : height };
        return { source, place, target, destination, width: source.width + (horizontal ? band : 0), height: source.height + (horizontal ? 0 : band) };
    });
}
export function mapPrompt(draft: MapDraft, patch?: { width: number; height: number }, chunk?: { index: number; count: number }) {
    return [patch ? `补全这张 ${patch.width} × ${patch.height} 的游戏地图边带画布。以已有内容为上下文，只为新扩展的透明区域绘制连续地形；保持已绘制区域。返回同一宽高比例的完整图像，不裁切、不加边框。` : '绘制一张可用于游戏的完整环境地图，路线与地形清楚，四周自然延续。',
        MAP_VIEWS.find(view => view.id === draft.view)!.rule, SCENE_STYLES.find(style => style.id === draft.style)!.instruction,
        '延续相邻地形的纹理颗粒、物体尺度、色板和光源，避免接缝、重复边框、突变与距离雾。画面不含角色、文字、UI、水印或烟雾。',
        draft.description.trim() ? `环境内容与补充需求：${draft.description.trim()}` : '根据已有环境自然延伸道路、地形与植被。',
        ...(chunk ? [`当前为第 ${chunk.index + 1}/${chunk.count} 块。保持已有图块的边缘连续，不改变已有道路的走向。`] : [])].join('\n\n');
}
export function mapRequestFrame(width: number, height: number, ratios: readonly string[]) {
    const choices = ratios.map(label => { const [a, b] = label.split(':').map(Number); return { label, ratio: a / b }; }).filter(choice => Number.isFinite(choice.ratio) && choice.ratio > 0);
    choices.sort((a, b) => Math.abs(Math.log(a.ratio / (width / height))) - Math.abs(Math.log(b.ratio / (width / height))));
    const chosen = choices[0] || { label: 'Auto', ratio: width / height }, paddedWidth = Math.max(width, height * chosen.ratio), paddedHeight = Math.max(height, width / chosen.ratio);
    const scale = Math.min(1, 1536 / Math.max(paddedWidth, paddedHeight)), outWidth = Math.max(1, Math.round(paddedWidth * scale)), outHeight = Math.max(1, Math.round(paddedHeight * scale));
    return { width: outWidth, height: outHeight, scale, left: Math.max(0, Math.floor((outWidth - width * scale) / 2)), top: Math.max(0, Math.floor((outHeight - height * scale) / 2)), ratio: chosen.label };
}
export function mapProblem(draft: MapDraft) {
    if (!draft.document) return '请导入地图，或先生成第一张地图。';
    const out = mapExpansion(draft.document.media.width, draft.document.media.height, draft.direction, draft.band);
    return out.width * out.height > MAX_MAP_PIXELS || out.width > 16384 || out.height > 16384 ? '扩展后地图超过尺寸预算，请减小边带宽度。' : '';
}
export function shiftMapMarks(marks: MapMark[], x: number, y: number): MapMark[] {
    return marks.map(mark => mark.kind === 'rect' ? { ...mark, x: mark.x + x, y: mark.y + y } : { ...mark, points: mark.points.map(p => ({ x: p.x + x, y: p.y + y })) });
}
export function pasteMapPatch(destination: Uint8ClampedArray, width: number, pixels: Uint8ClampedArray, patch: ReturnType<typeof mapPatches>[number]) {
    for (let y = 0; y < patch.target.height; y++) {
        const from = ((patch.target.y + y) * patch.width + patch.target.x) * 4, to = ((patch.destination.y + y) * width + patch.destination.x) * 4;
        destination.set(pixels.subarray(from, from + patch.target.width * 4), to);
    }
}
export function mapSeam(data: Uint8ClampedArray, width: number, height: number, direction: MapDirection, band: number) {
    const vertical = direction === 'left' || direction === 'right', edge = direction === 'left' || direction === 'up' ? band : (vertical ? width : height) - band;
    let sum = 0, count = 0;
    for (let i = 0; i < (vertical ? height : width); i++) {
        const p = (vertical ? i * width + edge : edge * width + i) * 4, before = p - (vertical ? 4 : width * 4);
        if (!data[p + 3] || !data[before + 3]) continue;
        for (let c = 0; c < 3; c++) { sum += Math.abs(data[p + c] - data[before + c]); count++; }
    }
    return count ? sum / count : 0;
}
