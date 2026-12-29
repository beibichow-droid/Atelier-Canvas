import { isInspirationCaseAllowed } from './inspirationSafety';
import type { InspirationCase, SourceSnapshot } from './inspirationLibrary';
import catalog from './h3Catalog.json';

export const H3_SOURCE_ID = 'minimax-h3';
export const H3_PAGE = 'https://design.minimax.io';
export { H3_CATALOG_VERSION } from './inspirationCatalogVersions';

export function h3Cases(): InspirationCase[] {
    const items: InspirationCase[] = catalog.map(item => ({
        id: `${H3_SOURCE_ID}:${item.id}`, sourceId: H3_SOURCE_ID, title: item.title,
        description: item.description, prompt: item.prompt, images: item.image ? [item.image] : [], video: item.video,
        videoPage: H3_PAGE, author: 'MiniMax Design', url: H3_PAGE, tags: ['官方 Skill', ...item.tags],
    }));
    return items.filter(isInspirationCaseAllowed);
}

export function h3Snapshot(now = Date.now()): SourceSnapshot {
    const items = h3Cases();
    if (items.length < 60) throw new Error('MiniMax H3 官方 Skill 无法读取，已保留上次内容');
    return { items, syncedAt: now };
}

export async function syncH3Source(signal: AbortSignal): Promise<SourceSnapshot> {
    signal.throwIfAborted();
    return h3Snapshot();
}
