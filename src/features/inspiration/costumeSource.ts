import type { ScriptOutput } from '../scriptWriter/scriptWriterTransfer';
import { fetchWithTauriProxy } from '../../utils/tauriProxy';
import type { InspirationCase, SourceSnapshot } from './inspirationLibrary';
import { isInspirationCaseAllowed } from './inspirationSafety';

const BASE = 'https://ai-costume-gallery.pages.dev/';
const CATEGORIES: Record<string, [string, string]> = {
    SPR: ['春', '春季'], SUM: ['夏', '夏季'], AUT: ['秋', '秋季'], WIN: ['冬', '冬季'],
    LNG: ['ランジェリー', '内衣'], PTY: ['パーティ', '派对'], SWM: ['水着', '泳装'], SXY: ['セクシー', '性感风格'],
};
const GARMENTS: Record<string, string> = {
    dress: '连衣裙', skirt: '半身裙', pants: '长裤', shorts: '短裤', blouse: '衬衫', shirt: '衬衫',
    jacket: '夹克', coat: '外套', cardigan: '开衫', knit: '针织', sweater: '毛衣', camisole: '吊带',
    denim: '牛仔', lace: '蕾丝', satin: '缎面', velvet: '丝绒', ribbon: '蝴蝶结', floral: '碎花',
    sneakers: '运动鞋', sandals: '凉鞋', boots: '靴子', heels: '高跟鞋', stockings: '长筒袜',
    bikini: '比基尼', swimsuit: '泳衣', bra: '文胸', lingerie: '内衣', bag: '包', hat: '帽子',
    white: '白色', black: '黑色', pink: '粉色', blue: '蓝色', green: '绿色', red: '红色', beige: '米色',
};

export function costumeCases(data: unknown): InspirationCase[] {
    if (!Array.isArray(data)) throw new Error('服装目录格式已变化，已保留上次内容');
    const items = new Map<string, InspirationCase>();
    for (const row of data) {
        if (!row || typeof row !== 'object' || typeof row.id !== 'string' || !/^(SPR|SUM|AUT|WIN|LNG|PTY|SWM|SXY)-\d{4}$/.test(row.id)) continue;
        const [original, category] = CATEGORIES[row.id.split('-')[0]];
        if (row.カテゴリ !== original || typeof row.キーワード !== 'string' || !row.キーワード.trim()
            || row.サムネ !== `thumbs/${row.id}.webp` || row.画像 !== `img/${row.id}.webp` || row.原寸 !== `png/${row.id}.png`) continue;
        const keywords = row.キーワード.trim();
        const tags = [...new Set([category, ...keywords.toLowerCase().split(/\s+/).map((word: string) => GARMENTS[word]).filter(Boolean)])];
        const prompt = `参考图片中的服装搭配，保留服装的版型、层次、配色、面料质感与配饰。仅参考服装，人物、姿势和背景按创作设定调整。\n分类：${category}\n服装关键词：${keywords}`;
        const item: InspirationCase = {
            id: `ai-costume-gallery:${row.id}`, sourceId: 'ai-costume-gallery', title: `${row.id} · ${category}服装`,
            description: `${tags.join(' · ')}。纯服装参考，可将原图添加到画布。`, prompt,
            images: [`${BASE}${row.サムネ}`], video: '', author: 'ギア（@giaaibusi）', url: BASE, tags,
            referenceImage: { id: row.id, angle: '服装', thumbnail: `${BASE}${row.画像}`, image: `${BASE}${row.原寸}` },
        };
        if (isInspirationCaseAllowed(item)) items.set(item.id, item);
    }
    if (!items.size) throw new Error('未找到可用的服装参考，已保留上次内容');
    return [...items.values()];
}

export async function costumeSnapshot(): Promise<SourceSnapshot> {
    return { items: costumeCases((await import('./costumeCatalog.json')).default), syncedAt: Date.now() };
}

export async function syncCostumeSource(signal: AbortSignal): Promise<SourceSnapshot> {
    const response = await fetchWithTauriProxy(BASE, { signal, credentials: 'omit' });
    if (!response.ok) throw new Error(`同步失败（HTTP ${response.status}），已保留上次内容`);
    const html = await response.text();
    signal.throwIfAborted();
    if (html.length > 4_000_000) throw new Error('服装目录过大，已保留上次内容');
    // Parse only the site's JSON catalog; never execute its scripts.
    const match = html.match(/^const D\s*=\s*(\[.*\]);\s*$/m);
    if (!match) throw new Error('服装目录结构已变化，已保留上次内容');
    return { items: costumeCases(JSON.parse(match[1])), syncedAt: Date.now() };
}

export function costumeReferenceOutput(item: InspirationCase): ScriptOutput {
    if (item.sourceId !== 'ai-costume-gallery' || !item.referenceImage || !isInspirationCaseAllowed(item)) throw new Error('请选择有效的服装参考');
    return { id: item.id, category: '服装参考', title: item.title, referenceImage: item.referenceImage.image, ratio: '2:3', text: item.prompt, prompt: item.prompt };
}
