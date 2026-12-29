import rawCatalog from './catalog.json';
import type { ProcessImage } from '../gameImageProcess/gameImageProcess';

export const ELEMENTS = ['fire', 'water', 'ice', 'lightning', 'neutral'] as const;
export const USAGES = ['hit', 'ground', 'burst', 'charge', 'projectile', 'ambient'] as const;
export const SIZES = [64, 128, 256] as const;
export const EFFECT_FORMATS = ['poster', 'gif', 'sequence', 'blackGif', 'blackSequence', 'godot'] as const;
export const EFFECT_ORIGIN = 'https://frameronin.com';

export const ELEMENT_LABELS: Record<EffectElement, string> = { fire: '火', water: '水', ice: '冰', lightning: '雷', neutral: '通用' };
export const USAGE_LABELS: Record<EffectUsage, string> = { hit: '命中', ground: '地面', burst: '爆发', charge: '蓄力', projectile: '投射', ambient: '待机' };

export type EffectElement = typeof ELEMENTS[number];
export type EffectUsage = typeof USAGES[number];
export type EffectFormat = typeof EFFECT_FORMATS[number];
export type EffectAsset = {
    id: string; templateId?: string; width: number; height: number; frames: number; bytes?: number;
    gif: string; poster: string; sequence: string; blackGif?: string; blackSequence?: string; sequenceColumns?: number; godot?: string;
};
export type EffectStyle = { id: string; label: string; version: number; assets: EffectAsset[] };
export type EffectEntry = { id: string; title: string; element: EffectElement; usages?: EffectUsage[]; description?: string; styles: EffectStyle[] };
export type EffectCatalog = { schemaVersion: 1; effects: EffectEntry[] };
export type EffectCard = {
    id: string; title: string; element: EffectElement; usages: EffectUsage[]; description: string;
    styleCount: number; sizes: number[]; ratio: number; frames: number; poster: string | null; gif: string | null; bytes: number;
};
export type EffectDraft = { element: '' | EffectElement; usage: '' | EffectUsage; keyword: string; selectedId: string; size: number; styleIndex: number; hue: number; blackBg: boolean };
export type EffectRecipe = { effectId: string; title: string; assetId: string; format: EffectFormat; hue: number; width: number; height: number };
export type EffectQuery = { effectId?: string; keyword?: string; element?: string; usage?: string; size?: number; styleIndex?: number };

export const EFFECT_DRAFT: EffectDraft = { element: '', usage: '', keyword: '', selectedId: '', size: 128, styleIndex: 0, hue: 0, blackBg: false };
const PNG_FORMATS = new Set<EffectFormat>(['poster', 'sequence', 'blackSequence']);

export function readEffectCatalog(raw: unknown): EffectCatalog {
    const doc = (typeof raw === 'string' ? JSON.parse(raw) : raw) as EffectCatalog | null;
    if (!doc || doc.schemaVersion !== 1) throw new Error('特效序列版本无法识别');
    if (!Array.isArray(doc.effects) || !doc.effects.length) throw new Error('特效序列里没有条目');
    return doc;
}

export const effectCatalog = readEffectCatalog(rawCatalog);
const byId = new Map(effectCatalog.effects.map(effect => [effect.id, effect]));
const searchText = new Map(effectCatalog.effects.map(effect => [effect.id, [effect.title, effect.description || '', effect.element, ...(effect.usages ?? [])].join(' ').toLowerCase()]));
const placed = new Map<string, { effect: EffectEntry; styleIndex: number; asset: EffectAsset }>();
for (const effect of effectCatalog.effects) effect.styles.forEach((style, styleIndex) => style.assets.forEach(asset => placed.set(`${effect.id}:${asset.id}`, { effect, styleIndex, asset })));

const longEdge = (asset: EffectAsset) => Math.max(asset.width, asset.height);
export function countByElement(effects: readonly EffectEntry[]) {
    return Object.fromEntries(ELEMENTS.map(element => [element, effects.filter(effect => effect.element === element).length])) as Record<EffectElement, number>;
}
export function browseEffects(doc: EffectCatalog, query: { element?: string | null; usage?: string | null; keyword?: string } = {}) {
    const needle = String(query.keyword || '').trim().toLowerCase();
    return doc.effects.filter(effect => {
        if (query.element && effect.element !== query.element) return false;
        if (query.usage && !(effect.usages ?? []).includes(query.usage as EffectUsage)) return false;
        return !needle || (searchText.get(effect.id) ?? '').includes(needle);
    });
}
export function sizedTake(effect: EffectEntry, styleIndex = 0, size: number | null = null) {
    const style = effect.styles[styleIndex] ?? effect.styles[0];
    if (!style?.assets.length) return null;
    const hit = size ? style.assets.find(asset => longEdge(asset) === size) : undefined;
    if (hit) return { style, asset: hit, exact: true };
    const asset = style.assets.reduce((best, item) => item.width > best.width ? item : best);
    return { style, asset, exact: false };
}
export function longEdges(effect: EffectEntry) {
    return [...new Set(effect.styles.flatMap(style => style.assets.map(longEdge)))].sort((a, b) => a - b);
}
export function effectCard(effect: EffectEntry): EffectCard {
    const preview = sizedTake(effect, 0, 128) ?? sizedTake(effect);
    const largest = sizedTake(effect)?.asset;
    return {
        id: effect.id, title: effect.title, element: effect.element, usages: effect.usages ?? [], description: effect.description ?? '',
        styleCount: effect.styles.length, sizes: longEdges(effect),
        ratio: largest ? Number((largest.width / largest.height).toFixed(3)) : 1,
        frames: largest?.frames ?? 0, poster: preview?.asset.poster ?? null, gif: preview?.asset.gif ?? null, bytes: largest?.bytes ?? 0,
    };
}

