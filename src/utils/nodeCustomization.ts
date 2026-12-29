/**
 * 画布空白处右键：简洁创建菜单的常用节点（可选类型、数量、顺序与完整菜单一致）
 * 本地：localStorage；资源缓存根目录：Node customization.json（无扩展名 `Node customization` 也尝试读取）
 */

import { STORAGE_KEYS } from '../config/nodeDefaults';

export const NODE_CUSTOMIZATION_CHANGED_EVENT = 'qiaodoumayi-node-customization-changed';

/** 资源缓存目录就绪（首次选择或 Tauri 路径恢复）后派发，用于从磁盘拉取 Node customization */
export const CACHE_DIRECTORY_READY_EVENT = 'qiaodoumayi-cache-directory-ready';

/** 与 CanvasContextMenu 中「创建主菜单」NODE_TYPES 顺序一致，且不含 hideInCreateMenu 项 */
export const CREATE_MENU_ENTRIES: { type: string; label: string }[] = [
    { type: 'input-image', label: '上传' },
    { type: 'text-node', label: '文本' },
    { type: 'gen-image', label: '绘画' },
    { type: 'gen-video', label: '视频' },
    { type: 'gen-3d', label: '3D' },
    { type: 'world-3d', label: '3D世界' },
    { type: 'gen-music', label: '音频' },
    { type: 'custom-agent', label: 'Agent' },
    { type: 'image-compare', label: '对比' },
    { type: 'inpaint-menu', label: '局部重绘' },
];

export const CREATE_MENU_TYPE_ORDER: readonly string[] = CREATE_MENU_ENTRIES.map((e) => e.type);

const ALLOWED = new Set(CREATE_MENU_TYPE_ORDER);

export const DEFAULT_COMMON_NODE_TYPE_IDS: readonly string[] = [
    'input-image',
    'text-node',
    'gen-image',
    'gen-video',
    'gen-music',
    'custom-agent',
] as const;

export const MIN_COMPACT_NODE_COUNT = 3;

export interface NodeCustomizationFileV1 {
    version: 1;
    commonNodeTypeIds: string[];
    updatedAt?: string;
}

function parseStoredCommonIds(raw: string | null): string[] | null {
    if (raw == null || raw === '') return null;
    try {
        const p = JSON.parse(raw) as unknown;
        if (Array.isArray(p) && p.every((x) => typeof x === 'string')) {
            return p as string[];
        }
        if (p && typeof p === 'object' && Array.isArray((p as { commonNodeTypeIds?: unknown }).commonNodeTypeIds)) {
            const arr = (p as { commonNodeTypeIds: unknown[] }).commonNodeTypeIds;
            if (arr.every((x) => typeof x === 'string')) {
                return arr as string[];
            }
        }
    } catch {
        /* ignore */
    }
    return null;
}

/**
 * 去重、过滤非法项；若少于最小数量，按全菜单顺序补齐到最小数量；总长度不超过全部创建项数量（隐式上界）
 */
export function normalizeCommonNodeTypes(raw: string[] | null | undefined): string[] {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const id of raw ?? []) {
        const mapped = id === 'gen-speech' ? 'gen-music' : id;
        if (ALLOWED.has(mapped) && !seen.has(mapped)) {
            seen.add(mapped);
            out.push(mapped);
        }
    }
    if (out.length < MIN_COMPACT_NODE_COUNT) {
        for (const id of CREATE_MENU_TYPE_ORDER) {
            if (out.length >= MIN_COMPACT_NODE_COUNT) break;
            if (!seen.has(id)) {
                seen.add(id);
                out.push(id);
            }
        }
    }
    return out;
}

export function loadCommonNodeTypesFromLocalStorage(): string[] {
    try {
        const raw = localStorage.getItem(STORAGE_KEYS.CANVAS_NODE_CUSTOMIZATION);
        const parsed = parseStoredCommonIds(raw);
        return normalizeCommonNodeTypes(parsed);
    } catch {
        return normalizeCommonNodeTypes([...DEFAULT_COMMON_NODE_TYPE_IDS]);
    }
}

export async function loadCommonNodeTypesFromCacheDirectory(): Promise<string[] | null> {
    const { localCacheManager } = await import('../hooks/useCacheDirectory');
    const disk = await localCacheManager.loadNodeCustomization();
    if (!disk?.commonNodeTypeIds?.length) return null;
    return normalizeCommonNodeTypes(disk.commonNodeTypeIds);
}

export async function saveCommonNodeTypesToStorage(commonNodeTypeIds: string[]): Promise<string[]> {
    const normalized = normalizeCommonNodeTypes(commonNodeTypeIds);
    const payload: NodeCustomizationFileV1 = {
        version: 1,
        commonNodeTypeIds: normalized,
        updatedAt: new Date().toISOString(),
    };
    try {
        localStorage.setItem(STORAGE_KEYS.CANVAS_NODE_CUSTOMIZATION, JSON.stringify(payload, null, 0));
    } catch (e) {
        console.warn('[nodeCustomization] localStorage save failed', e);
    }
    const { localCacheManager } = await import('../hooks/useCacheDirectory');
    await localCacheManager.saveNodeCustomization(payload);
    window.dispatchEvent(
        new CustomEvent(NODE_CUSTOMIZATION_CHANGED_EVENT, { detail: { commonNodeTypeIds: normalized } })
    );
    return normalized;
}
