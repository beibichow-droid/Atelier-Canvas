import { cropProcessImage, parseProcessDraft, resizeProcessImage, type ProcessImage } from '../gameImageProcess/gameImageProcess';
import { directionPixelBounds } from '../eightDirections/eightDirections';
import type { MatteMedia } from '../imageMatte/imageMatte';
import type { HistoryItem } from '../../types';

export const STARTER_SIZES = [16, 24, 32, 48, 64, 96] as const;
export type StarterMatte = { color: string; tolerance: number; holes: boolean };
export type StarterDraft = { description: string; reference?: MatteMedia; draws: number; randomEach: boolean; matte: StarterMatte; modelId: string; group: string; savedApiKeyId: string; resolution: string; resultId: string };
export type StarterStats = { exterior: number; enclosed: number; protected: number; bounds: { x: number; y: number; width: number; height: number } };
export type StarterVariant = { size: number; media: MatteMedia };
export type StarterRecipe = { draft: StarterDraft; original: MatteMedia; variants: StarterVariant[]; stats?: StarterStats; prompt: string; batchId: string; draw: number };
const number = (value: unknown, initial: number, low: number, high: number) => typeof value === 'number' && Number.isFinite(value) ? Math.max(low, Math.min(high, Math.round(value))) : initial;
export function parseStarterDraft(raw: string | null): StarterDraft {
    let value: any = {}; try { value = JSON.parse(raw || '{}') || {}; } catch { /* Start with an empty draft. */ }
    const text = (key: string, initial = '') => typeof value[key] === 'string' ? value[key] : initial, matte = value.matte || {};
    return { description: text('description').slice(0, 2000), reference: parseProcessDraft(JSON.stringify({ source: value.reference })).source,
        draws: number(value.draws, 1, 1, 10), randomEach: value.randomEach === true,
        matte: { color: /^#[\da-f]{6}$/i.test(matte.color) ? matte.color : '#00ff00', tolerance: number(matte.tolerance, 30, 0, 120), holes: matte.holes !== false },
        modelId: text('modelId'), group: text('group') === 'auto' ? '' : text('group'), savedApiKeyId: text('savedApiKeyId'), resolution: text('resolution', '1K'), resultId: text('resultId') };
}
export function starterProblem(draft: StarterDraft) { return !draft.randomEach && !draft.reference && !draft.description.trim() ? '请填写角色描述，或添加一张参考图。' : ''; }
export function randomStarterDescription(random = Math.random) {
    const pick = (values: string[]) => values[Math.min(values.length - 1, Math.max(0, Math.floor(random() * values.length)))];
    return `${pick(['苔原信使', '星港修理师', '蘑菇森林向导', '沙海寻路人', '钟塔守夜者', '浮岛炼金学徒', '深海探险家', '雪原料理师'])}，${pick(['圆润短身形', '轻巧的少年体型', '结实的小个子', '修长的冒险者体型'])}，${pick(['靛蓝与暖橙配色', '松绿与米白配色', '砖红与深灰配色', '紫罗兰与金色点缀', '青蓝与皮革棕配色'])}，${pick(['戴护目镜，挎着小工具包', '穿短斗篷，腰间挂着地图筒', '戴软帽，背着旅行背包', '穿围巾和皮靴，拿一盏小灯', '佩戴星形徽记，双手自然垂下'])}。`;
}
export function starterPrompt(draft: StarterDraft) {
    return [
        '为二维游戏设计一个完整、易辨识的像素角色，交付一张单角色立绘。',
        draft.reference ? '输入图片只用来确定角色身份。保留轮廓特征、发型、服装、标志物和主配色，将其重新设计为清楚的像素簇；不要复制输入图的场景和排版。' : '输入图片是纯色工作底板，不是角色参考。依据文字从头设计一个原创人物，不在底板上添加场景。',
        `角色设定：${draft.description.trim() || '以角色参考图为准，整理成适合小尺寸辨认的像素形象。'}`,
        '正面或轻微三分之四角度，自然站姿，画面中只有一个角色；头部、手、脚以及携带物完整可见。角色占画面高度约 80%，周围留少量干净底色，脚下不画地面。',
        '用稳定有限的颜色、明确的明暗分组和硬边像素块表达体积。避免细碎纹理、柔焦、抗锯齿光晕与运动模糊；缩到 16 至 96 像素时，身份和轮廓仍应清晰。',
        `所有空白区域使用统一的纯 ${draft.matte.color}。角色服饰尽量避开这类底色；不加投影、渐变、棋盘格、网格、文字、尺寸标注、边框或水印。`,
        '只画一个完整角色，不画六个版本，不输出动作表、九宫格、分镜或多视角拼图。六档尺寸由工具在本地从同一原图生成。',
    ].join('\n\n');
}
export function parseStarterRecipe(value: unknown): StarterRecipe | null {
    const recipe = value as StarterRecipe; if (!recipe || !recipe.draft || !Array.isArray(recipe.variants) || recipe.variants.length > 6) return null;
    const original = parseProcessDraft(JSON.stringify({ source: recipe.original })).source; if (!original) return null;
    const variants: StarterVariant[] = [], seen = new Set<number>();
    for (const variant of recipe.variants) {
        const media = parseProcessDraft(JSON.stringify({ source: variant?.media })).source;
        if (!media || !STARTER_SIZES.includes(variant.size as typeof STARTER_SIZES[number]) || seen.has(variant.size) || Math.max(media.width, media.height) !== variant.size) return null;
        seen.add(variant.size); variants.push({ size: variant.size, media });
    }
    const stats = recipe.stats, bounds = stats?.bounds;
    return { draft: parseStarterDraft(JSON.stringify(recipe.draft)), original, variants, prompt: typeof recipe.prompt === 'string' ? recipe.prompt.slice(0, 12000) : '', batchId: typeof recipe.batchId === 'string' ? recipe.batchId : '', draw: number(recipe.draw, 1, 1, 10),
        stats: stats && bounds && [bounds.x, bounds.y, bounds.width, bounds.height, stats.exterior, stats.enclosed, stats.protected].every(v => Number.isInteger(v) && v >= 0) && bounds.width > 0 && bounds.height > 0 && bounds.x + bounds.width <= original.width && bounds.y + bounds.height <= original.height ? { exterior: stats.exterior, enclosed: stats.enclosed, protected: stats.protected, bounds: { x: bounds.x, y: bounds.y, width: bounds.width, height: bounds.height } } : undefined };
}
/** Classify colour components once: exterior background, credible interior holes, or protected detail. */
export function processStarterPixels(image: ProcessImage, options: StarterMatte) {
    const { width, height } = image, count = width * height;
    if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1 || count > 16777216 || image.data.length !== count * 4) throw new Error('角色原图尺寸无效或超过 1677 万像素。');
    const data = new Uint8ClampedArray(image.data), flags = new Uint8Array(count), queue = new Uint32Array(count), rgb = [1, 3, 5].map(i => parseInt(options.color.slice(i, i + 2), 16));
    const limit = options.tolerance ** 2, strict = Math.min(6, options.tolerance) ** 2;
    const distance = (i: number) => rgb.reduce((sum, value, channel) => sum + (data[i * 4 + channel] - value) ** 2, 0);
    for (let i = 0; i < count; i++) if (!data[i * 4 + 3] || distance(i) <= limit) flags[i] = 1;
    let exterior = 0, enclosed = 0, protectedCount = 0;
    for (let first = 0; first < count; first++) {
        if (flags[first] !== 1) continue;
        let head = 0, tail = 0, visible = 0, exact = 0, boundary = false;
        const visit = (i: number) => { if (flags[i] === 1) { flags[i] = 2; queue[tail++] = i; } }; visit(first);
        while (head < tail) {
            const i = queue[head++], x = i % width, y = Math.floor(i / width);
            if (x === 0 || y === 0 || x === width - 1 || y === height - 1) boundary = true;
            if (data[i * 4 + 3]) { visible++; if (distance(i) <= strict) exact++; }
            if (x) visit(i - 1); if (x + 1 < width) visit(i + 1); if (y) visit(i - width); if (y + 1 < height) visit(i + width);
        }
        if (boundary || options.holes && visible >= 5 && exact >= Math.ceil(visible * .95)) {
            for (let j = 0; j < tail; j++) data[queue[j] * 4 + 3] = 0;
            if (boundary) exterior += visible; else enclosed += visible;
        } else protectedCount += visible;
    }
    const bounds = directionPixelBounds(data, width, height); if (!bounds) throw new Error('未检测到可见角色，请降低容差或换一种去背底色。');
    const cropped = cropProcessImage({ data, width, height }, { left: bounds.x, top: bounds.y, right: width - bounds.x - bounds.width, bottom: height - bounds.y - bounds.height });
    return { stats: { exterior, enclosed, protected: protectedCount, bounds: { x: bounds.x, y: bounds.y, width: bounds.width, height: bounds.height } },
        variants: STARTER_SIZES.map(size => { const scale = size / Math.max(cropped.width, cropped.height), width = Math.max(1, Math.round(cropped.width * scale)), height = Math.max(1, Math.round(cropped.height * scale)); return { size, image: resizeProcessImage(cropped, width, height, false, true) }; }) };
}
export function starterVariantItem(item: HistoryItem, variant: StarterVariant): HistoryItem {
    const media = variant.media;
    return { ...item, id: `${item.id}-${variant.size}`, url: media.url, originalUrl: media.url || undefined, _assetId: media.assetId, thumbnailUrl: media.thumbnailUrl, width: media.width, height: media.height,
        _ossRemoteUrl: media.assetId ? undefined : media.url, _ossThumbnailUrl: media.assetId ? undefined : media.thumbnailUrl, _globalOssUrlOnly: !media.assetId, ossUploaded: !media.assetId };
}
