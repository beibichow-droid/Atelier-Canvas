import { isInspirationCaseAllowed } from './inspirationSafety';
import type { InspirationCase, SourceSnapshot } from './inspirationLibrary';
import catalog from './skillPlazaCatalog.json';

export const LOVART_SOURCE_ID = 'lovart-skills';
export const LOVART_PAGE = 'https://www.lovart.ai/zh/skills';
export { LOVART_CATALOG_VERSION } from './inspirationCatalogVersions';

export function lovartCases(): InspirationCase[] {
    const items: InspirationCase[] = catalog.map(item => ({
        id: `${LOVART_SOURCE_ID}:${item.id}`, sourceId: LOVART_SOURCE_ID, title: item.title,
        description: item.description, prompt: item.prompt, images: item.images, video: item.video,
        videoPage: `${LOVART_PAGE}/${item.id}`, author: item.author || 'Lovart',
        url: `${LOVART_PAGE}/${item.id}`, tags: ['Lovart', ...item.tags],
    }));
    return items.filter(isInspirationCaseAllowed);
}

export function lovartSnapshot(now = Date.now()): SourceSnapshot {
    const items = lovartCases();
    if (items.length < 500) throw new Error('Lovart 技能无法读取，已保留上次内容');
    return { items, syncedAt: now };
}

export async function syncLovartSource(signal: AbortSignal): Promise<SourceSnapshot> {
    signal.throwIfAborted();
    return lovartSnapshot();
}
