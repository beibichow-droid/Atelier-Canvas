/**
 * 节点顶栏「…工具」菜单项顺序
 * 本地：localStorage；资源缓存根目录：Node tools order.json
 */

import { STORAGE_KEYS } from '../config/nodeDefaults';

export const NODE_TOOLS_ORDER_CHANGED_EVENT = 'qiaodoumayi-node-tools-order-changed';

export const NODE_TOOL_ENTRIES: { key: string; label: string }[] = [
    { key: 'canvas', label: '创建画板节点' },
    { key: 'marker', label: '标记模式' },
    { key: 'highlight', label: '高亮显示' },
    { key: 'jimengInterpolation', label: '即梦 CLI 补帧' },
    { key: 'videoDepth', label: '深度提取（视频）' },
    { key: 'imageDepth', label: '深度提取' },
    { key: 'videoAspectCrop', label: '画幅裁切' },
    { key: 'videoTrim', label: '时长裁切' },
    { key: 'videoReverse', label: '时序倒置' },
    { key: 'videoExtractAudio', label: '提取音频' },
    { key: 'videoCompress', label: '视频压缩' },
    { key: 'videoToGif', label: '动图导出' },
    { key: 'eraser', label: '橡皮擦' },
    { key: 'annotation', label: '标注工具' },
    { key: 'smartEdit', label: '智能改图' },
    { key: 'relight', label: '重打光' },
    { key: 'portraitTexture', label: '人像质感调节' },
    { key: 'faceRetouch', label: '人像精修' },
    { key: 'moodAdjust', label: '情绪调节' },
    { key: 'colorAdjust', label: '调色编辑' },
    { key: 'lut', label: 'LUT 调色' },
    { key: 'panorama', label: '360 全景' },
    { key: 'gridSplit', label: '宫格切分' },
    { key: 'freeSplit', label: '自由裁切' },
    { key: 'layerSplit', label: '图层分解' },
    { key: 'expand', label: '智能扩图' },
    { key: 'imageCutout', label: '智能抠图' },
    { key: 'localMatting', label: 'Apple 抠图' },
    { key: 'jimengCutout', label: '即梦抠图' },
    { key: 'xianyiRembg', label: '智能抠图（鲜艺）' },
    { key: 'textEdit', label: '文字编辑' },
    { key: 'moveObject', label: '移动对象' },
    { key: 'imageInfoJson', label: '转成 JSON' },
    { key: 'quickSplit', label: '快速切分' },
    { key: 'rembg', label: '去除背景' },
];

export const DEFAULT_NODE_TOOLS_ORDER: readonly string[] = NODE_TOOL_ENTRIES.map((e) => e.key);

const ALLOWED = new Set(DEFAULT_NODE_TOOLS_ORDER);

export interface NodeToolsOrderFileV1 {
    version: 1;
    itemKeys: string[];
    updatedAt?: string;
}

function parseStoredItemKeys(raw: string | null): string[] | null {
    if (raw == null || raw === '') return null;
    try {
        const p = JSON.parse(raw) as unknown;
        if (Array.isArray(p) && p.every((x) => typeof x === 'string')) {
            return p as string[];
        }
        if (p && typeof p === 'object' && Array.isArray((p as { itemKeys?: unknown }).itemKeys)) {
            const arr = (p as { itemKeys: unknown[] }).itemKeys;
            if (arr.every((x) => typeof x === 'string')) {
                return arr as string[];
            }
        }
    } catch {
        /* ignore */
    }
    return null;
}

export function normalizeNodeToolsOrder(raw: string[] | null | undefined): string[] {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const key of raw ?? []) {
        if (ALLOWED.has(key) && !seen.has(key)) {
            seen.add(key);
            out.push(key);
        }
    }
    for (const key of DEFAULT_NODE_TOOLS_ORDER) {
        if (!seen.has(key)) {
            seen.add(key);
            out.push(key);
        }
    }
    return out;
}

export function applyNodeToolsOrder<T extends { key: string; show?: boolean }>(
    items: T[],
    order: string[],
): T[] {
    const visible = items.filter((item) => item.show !== false);
    const map = new Map(visible.map((item) => [item.key, item]));
    const out: T[] = [];
    const placed = new Set<string>();

    for (const key of normalizeNodeToolsOrder(order)) {
        const item = map.get(key);
        if (item) {
            out.push(item);
            placed.add(key);
        }
    }
    for (const key of DEFAULT_NODE_TOOLS_ORDER) {
        if (!placed.has(key) && map.has(key)) {
            out.push(map.get(key)!);
            placed.add(key);
        }
    }
    for (const item of visible) {
        if (!placed.has(item.key)) out.push(item);
    }
    return out;
}

export function loadNodeToolsOrderFromLocalStorage(): string[] {
    try {
        const raw = localStorage.getItem(STORAGE_KEYS.NODE_TOOLS_ORDER);
        return normalizeNodeToolsOrder(parseStoredItemKeys(raw));
    } catch {
        return normalizeNodeToolsOrder([...DEFAULT_NODE_TOOLS_ORDER]);
    }
}

export async function loadNodeToolsOrderFromCacheDirectory(): Promise<string[] | null> {
    const { localCacheManager } = await import('../hooks/useCacheDirectory');
    const disk = await localCacheManager.loadNodeToolsOrder();
    if (!disk?.itemKeys?.length) return null;
    return normalizeNodeToolsOrder(disk.itemKeys);
}

export async function saveNodeToolsOrderToStorage(itemKeys: string[]): Promise<string[]> {
    const normalized = normalizeNodeToolsOrder(itemKeys);
    const payload: NodeToolsOrderFileV1 = {
        version: 1,
        itemKeys: normalized,
        updatedAt: new Date().toISOString(),
    };
    try {
        localStorage.setItem(STORAGE_KEYS.NODE_TOOLS_ORDER, JSON.stringify(payload, null, 0));
    } catch (e) {
        console.warn('[nodeToolsOrder] localStorage save failed', e);
    }
    const { localCacheManager } = await import('../hooks/useCacheDirectory');
    await localCacheManager.saveNodeToolsOrder(payload);
    window.dispatchEvent(
        new CustomEvent(NODE_TOOLS_ORDER_CHANGED_EVENT, { detail: { itemKeys: normalized } }),
    );
    return normalized;
}
