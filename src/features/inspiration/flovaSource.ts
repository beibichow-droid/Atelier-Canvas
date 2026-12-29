import { isInspirationCaseAllowed } from './inspirationSafety';
import type { InspirationCase, SourceSnapshot } from './inspirationLibrary';
import catalog from './flovaCatalog.json';

export const FLOVA_SOURCE_ID = 'flova-skills';
export const FLOVA_PAGE = 'https://flova.tv/zh-CN/skill/';
export { FLOVA_CATALOG_VERSION } from './inspirationCatalogVersions';

export function flovaCases(): InspirationCase[] {
    const items: InspirationCase[] = catalog.map(item => ({
        id: `${FLOVA_SOURCE_ID}:${item.id}`, sourceId: FLOVA_SOURCE_ID, title: item.title,
        description: item.description, prompt: item.prompt, images: item.image ? [item.image] : [], video: item.video,
        videoPage: `${FLOVA_PAGE}?skill_id=${item.id}`, author: item.author || 'Flova',
        url: `${FLOVA_PAGE}?skill_id=${item.id}`, tags: ['Flova Skill', ...item.tags],
    }));
    return items.filter(isInspirationCaseAllowed);
}

export function flovaSnapshot(now = Date.now()): SourceSnapshot {
    const items = flovaCases();
    if (items.length < 150) throw new Error('Flova Skill 无法读取，已保留上次内容');
    return { items, syncedAt: now };
}

export async function syncFlovaSource(signal: AbortSignal): Promise<SourceSnapshot> {
    signal.throwIfAborted();
    return flovaSnapshot();
}
