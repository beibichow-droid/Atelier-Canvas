import { isInspirationCaseAllowed } from './inspirationSafety';
import type { InspirationCase, SourceSnapshot } from './inspirationLibrary';
import catalog from './jimengCatalog.json';

export const JIMENG_SOURCE_ID = 'jimeng-skills';
export const JIMENG_PAGE = 'https://jimeng.jianying.com/ai-tool/explore';
export { JIMENG_CATALOG_VERSION } from './inspirationCatalogVersions';

export function jimengCases(): InspirationCase[] {
    const items: InspirationCase[] = catalog.map(item => ({
        id: `${JIMENG_SOURCE_ID}:${item.id}`, sourceId: JIMENG_SOURCE_ID, title: item.title,
        description: item.description, prompt: item.prompt, images: item.image ? [item.image] : [], video: item.video,
        videoPage: `${JIMENG_PAGE}?skill_id=${item.id}`, author: item.author || '即梦',
        url: `${JIMENG_PAGE}?skill_id=${item.id}`, tags: ['Jimeng', ...item.tags],
    }));
    return items.filter(isInspirationCaseAllowed);
}

export function jimengSnapshot(now = Date.now()): SourceSnapshot {
    const items = jimengCases();
    if (items.length < 250) throw new Error('Jimeng 技能无法读取，已保留上次内容');
    return { items, syncedAt: now };
}

export async function syncJimengSource(signal: AbortSignal): Promise<SourceSnapshot> {
    signal.throwIfAborted();
    return jimengSnapshot();
}
