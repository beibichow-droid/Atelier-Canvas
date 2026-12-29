/**
 * 收缩态工具栏「+」溢出菜单项顺序
 * 本地：localStorage；资源缓存根目录：Toolbar overflow order.json
 */

import { STORAGE_KEYS } from '../config/nodeDefaults';

export const TOOLBAR_OVERFLOW_ORDER_CHANGED_EVENT = 'qiaodoumayi-toolbar-overflow-order-changed';

/** 工具节点类型；保留已迁入工具箱的旧节点，以继续从画布通用创建菜单排除。 */
export const TOOLBAR_OVERFLOW_NODE_TYPE_KEYS: readonly string[] = [
    'image-fusion',
    'rh-app',
    'rh-comfy',
    'video-timeline',
    'director-3d',
    'previs-stage',
    'smart-build',
    'gen-3d',
    'world-3d',
    'global-perspective',
    'image-tile',
    'jimeng-super-resolution',
    'image-wash',
    'image-upscale',
    'storyboard-node',
    'storyboard-chart-node',
    'motion-control',
    'virtual-try-on',
    'video-relight',
    'table-editor-node',
    'doodle-canvas',
    'video-input',
    'video-analyze',
    'shot-breakdown',
    'script-parse',
    'preview',
    'local-save',
] as const;

export const TOOLBAR_OVERFLOW_NODE_TYPES = new Set<string>(TOOLBAR_OVERFLOW_NODE_TYPE_KEYS);

/** 与 LeftToolbar overflowItems 默认顺序一致 */
export const TOOLBAR_OVERFLOW_ENTRIES: { key: string; label: string }[] = [
    { key: 'image-fusion', label: '多图融合' },
    { key: 'rh-app', label: 'RH 应用' },
    { key: 'rh-comfy', label: 'RH ComfyUI' },
    { key: 'video-timeline', label: '剪辑时间线' },
    { key: 'director-3d', label: '3D导演台' },
    { key: 'previs-stage', label: '预演片场' },
    { key: 'smart-build', label: '智能搭建' },
    { key: 'gen-3d', label: '3D' },
    { key: 'world-3d', label: '3D世界' },
    { key: 'global-perspective', label: '全局视角' },
    { key: 'jimeng-super-resolution', label: '智能超清' },
    { key: 'image-wash', label: '质感增强' },
    { key: 'image-upscale', label: '图像放大' },
    { key: 'storyboard-node', label: '分镜视表' },
    { key: 'storyboard-chart-node', label: '分镜图表' },
    { key: 'motion-control', label: '动作迁移' },
    { key: 'table-editor-node', label: '表格编辑' },
    { key: 'doodle-canvas', label: '涂鸦画板' },
    { key: 'video-input', label: '视频抽帧' },
    { key: 'video-analyze', label: '视频拆解' },
    { key: 'shot-breakdown', label: '逐帧拉片' },
    { key: 'script-parse', label: '脚本解析' },
    { key: 'preview', label: '预览与拼图' },
    { key: 'local-save', label: '指定保存' },
    { key: 'align', label: '节点对齐' },
    { key: 'characters', label: '角色库' },
    { key: 'kling-subjects', label: '可灵主体库' },
    { key: 'rh-app-library', label: 'RH AI 应用库' },
    { key: 'script-writer', label: '剧本创作' },
    { key: 'save', label: '导出项目' },
    { key: 'import', label: '导入工作流' },
    { key: 'skill-workflow', label: '从 Skill 生成工作流' },
];

export const DEFAULT_TOOLBAR_OVERFLOW_ORDER: readonly string[] = TOOLBAR_OVERFLOW_ENTRIES.map((e) => e.key);

const ALLOWED = new Set(DEFAULT_TOOLBAR_OVERFLOW_ORDER);

export interface ToolbarOverflowOrderFileV1 {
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

export function normalizeToolbarOverflowOrder(raw: string[] | null | undefined): string[] {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const key of raw ?? []) {
        if (ALLOWED.has(key) && !seen.has(key)) {
            seen.add(key);
            out.push(key);
        }
    }
    for (const key of DEFAULT_TOOLBAR_OVERFLOW_ORDER) {
        if (seen.has(key)) continue;
        const defaultIndex = DEFAULT_TOOLBAR_OVERFLOW_ORDER.indexOf(key);
        let insertAt = out.length;
        for (let i = defaultIndex + 1; i < DEFAULT_TOOLBAR_OVERFLOW_ORDER.length; i++) {
            const at = out.indexOf(DEFAULT_TOOLBAR_OVERFLOW_ORDER[i]);
            if (at !== -1) {
                insertAt = at;
                break;
            }
        }
        out.splice(insertAt, 0, key);
        seen.add(key);
    }
    return out;
}

export function applyToolbarOverflowOrder<T extends { key: string; show?: boolean }>(
    items: T[],
    order: string[],
): T[] {
    const visible = items.filter((item) => item.show !== false);
    const map = new Map(visible.map((item) => [item.key, item]));
    const out: T[] = [];
    const placed = new Set<string>();

    for (const key of normalizeToolbarOverflowOrder(order)) {
        const item = map.get(key);
        if (item) {
            out.push(item);
            placed.add(key);
        }
    }
    for (const key of DEFAULT_TOOLBAR_OVERFLOW_ORDER) {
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

export function loadToolbarOverflowOrderFromLocalStorage(): string[] {
    try {
        const raw = localStorage.getItem(STORAGE_KEYS.LEFT_TOOLBAR_OVERFLOW_ORDER);
        return normalizeToolbarOverflowOrder(parseStoredItemKeys(raw));
    } catch {
        return normalizeToolbarOverflowOrder([...DEFAULT_TOOLBAR_OVERFLOW_ORDER]);
    }
}

export async function loadToolbarOverflowOrderFromCacheDirectory(): Promise<string[] | null> {
    const { localCacheManager } = await import('../hooks/useCacheDirectory');
    const disk = await localCacheManager.loadToolbarOverflowOrder();
    if (!disk?.itemKeys?.length) return null;
    return normalizeToolbarOverflowOrder(disk.itemKeys);
}

export async function saveToolbarOverflowOrderToStorage(itemKeys: string[]): Promise<string[]> {
    const normalized = normalizeToolbarOverflowOrder(itemKeys);
    const payload: ToolbarOverflowOrderFileV1 = {
        version: 1,
        itemKeys: normalized,
        updatedAt: new Date().toISOString(),
    };
    try {
        localStorage.setItem(STORAGE_KEYS.LEFT_TOOLBAR_OVERFLOW_ORDER, JSON.stringify(payload, null, 0));
    } catch (e) {
        console.warn('[toolbarOverflowOrder] localStorage save failed', e);
    }
    const { localCacheManager } = await import('../hooks/useCacheDirectory');
    await localCacheManager.saveToolbarOverflowOrder(payload);
    window.dispatchEvent(
        new CustomEvent(TOOLBAR_OVERFLOW_ORDER_CHANGED_EVENT, { detail: { itemKeys: normalized } }),
    );
    return normalized;
}