export function parseEffectDraft(raw: string | null): EffectDraft {
    let data: Partial<EffectDraft> = {};
    try { data = raw ? JSON.parse(raw) as Partial<EffectDraft> : {}; } catch { data = {}; }
    const size = SIZES.includes(Number(data.size) as typeof SIZES[number]) ? Number(data.size) : 128;
    return {
        element: ELEMENTS.includes(data.element as EffectElement) ? data.element as EffectElement : '',
        usage: USAGES.includes(data.usage as EffectUsage) ? data.usage as EffectUsage : '',
        keyword: String(data.keyword || '').slice(0, 80),
        selectedId: String(data.selectedId || '').slice(0, 80),
        size, styleIndex: Math.max(0, Math.min(40, Math.floor(Number(data.styleIndex) || 0))),
        hue: Math.max(-180, Math.min(180, Math.round(Number(data.hue) || 0))),
        blackBg: data.blackBg === true,
    };
}

export function parseEffectRecipe(value: unknown): EffectRecipe | null {
    if (!value || typeof value !== 'object') return null;
    const recipe = value as Partial<EffectRecipe>;
    if (!recipe.effectId || !recipe.assetId || !recipe.title) return null;
    return {
        effectId: String(recipe.effectId), title: String(recipe.title), assetId: String(recipe.assetId),
        format: EFFECT_FORMATS.includes(recipe.format as EffectFormat) ? recipe.format as EffectFormat : 'poster',
        hue: Math.max(-180, Math.min(180, Math.round(Number(recipe.hue) || 0))),
        width: Number(recipe.width) || 0, height: Number(recipe.height) || 0,
    };
}

export function effectAssetUrl(rel: string) {
    const path = String(rel || '').replace(/^\/+/, '');
    if (!/^effects\/[a-z0-9][a-z0-9._-]*\.(gif|png|zip)$/i.test(path)) throw new Error('素材路径无效');
    return `${EFFECT_ORIGIN}/${path}`;
}

export function effectFileName(title: string, assetId: string, format: EffectFormat) {
    const safe = title.replace(/[\\/:*?"<>|]/g, '-').trim().slice(0, 40) || 'effect';
    const ext = format === 'godot' ? 'zip' : format === 'gif' || format === 'blackGif' ? 'gif' : 'png';
    return `${safe}-${assetId}.${ext}`;
}

export function assetPath(asset: EffectAsset, format: EffectFormat) {
    const path = format === 'poster' ? asset.poster : format === 'gif' ? asset.gif : format === 'sequence' ? asset.sequence : format === 'blackGif' ? asset.blackGif : format === 'blackSequence' ? asset.blackSequence : asset.godot;
    if (!path) throw new Error('这份素材没有对应文件');
    return path;
}

function rotateChannels(r: number, g: number, b: number, degrees: number) {
    const rn = r / 255, gn = g / 255, bn = b / 255;
    const max = Math.max(rn, gn, bn), min = Math.min(rn, gn, bn), delta = max - min;
    if (!delta) return [r, g, b];
    const light = (max + min) / 2;
    const sat = delta / (1 - Math.abs(2 * light - 1));
    const base = max === rn ? ((gn - bn) / delta) % 6 : max === gn ? (bn - rn) / delta + 2 : (rn - gn) / delta + 4;
    const hue = ((base * 60 + degrees) % 360 + 360) % 360;
    const chroma = (1 - Math.abs(2 * light - 1)) * sat;
    const x = chroma * (1 - Math.abs((hue / 60) % 2 - 1));
    const match = light - chroma / 2;
    const sector = [[chroma, x, 0], [x, chroma, 0], [0, chroma, x], [0, x, chroma], [x, 0, chroma], [chroma, 0, x]][Math.floor(hue / 60)] || [0, 0, 0];
    return sector.map(channel => Math.max(0, Math.min(255, Math.round((channel + match) * 255))));
}

export function shiftHue(image: ProcessImage, hue: number): ProcessImage {
    if (!hue) return image;
    const out = new Uint8ClampedArray(image.data);
    for (let i = 0; i < out.length; i += 4) {
        if (!out[i + 3]) continue;
        const [r, g, b] = rotateChannels(out[i], out[i + 1], out[i + 2], hue);
        out[i] = r; out[i + 1] = g; out[i + 2] = b;
    }
    return { data: out, width: image.width, height: image.height };
}

export function acceptsHue(format: EffectFormat) { return PNG_FORMATS.has(format); }

export function pickEffect(query: EffectQuery) {
    const effectId = String(query.effectId || '').trim();
    const effect = effectId ? byId.get(effectId) : browseEffects(effectCatalog, query)[0];
    if (!effect) return null;
    const resolved = sizedTake(effect, query.styleIndex ?? 0, query.size ?? null);
    return resolved ? { effect, ...resolved } : null;
}

export function locateEffect(effectId: string, assetId: string) {
    const hit = placed.get(`${effectId}:${assetId}`);
    if (hit) return { ...hit, size: longEdge(hit.asset) };
    const effect = byId.get(effectId), asset = effect?.styles[0]?.assets[0];
    return effect && asset ? { effect, styleIndex: 0, asset, size: longEdge(asset) } : null;
}
