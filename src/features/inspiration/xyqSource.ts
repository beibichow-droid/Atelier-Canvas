import { isInspirationCaseAllowed } from './inspirationSafety';
import type { InspirationCase, SourceSnapshot } from './inspirationLibrary';
import catalog from './xyqCatalog.json';

export const XYQ_SOURCE_ID = 'xyq-skills';
export const XYQ_PAGE = 'https://xyq.jianying.com/skill';
export { XYQ_CATALOG_VERSION } from './inspirationCatalogVersions';
/** 短于这句的正文和卡片简介一样，技能全文没有加载出来。 */
const MIN_XYQ_PROMPT_CHARS = 80;
/** 这些预览是 HEVC，当前播放器解不开。 */
const XYQ_UNPLAYABLE_VIDEO_IDS = new Set([
    'sk_ugc_524ef6347346f6eafcf7bfc2',
    'sk_ugc_6e30b65780a1773303',
    'sk_ugc_70ef8c1ff18de80e987e3626',
]);

export function xyqCases(): InspirationCase[] {
    const items: InspirationCase[] = catalog.filter(item => [...item.prompt.trim()].length >= MIN_XYQ_PROMPT_CHARS).map(item => ({
        id: `${XYQ_SOURCE_ID}:${item.id}`, sourceId: XYQ_SOURCE_ID, title: item.title,
        description: item.description, prompt: item.prompt, images: item.images,
        video: XYQ_UNPLAYABLE_VIDEO_IDS.has(item.id) ? '' : item.video,
        videoPage: `${XYQ_PAGE}?skill_id=${item.id}`, author: item.author || '小云雀',
        url: `${XYQ_PAGE}?skill_id=${item.id}`, tags: ['小云雀', ...item.tags],
    }));
    return items.filter(isInspirationCaseAllowed);
}

export function xyqSnapshot(now = Date.now()): SourceSnapshot {
    const items = xyqCases();
    if (items.length < 150) throw new Error('小云雀技能无法读取，已保留上次内容');
    return { items, syncedAt: now };
}

export async function syncXyqSource(signal: AbortSignal): Promise<SourceSnapshot> {
    signal.throwIfAborted();
    return xyqSnapshot();
}
