import type { ScriptOutput } from '../scriptWriter/scriptWriterTransfer';
import { fetchWithTauriProxy } from '../../utils/tauriProxy';
import type { InspirationCase, SourceSnapshot } from './inspirationLibrary';
import { isInspirationCaseAllowed } from './inspirationSafety';

export const ROLE_SOURCE_ID = 'nopree-role';
const SITE = 'https://role.nopree.com/roles/';
const API = 'https://role.nopree.com/api/roles/cn.json';
const IMAGE_HOST = 'https://img.nopree.com/assets/';

function text(value: unknown): string { return typeof value === 'string' ? value.trim() : ''; }

function imageUrl(value: unknown, slug: string): string {
    const url = text(value);
    // Only accept the site's own image host for this role's slug.
    return url.startsWith(`${IMAGE_HOST}${slug}.`) && !/[\s"'<>]/.test(url) ? url : '';
}

export function roleCases(data: unknown): InspirationCase[] {
    const rows = (data as { items?: unknown })?.items;
    if (!Array.isArray(rows)) throw new Error('角色库数据格式已变化，已保留上次内容');
    const items = new Map<string, InspirationCase>();
    for (const row of rows) {
        if (!row || typeof row !== 'object') continue;
        const id = text(row.id), slug = text(row.slug), prompt = text(row.prompt), negative = text(row.negative);
        if (!/^Nr-[a-z]\d{6}$/i.test(id) || slug !== id.toLowerCase() || !prompt) continue;
        const thumbnail = imageUrl(row.image, slug), original = imageUrl(row.original, slug);
        if (!thumbnail || !original) continue;
        const facets = [text(row.kindLabel), text(row.country), text(row.gender), text(row.style), text(row.face_style)].filter(Boolean);
        const tags = [...new Set([...facets, ...(Array.isArray(row.tags) ? row.tags.map(text).filter(Boolean) : [])])];
        const fullPrompt = negative ? `${prompt}\n\n反向约束：\n${negative}` : prompt;
        const item: InspirationCase = {
            id: `${ROLE_SOURCE_ID}:${slug}`, sourceId: ROLE_SOURCE_ID, title: id,
            description: `${tags.join(' · ')}。人物三视图（正面、侧面、背面），可将原图添加到画布锁定角色。图片由 AI 生成，不代表真实的人。`,
            prompt: fullPrompt, images: [thumbnail], video: '', author: 'NoPreeRole', url: `${SITE}${slug}/`, tags,
            referenceImage: { id: slug, angle: '三视图', thumbnail, image: original },
        };
        if (isInspirationCaseAllowed(item)) items.set(item.id, item);
    }
    if (!items.size) throw new Error('未找到可用的角色，已保留上次内容');
    return [...items.values()];
}

export async function roleSnapshot(now = Date.now()): Promise<SourceSnapshot> {
    return { items: roleCases((await import('./roleCatalog.json')).default), syncedAt: now };
}

export async function syncRoleSource(signal: AbortSignal): Promise<SourceSnapshot> {
    const response = await fetchWithTauriProxy(API, { signal, credentials: 'omit' });
    signal.throwIfAborted();
    if (!response.ok) throw new Error(`同步失败（HTTP ${response.status}），已保留上次内容`);
    const body = await response.text();
    signal.throwIfAborted();
    if (body.length > 12_000_000) throw new Error('角色库数据过大，已保留上次内容');
    return { items: roleCases(JSON.parse(body)), syncedAt: Date.now() };
}

export function roleReferenceOutput(item: InspirationCase): ScriptOutput {
    if (item.sourceId !== ROLE_SOURCE_ID || !item.referenceImage || !isInspirationCaseAllowed(item)) throw new Error('请选择有效的角色');
    return { id: item.id, category: '角色参考', title: `${item.title} · 三视图`, referenceImage: item.referenceImage.image, ratio: '16:9', text: item.prompt, prompt: item.prompt };
}
