import { fetchWithTauriProxy } from '../../utils/tauriProxy';
import { inspirationImageUrl } from './inspirationMedia';
import { parseInspirationSource, safeUrl, sourceDataUrl, type InspirationCase, type InspirationSource } from './inspirationLibrary';
import { isInspirationCaseAllowed } from './inspirationSafety';

const ORIGIN = 'https://youmind.com';
const resolvedVideos = new Map<string, string>();
const legacyPages = new Map<string, string>();
// Public category landing pages only. Further pagination requires a YouMind account.
const CATEGORIES = [
    ['', '所有提示词'], ['brand-commercial', '品牌 / 产品广告'], ['cinematic-showcase', '电影级场景'],
    ['social-lifestyle', '生活记录'], ['short-film', '短片'], ['music-video', '音乐视频'],
    ['ugc-talking-head', '口播广告'], ['explainer-tutorial', '讲解 / 教程'],
    ['channel-intro', '品牌素材'], ['game-cinematic', '游戏宣传片'],
];

export function youmindVideoId(page = ''): string {
    const valid = safeUrl(page);
    if (!valid) return '';
    const url = new URL(valid);
    if (url.origin !== ORIGIN) return '';
    if (/^\/(?:[\w-]+\/)?video-prompts\//.test(url.pathname)) return url.pathname.match(/(?:\/|-)(\d+)\/?$/)?.[1] || '';
    return /^\/(?:[\w-]+\/)?[\w-]+-prompts\/?$/.test(url.pathname) && /^\d+$/.test(url.searchParams.get('id') || '') ? url.searchParams.get('id')! : '';
}

async function readPublicPage(url: string, signal: AbortSignal): Promise<string> {
    signal.throwIfAborted();
    // Existing desktop/dev proxy is for this small HTML response, never for video bytes.
    const response = await fetchWithTauriProxy(inspirationImageUrl(url), {
        signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]), credentials: 'omit',
    });
    signal.throwIfAborted();
    if (!response.ok) throw new Error(`YouMind 暂不可用（HTTP ${response.status}），已保留上次内容`);
    const html = await response.text();
    signal.throwIfAborted();
    if (html.length > 2_000_000) throw new Error('YouMind 页面过大，已保留上次内容');
    return html;
}

export function parseYouMindVideo(html: string): string {
    // Only the detail's actual video element; never pick a related case or execute page scripts.
    const video = html.match(/<video\b[^>]*>[\s\S]*?<\/video>/i)?.[0] || '';
    const src = video.match(/<(?:video|source)\b[^>]*\bsrc=["']([^"']+)["']/i)?.[1] || '';
    return /\.(?:mp4|webm)(?:\?|$)/i.test(src) ? safeUrl(src) : '';
}

export async function resolveYouMindVideo(page: string, signal: AbortSignal, refresh = false): Promise<string> {
    const id = youmindVideoId(page);
    if (!id) return '';
    signal.throwIfAborted();
    if (refresh) resolvedVideos.delete(id);
    if (resolvedVideos.has(id)) return resolvedVideos.get(id)!;
    const video = parseYouMindVideo(await readPublicPage(`${ORIGIN}/zh-CN/video-prompts/${id}`, signal));
    signal.throwIfAborted();
    if (video) {
        resolvedVideos.set(id, video);
        if (resolvedVideos.size > 64) resolvedVideos.delete(resolvedVideos.keys().next().value!);
    }
    return video;
}

export function canResolveYouMindVideo(item: InspirationCase, source: InspirationSource): boolean {
    return Boolean(youmindVideoId(item.videoPage)) || source.repo === 'YouMind-OpenLab/awesome-seedance-2-prompts';
}

export async function resolveYouMindCaseVideo(item: InspirationCase, source: InspirationSource, signal: AbortSignal, refresh = false): Promise<string> {
    let page = item.videoPage || legacyPages.get(item.id) || '';
    if (!youmindVideoId(page) && !legacyPages.has(item.id) && source.repo === 'YouMind-OpenLab/awesome-seedance-2-prompts') {
        // Older local snapshots predate videoPage. Read the small README once, not every video.
        const entries = parseInspirationSource(source, await readPublicPage(sourceDataUrl(source), signal));
        for (const entry of entries) {
            legacyPages.set(entry.id, entry.videoPage || '');
            if (legacyPages.size > 256) legacyPages.delete(legacyPages.keys().next().value!);
        }
        page = legacyPages.get(item.id) || entries.find(entry => entry.title === item.title && entry.author === item.author)?.videoPage || '';
    }
    return resolveYouMindVideo(page, signal, refresh);
}

