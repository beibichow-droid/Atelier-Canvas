import { isInspirationCaseAllowed } from './inspirationSafety';
import type { InspirationCase, SourceSnapshot } from './inspirationLibrary';

export const HANDRAW_SOURCE_ID = 'handraw-style';
const REPO = 'https://github.com/yang0/handraw-style';
const IMAGE_ROOT = 'https://raw.githubusercontent.com/yang0/handraw-style/master/';
const THEME = '【请在此输入画面主题，或在生图模型中垫入你的照片】';
const THEME_EN = '[Enter theme here, or attach your photo in the image AI]';
const KIND_TAG = { style: '手绘风格', layout: '排版图型', color: '主题色' } as const;

type HandrawKind = keyof typeof KIND_TAG;
type HandrawRow = {
    id: string; kind: HandrawKind; title: string; description: string;
    prompt: string; image: string; author: string; tags: string[];
};

function kindOf(id: string): HandrawKind | '' {
    if (/^C-\d{2}$/.test(id)) return 'color';
    if (/^(?:SB|SC|IG|IP|EC)-\d{3}$/.test(id)) return 'layout';
    if (/^[A-Z]{2}-\d{3}$/.test(id)) return 'style';
    return '';
}

function imageOf(id: string, kind: HandrawKind): string {
    if (kind === 'style') return `images/individual/${id.slice(0, 2)}/${id}.webp`;
    if (kind === 'color') return `images/colors/${id}.webp`;
    const folder = { SB: 'comic-storyboards', SC: 'social-cards', IG: 'infographics', IP: 'ip-characters', EC: 'ecommerce' }[id.slice(0, 2)];
    return `images/layouts/${folder}/${id}.webp`;
}

function handrawCase(row: unknown): InspirationCase {
    if (!row || typeof row !== 'object') throw new Error('手绘风格目录格式已变化，已保留上次内容');
    const item = row as HandrawRow;
    const kind = kindOf(item.id);
    const image = kind ? imageOf(item.id, kind) : '';
    const prose = item.prompt?.split(`${IMAGE_ROOT}${image}`).join('') || '';
    if (!kind || item.kind !== kind || item.image !== image || !item.title.startsWith(`${item.id} · `)
        || !item.description.trim() || !item.author.trim() || !item.prompt.includes(THEME) || !item.prompt.includes(THEME_EN)
        || (kind !== 'layout' && prose.includes(item.id))
        || (kind === 'style' && !item.prompt.includes('风格名称：'))
        || (kind === 'color' && !item.prompt.includes('主题色：'))
        || item.tags.length !== 2 || !item.tags[0].trim() || item.tags[1] !== KIND_TAG[kind]) {
        throw new Error('手绘风格目录格式已变化，已保留上次内容');
    }
    return {
        id: `${HANDRAW_SOURCE_ID}:${item.id}`, sourceId: HANDRAW_SOURCE_ID, title: item.title,
        description: item.description, prompt: item.prompt, images: [`${IMAGE_ROOT}${image}`], video: '',
        author: item.author, url: REPO, tags: [item.tags[0], item.tags[1]],
    };
}

export function handrawCases(data: unknown): InspirationCase[] {
    if (!Array.isArray(data)) throw new Error('手绘风格目录格式已变化，已保留上次内容');
    const items: InspirationCase[] = [];
    const ids = new Set<string>();
    for (const row of data) {
        const item = handrawCase(row);
        if (ids.has(item.id) || !isInspirationCaseAllowed(item)) throw new Error('手绘风格目录格式已变化，已保留上次内容');
        ids.add(item.id);
        items.push(item);
    }
    if (items.length < 500) throw new Error('未找到可用的手绘风格案例，已保留上次内容');
    return items;
}

export async function handrawSnapshot(now = Date.now()): Promise<SourceSnapshot> {
    return { items: handrawCases((await import('./handrawCatalog.json')).default), syncedAt: now };
}

export async function syncHandrawSource(signal: AbortSignal): Promise<SourceSnapshot> {
    signal.throwIfAborted();
    return handrawSnapshot();
}
