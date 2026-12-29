import { fetchWithTauriProxy } from '../../utils/tauriProxy';
import { isInspirationCaseAllowed } from './inspirationSafety';
import { safeUrl, type InspirationCase, type InspirationSource, type SourceSnapshot } from './inspirationLibrary';

const CDN = 'https://cdn.leaderai.top/oss/moban-image';

function text(value: unknown): string { return typeof value === 'string' ? value.trim() : ''; }

/** 预览流是 HEVC，当前播放器解不了，只会停在封面。缩略视频是 H.264，和原站悬停播放用的是同一条。 */
export function leaderPlaybackUrl(url: string): string {
    if (!url.includes('leaderai.top')) return url;
    try {
        const parsed = new URL(url);
        const path = decodeURIComponent(parsed.pathname);
        const next = path.replace(/预览流视频(?=(?:-\d+)?\.mp4$)/, '缩略视频');
        if (next === path) return url;
        parsed.pathname = next;
        return parsed.href;
    } catch {
        return url;
    }
}

export function leaderCatalogUrl(source: InspirationSource): string {
    const folder = source.kind === 'video' ? 'video_prompt' : 'image_prompt';
    const file = source.kind === 'video' ? 'vids_index.json' : 'imgs_index.json';
    return `${CDN}/${folder}/${file}`;
}

/** 索引里的长提示词会被截断；中文译文优先，和立得详情页一致。 */
export function chooseLeaderPrompt(chinese: string, original: string): string {
    return chinese.trim() || original.trim();
}

function assetName(value: unknown): string {
    const name = Array.isArray(value) ? text(value[0]) : text(value);
    return name && !name.includes('/') && !name.includes('\\') && !name.includes('..') ? name : '';
}

function assetUrl(folder: string, uuid: string, name: string): string {
    if (!/^[a-zA-Z0-9_-]+$/.test(uuid) || !name) return '';
    return safeUrl(`${CDN}/${folder}/${uuid.charAt(0).toLowerCase()}/${uuid}/${name}`);
}

function rows(data: unknown): Record<string, unknown>[] {
    if (!Array.isArray(data) || !Array.isArray(data[0])) throw new Error('立得提示词目录格式已变化，已保留上次内容');
    const keys = data[0].map(column => Array.isArray(column) ? text(column[0]) : text(column));
    return data.slice(1).filter(Array.isArray).map(row => {
        const record: Record<string, unknown> = {};
        keys.forEach((key, index) => { if (key) record[key] = row[index]; });
        return record;
    });
}

export function parseLeaderCatalog(source: InspirationSource, data: unknown): InspirationCase[] {
    const folder = source.kind === 'video' ? 'video_prompt/vids_src' : 'image_prompt/imgs_src';
    const page = sourceUrlFor(source);
    const items = rows(data).flatMap(row => {
        const uuid = text(row.uuid);
        if (row.public !== true || !uuid) return [];
        const prompt = chooseLeaderPrompt(text(row.prompt_cn), text(row.prompt_origin));
        const title = text(row.title);
        const images = (Array.isArray(row.imgs) ? row.imgs : []).map(image => assetUrl(folder, uuid, assetName(image))).filter(Boolean);
        if (!title || !prompt || !images.length || prompt.length > 100_000) return [];
        const videoName = source.kind === 'video' ? assetName(row.vids_thumb) || (assetName(row.vids) || '预览流视频.mp4').replace(/^预览流视频/, '缩略视频') : '';
        const catalog = text(row.catalog).replace(/^\d+_/, '');
        const models = Array.isArray(row.model_tags) ? row.model_tags.map(text).filter(Boolean) : [];
        const item: InspirationCase = {
            id: `${source.id}:${uuid}`, sourceId: source.id, title, description: '', prompt, images,
            video: videoName ? leaderPlaybackUrl(assetUrl(folder, uuid, videoName)) : '',
            promptSource: assetUrl(folder, uuid, 'meta.json'),
            author: text(row.author), url: page, tags: [...new Set([catalog, ...models].filter(Boolean))],
        };
        return isInspirationCaseAllowed(item) ? [{ item, time: typeof row.timestamp === 'number' ? row.timestamp : 0 }] : [];
    });
    if (!items.length) throw new Error('未找到可读取的立得提示词，已保留上次内容');
    return items.sort((a, b) => b.time - a.time).map(entry => entry.item);
}

function sourceUrlFor(source: InspirationSource): string {
    return source.kind === 'video' ? 'https://www.leaderai.top/#/preset-prompt-page?type=video' : 'https://www.leaderai.top/#/preset-prompt-page';
}

export async function resolveLeaderPrompt(item: InspirationCase, signal: AbortSignal): Promise<InspirationCase> {
    if (!item.promptSource) return item;
    try {
        const response = await fetchWithTauriProxy(item.promptSource, { signal, credentials: 'omit' });
        signal.throwIfAborted();
        if (!response.ok) return item;
        const meta = await response.json() as { prompt_cn?: unknown; prompt_origin?: unknown };
        signal.throwIfAborted();
        const full = chooseLeaderPrompt(text(meta.prompt_cn), text(meta.prompt_origin));
        if (!full) return item;
        return { ...item, prompt: full.length >= item.prompt.length ? full : item.prompt, promptSource: undefined };
    } catch (error) {
        if (signal.aborted) throw error;
        return item;
    }
}

async function readLeaderCatalog(url: string, signal: AbortSignal): Promise<unknown> {
    const parse = async (response: Response) => {
        if (!response.ok) throw new Error(`立得提示词同步失败（HTTP ${response.status}），已保留上次内容`);
        return response.json();
    };
    // 视频索引在 OSS 上带 Content-Encoding: gzip。桌面代理未解压时，JSON 解析会失败，再由浏览器直接拉取。
    try {
        return await parse(await fetchWithTauriProxy(url, { signal, credentials: 'omit' }));
    } catch (error) {
        if (signal.aborted || (error instanceof Error && error.message.includes('已保留上次内容'))) throw error;
        const response = await fetch(url, { signal, credentials: 'omit' });
        signal.throwIfAborted();
        try {
            return await parse(response);
        } catch (fallback) {
            if (fallback instanceof Error && fallback.message.includes('已保留上次内容')) throw fallback;
            throw new Error('立得提示词目录无法读取，已保留上次内容');
        }
    }
}

export async function syncLeaderSource(source: InspirationSource, signal: AbortSignal): Promise<SourceSnapshot> {
    const data = await readLeaderCatalog(leaderCatalogUrl(source), signal);
    signal.throwIfAborted();
    return { items: parseLeaderCatalog(source, data), syncedAt: Date.now() };
}