// Decode the public page's JSON/text records as data. Long prompt strings use UTF-8 byte lengths.
function pageRecords(html: string): Map<string, unknown> {
    const stream = [...html.matchAll(/self\.__next_f\.push\(\[1,("(?:[^"\\]|\\.)*")\]\)/g)].map(match => JSON.parse(match[1])).join('');
    const bytes = new TextEncoder().encode(stream), decoder = new TextDecoder(), records = new Map<string, unknown>();
    let offset = 0;
    while (offset < bytes.length) {
        const colon = bytes.indexOf(58, offset);
        if (colon < 0) break;
        const id = decoder.decode(bytes.subarray(offset, colon));
        offset = colon + 1;
        if (bytes[offset] === 84) {
            const comma = bytes.indexOf(44, offset);
            if (comma < 0) break;
            const length = Number.parseInt(decoder.decode(bytes.subarray(offset + 1, comma)), 16);
            if (!Number.isFinite(length) || comma + 1 + length > bytes.length) break;
            records.set(id, decoder.decode(bytes.subarray(comma + 1, comma + 1 + length)));
            offset = comma + 1 + length;
        } else {
            const newline = bytes.indexOf(10, offset), end = newline < 0 ? bytes.length : newline;
            const value = decoder.decode(bytes.subarray(offset, end));
            if (value.startsWith('[') || value.startsWith('{')) {
                try { records.set(id, JSON.parse(value)); } catch { /* Non-JSON framework records are not prompt data. */ }
            }
            offset = end + 1;
        }
    }
    return records;
}

export function parseYouMindCases(source: InspirationSource, html: string, category: string): InspirationCase[] {
    const records = pageRecords(html);
    const text = (value: unknown): string => {
        if (typeof value !== 'string') return '';
        if (/^\$[\da-f]+$/.test(value)) return typeof records.get(value.slice(1)) === 'string' ? records.get(value.slice(1)) as string : '';
        return value === '$undefined' ? '' : value.trim();
    };
    const page = [...records.values()].find(value => Array.isArray(value) && value[3]?.model === 'seedance-2.0' && Array.isArray(value[3]?.prompts)) as unknown[] | undefined;
    if (!page) throw new Error('YouMind 公开页面格式已变化，已保留上次内容');
    const rows = (page[3] as { prompts: Record<string, unknown>[] }).prompts;
    return rows.flatMap(row => {
        if (!row || !Number.isSafeInteger(row.id) || Number(row.id) <= 0 || !Array.isArray(row.videos)) return [];
        const video = row.videos.find(value => value && typeof value.sourceUrl === 'string' && /\.(?:mp4|webm)(?:\?|$)/i.test(value.sourceUrl) && safeUrl(value.sourceUrl));
        const title = text(row.title), prompt = text(row.translatedContent) || text(row.content);
        const thumbnail = video && safeUrl(text(video.thumbnail));
        if (!video || !thumbnail || !title || !prompt) return [];
        const slug = text(row.slug);
        const videoPage = `${ORIGIN}/zh-CN/video-prompts/${slug ? `${encodeURIComponent(slug)}-` : ''}${row.id}`;
        const item: InspirationCase = {
            id: `${source.id}:youmind-${row.id}`, sourceId: source.id, title, prompt,
            description: text(row.description), images: [thumbnail], video: safeUrl(video.sourceUrl), videoPage,
            author: text((row.author as { name?: unknown } | null)?.name), url: safeUrl(text(row.sourceLink)) || videoPage,
            tags: [category, ...(row.featured === true ? ['精选'] : [])], nsfw: row.nsfw === true,
        };
        return isInspirationCaseAllowed(item) ? [item] : [];
    });
}

export function mergeYouMindCases(existing: InspirationCase[], incoming: InspirationCase[]): InspirationCase[] {
    const items = [...existing];
    const byId = new Map(items.map((item, index) => [youmindVideoId(item.videoPage) || item.id, index]));
    const byTitle = new Map(items.map((item, index) => [`${item.title}\n${item.author}`, index]));
    for (const item of incoming) {
        const key = youmindVideoId(item.videoPage) || item.id;
        const index = byId.get(key) ?? byTitle.get(`${item.title}\n${item.author}`);
        if (index === undefined) {
            byId.set(key, items.length); byTitle.set(`${item.title}\n${item.author}`, items.length); items.push(item);
        } else {
            const previous = items[index];
            // Existing identities, favorites and prompt bodies survive website enrichment.
            items[index] = { ...item, ...previous, video: item.video || previous.video, videoPage: item.videoPage || previous.videoPage,
                images: item.images.length ? item.images : previous.images, description: previous.description || item.description,
                tags: [...new Set([...previous.tags, ...item.tags])] };
            byId.set(key, index);
        }
    }
    return items.filter(isInspirationCaseAllowed);
}

export async function syncYouMindVideos(source: InspirationSource, items: InspirationCase[], previous: InspirationCase[], signal: AbortSignal): Promise<InspirationCase[]> {
    let result = mergeYouMindCases(items, previous);
    for (let offset = 0; offset < CATEGORIES.length; offset += 2) {
        const pages = await Promise.all(CATEGORIES.slice(offset, offset + 2).map(async ([slug, category]) => {
            const url = `${ORIGIN}/zh-CN/seedance-2-0-prompts/explore${slug ? `?categories=${slug}` : ''}`;
            return parseYouMindCases(source, await readPublicPage(url, signal), category);
        }));
        signal.throwIfAborted();
        for (const page of pages) result = mergeYouMindCases(result, page);
    }
    return result;
}
