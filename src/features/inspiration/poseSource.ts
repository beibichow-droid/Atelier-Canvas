import type { ScriptOutput } from '../scriptWriter/scriptWriterTransfer';
import { fetchWithTauriProxy } from '../../utils/tauriProxy';
import { sourceDataUrl, type InspirationCase, type InspirationSource, type SourceSnapshot } from './inspirationLibrary';
import { isInspirationCaseAllowed } from './inspirationSafety';

const BASE = 'https://ai-pose-gallery.anhao.app/';
const ANGLES = ['正面', '斜侧', '侧面', '俯视', '仰视'];

/** 单人绘画参考；保留上游编号，不把不同体系的同号姿势合并。 */
export function poseCases(data: unknown): InspirationCase[] {
    if (!Array.isArray(data)) throw new Error('姿势目录格式已变化，已保留上次内容');
    const groups = new Map<string, InspirationCase>();
    for (const row of data) {
        if (!row || typeof row !== 'object') continue;
        if (!['全身单人・标准系', '全身单人・性感系', '上半身单人'].includes(row.体系)) continue;
        if (typeof row.id !== 'string' || !/^(full_single|full_sexy|upper80v2)_P\d{3}_(front|diag|side|high|low)$/.test(row.id)
            || typeof row.姿势名称 !== 'string' || !row.姿势名称.trim() || typeof row.分类 !== 'string'
            || typeof row.姿势编号 !== 'string' || !ANGLES.includes(row.角度)
            || row.缩略图 !== `thumbs/${row.id}.jpg` || row.原图 !== `img/${row.id}.png`) continue;
        const group = row.id.replace(/_[^_]+$/, '');
        const item = groups.get(group) || {
            id: `ai-pose-gallery:${group}`, sourceId: 'ai-pose-gallery', title: `${row.姿势编号} · ${row.姿势名称}`,
            description: `${row.体系} · ${row.分类}。选择视角后，可将原图添加到画布作为姿势参考。`,
            prompt: `参考图片中的「${row.姿势名称}」，保持身体朝向、重心、四肢位置与构图，角色外观、服装和场景按你的创作设定调整。`,
            images: [], video: '', author: 'ギア（@giaaibusi） · 中文整理 Anhao', url: BASE,
            tags: [row.体系, row.分类, row.姿势编号], poseViews: [],
        } as InspirationCase;
        if (!isInspirationCaseAllowed(item) || item.poseViews!.some(view => view.id === row.id)) continue;
        item.poseViews!.push({ id: row.id, angle: row.角度, thumbnail: `${BASE}${row.缩略图}`, image: `${BASE}${row.原图}` });
        groups.set(group, item);
    }
    const items = [...groups.values()];
    if (!items.length) throw new Error('未找到可用的常规姿势参考，已保留上次内容');
    for (const item of items) {
        item.poseViews!.sort((a, b) => ANGLES.indexOf(a.angle) - ANGLES.indexOf(b.angle));
        item.images = item.poseViews!.map(view => view.thumbnail);
        item.tags.push(...item.poseViews!.map(view => view.angle));
    }
    return items;
}

export async function poseSnapshot(): Promise<SourceSnapshot> {
    return { items: poseCases((await import('./poseCatalog.json')).default), syncedAt: Date.now() };
}

export async function syncPoseSource(source: InspirationSource, signal: AbortSignal): Promise<SourceSnapshot> {
    const response = await fetchWithTauriProxy(sourceDataUrl(source), { signal, credentials: 'omit' });
    if (!response.ok) throw new Error(`同步失败（HTTP ${response.status}），已保留上次内容`);
    const text = await response.text();
    signal.throwIfAborted();
    if (text.length > 4_000_000) throw new Error('姿势目录过大，已保留上次内容');
    return { items: poseCases(JSON.parse(text)), syncedAt: Date.now() };
}

export function poseReferenceOutput(item: InspirationCase, index: number): ScriptOutput {
    const view = item.poseViews?.[index];
    if (!view || !isInspirationCaseAllowed(item)) throw new Error('请选择有效的姿势视角');
    const prompt = `${item.prompt}\n视角：${view.angle}`;
    return { id: view.id, category: '姿势参考', title: `${item.title} · ${view.angle}`, referenceImage: view.image, text: prompt, prompt };
}
