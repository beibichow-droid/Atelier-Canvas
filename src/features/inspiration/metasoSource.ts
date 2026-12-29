import { isInspirationCaseAllowed } from './inspirationSafety';
import type { InspirationCase, SourceSnapshot } from './inspirationLibrary';
import catalog from './metasoCatalog.json';

export const METASO_SOURCE_ID = 'metaso-h3';
export { METASO_CATALOG_VERSION } from './inspirationCatalogVersions';

export function metasoCases(): InspirationCase[] {
    return catalog.items.map(item => ({
        id: `${METASO_SOURCE_ID}:${item.id}`, sourceId: METASO_SOURCE_ID, title: item.title,
        description: item.description, prompt: item.prompt, images: [item.image], video: item.video,
        videoPage: item.videoPage, author: '秘塔', url: item.url, tags: item.tags,
    })).filter(isInspirationCaseAllowed);
}

export function metasoSnapshot(now = Date.now()): SourceSnapshot {
    const items = metasoCases();
    if (!items.length) throw new Error('秘塔 H3 案例无法读取，已保留上次内容');
    return { items, syncedAt: now };
}

export async function syncMetasoSource(signal: AbortSignal): Promise<SourceSnapshot> {
    signal.throwIfAborted();
    return metasoSnapshot();
}
