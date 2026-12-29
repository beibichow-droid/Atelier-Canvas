import { isInspirationCaseAllowed } from './inspirationSafety';
import { safeUrl, type InspirationCase, type SourceSnapshot } from './inspirationLibrary';
import catalog from './mokeCatalog.json';
import prompts from './mokePromptCatalog.json';
import seed from './mokeSeed.json';

export { MOKE_SELECTION_VERSION } from './inspirationCatalogVersions';
const PROMPT_PAGE = 'https://www.mokeaigc.com/cinematique.html';

export function hasInspirationMediaOrPrompt(item: Pick<InspirationCase, 'images' | 'video' | 'prompt'>): boolean {
    return item.images.length > 0 || !!item.video || !!item.prompt.trim();
}

export function parseMokeCase(entry: typeof catalog[number], data: { item?: Record<string, unknown> }, prompt: string): InspirationCase | null {
    const item = data.item;
    if (!item || item.visibility !== 'PUBLIC' || item.security_is_safe !== true || item.version_status !== 'PUBLISHED') return null;
    if (!prompt.trim() || /^\s*(?:<!doctype|<html)/i.test(prompt) || prompt.length > 200_000) throw new Error('MOKE 原文格式异常，已保留上次内容');
    const owner = String(item.owner_id || '').replace(/^moke:/, '');
    const result: InspirationCase = {
        id: `moke-skills:${entry.namespace}/${entry.slug}`, sourceId: 'moke-skills', title: entry.title,
        description: String(item.summary_zh || item.summary || ''), prompt,
        images: entry.cover ? [entry.cover] : [], video: '', author: String(item.owner_display_name || owner),
        url: `https://www.mokeaigc.com/skills/${[owner, entry.namespace, entry.slug].map(encodeURIComponent).join('/')}`,
        tags: ['创作方法', entry.namespace.includes('video') ? '影视创作' : '提示词'],
    };
    return isInspirationCaseAllowed(result) ? result : null;
}

function promptCase(entry: typeof prompts[number]): InspirationCase | null {
    const title = entry.title.trim();
    const prompt = entry.prompt.trim();
    if (!title || !prompt || prompt.length > 200_000 || /^\s*(?:<!doctype|<html)/i.test(prompt)) return null;
    const image = entry.image ? safeUrl(entry.image) : '';
    const result: InspirationCase = {
        id: `moke-skills:prompt/${entry.id}`, sourceId: 'moke-skills', title,
        description: entry.description.trim(), prompt, images: image ? [image] : [], video: '', author: 'MOKE AIGC',
        url: `${PROMPT_PAGE}#${encodeURIComponent(entry.category)}`,
        tags: ['提示词', entry.section, entry.category].map(value => value.trim()).filter(Boolean),
    };
    return isInspirationCaseAllowed(result) ? result : null;
}

export function mokeCases(): InspirationCase[] {
    const items = seed.items.filter(item => isInspirationCaseAllowed(item) && hasInspirationMediaOrPrompt(item));
    const seen = new Set(items.map(item => item.id));
    for (const entry of prompts) {
        const item = promptCase(entry);
        if (!item || seen.has(item.id)) continue;
        seen.add(item.id);
        items.push(item);
    }
    return items;
}

export function mokeSnapshot(now = Date.now()): SourceSnapshot {
    const items = mokeCases();
    if (items.length < 15000) throw new Error('MOKE 技能无法读取，已保留上次内容');
    return { items, syncedAt: now };
}

export async function syncMokeSource(signal: AbortSignal): Promise<SourceSnapshot> {
    signal.throwIfAborted();
    return mokeSnapshot();
}
