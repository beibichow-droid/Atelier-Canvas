import { useCallback, useEffect, useMemo, useState } from 'react';
import type { MaterialLibraryAsset, MaterialLibraryFolder } from '../config/materialLibrary';
import type { AiRoleAssetType, AiRoleExternalSource, AiRoleLibraryAssetRef, AiRoleLibraryItem } from '../types';
import { contentStore } from '../utils/contentStore';
import { generateId } from '../utils/helpers';
import { loadAiRoleLibraryData, saveAiRoleLibrary } from './useCacheDirectory';

export type AiRoleCategoryNode = {
    id: string;
    name: string;
    children?: AiRoleCategoryNode[];
};

export type AiRoleFilterOptionGroup = {
    key: string;
    values: string[];
};

type AiRoleLibraryConfig = {
    categories?: AiRoleCategoryNode[];
    filterOptions?: AiRoleFilterOptionGroup[];
    collapsedCategoryIds?: string[];
};

/** 素材库刷新后资源库已按磁盘校正，通知全屏资源库重载缩略图 */
export const AI_ROLE_LIBRARY_SYNCED_FROM_MATERIAL_EVENT = 'ai-role-library-synced-from-material';

export type MaterialLibraryForAiRoles = {
    rootPath: string | null;
    tree: MaterialLibraryFolder | null;
    allFolders: MaterialLibraryFolder[];
    importImageFiles: (targetFolderPath: string) => Promise<MaterialLibraryAsset[]>;
    getPreviewUrl: (asset: MaterialLibraryAsset) => Promise<string | null>;
    writeBlobToFolder: (targetFolderPath: string, fileName: string, blob: Blob) => Promise<string>;
    /** 资源库改「资源名称」时同步重命名磁盘素材文件 */
    renameAsset?: (assetPath: string, parentPath: string, nextName: string) => Promise<string>;
};

const ROLE_FOLDER_NAMES = ['AI角色', '角色', 'character', 'Character'] as const;

export const DEFAULT_CATEGORIES: AiRoleCategoryNode[] = [
    {
        id: 'all-roles',
        name: '全部角色',
        children: [
            {
                id: 'ancient',
                name: '古代历史',
                children: [
                    { id: 'ancient-a', name: '宫廷朝堂' },
                    { id: 'ancient-b', name: '战乱江湖' },
                ],
            },
            {
                id: 'modern-era',
                name: '近代历史',
                children: [
                    { id: 'modern-a', name: '民国都市' },
                    { id: 'modern-b', name: '革命战争' },
                ],
            },
            {
                id: 'contemporary',
                name: '当代现实',
                children: [
                    { id: 'cont-a', name: '都市生活' },
                    { id: 'cont-b', name: '职场' },
                    { id: 'cont-c', name: '校园青春' },
                ],
            },
            {
                id: 'scifi',
                name: '科幻未来',
                children: [
                    { id: 'sci-a', name: '星际航行' },
                    { id: 'sci-b', name: '赛博都市' },
                ],
            },
            {
                id: 'fantasy',
                name: '架空幻想',
                children: [
                    { id: 'fan-a', name: '玄幻修真' },
                    { id: 'fan-b', name: '西幻史诗' },
                ],
            },
        ],
    },
];

export const DEFAULT_FILTER_OPTIONS: AiRoleFilterOptionGroup[] = [
    { key: '大类', values: ['人物', '动物', '物品', '场景'] },
    { key: '时代', values: ['古代', '近代', '现代', '未来', '架空'] },
    { key: '性别', values: ['男', '女', '中性'] },
    { key: '年龄段', values: ['儿童', '少年', '青年', '中年', '老年'] },
    { key: '物种', values: ['人类', '猫科', '犬科', '鸟类', '幻想生物', '其他'] },
    { key: '体格', values: ['纤瘦', '匀称', '健壮', '魁梧'] },
    { key: '肤色', values: ['白皙', '自然', '小麦', '古铜', '深色'] },
    { key: '发色', values: ['黑', '棕', '金', '红', '银白', '染彩'] },
    { key: '身高', values: ['矮', '中等', '高', '特高'] },
    { key: '发长', values: ['寸发/光头', '短发', '及肩', '长发'] },
    { key: '气质', values: ['冷峻', '温和', '活泼', '忧郁', '威严', '亲和'] },
];

function leafPathsFrom(node: AiRoleCategoryNode): string[][] {
    if (!node.children?.length) return [[node.name]];
    return node.children.flatMap((c) => leafPathsFrom(c).map((tail) => [node.name, ...tail]));
}

/** 详情「分类」下拉与列表副标题用的叶子路径 */
export function getCategoryLeaves(categories: AiRoleCategoryNode[]): string[][] {
    if (!categories.length) return [];
    const root = categories[0];
    if (root.name === '全部角色' && root.children?.length) {
        return root.children.flatMap((era) => leafPathsFrom(era));
    }
    return categories.flatMap((n) => leafPathsFrom(n));
}

function cloneCategoryTree(nodes: AiRoleCategoryNode[]): AiRoleCategoryNode[] {
    return nodes.map((n) => ({
        ...n,
        children: n.children ? cloneCategoryTree(n.children) : undefined,
    }));
}

function findCategoryChain(roots: AiRoleCategoryNode[], id: string): AiRoleCategoryNode[] | null {
    for (const r of roots) {
        if (r.id === id) return [r];
        if (r.children) {
            const sub = findCategoryChain(r.children, id);
            if (sub) return [r, ...sub];
        }
    }
    return null;
}

function renameCategoryInTree(roots: AiRoleCategoryNode[], id: string, newName: string): AiRoleCategoryNode[] {
    return roots.map((n) => {
        if (n.id === id) return { ...n, name: newName };
        if (n.children) return { ...n, children: renameCategoryInTree(n.children, id, newName) };
        return n;
    });
}

function addCategoryChildInTree(
    roots: AiRoleCategoryNode[],
    parentId: string,
    child: AiRoleCategoryNode
): AiRoleCategoryNode[] | null {
    for (let i = 0; i < roots.length; i++) {
        const n = roots[i];
        if (n.id === parentId) {
            const children = [...(n.children || []), child];
            return roots.map((x, j) => (j === i ? { ...x, children } : x));
        }
        if (n.children) {
            const nextChildren = addCategoryChildInTree(n.children, parentId, child);
            if (nextChildren) return roots.map((x, j) => (j === i ? { ...x, children: nextChildren } : x));
        }
    }
    return null;
}

function collectSubtreeIds(node: AiRoleCategoryNode): string[] {
    const ids = [node.id];
    if (node.children?.length) {
        for (const c of node.children) ids.push(...collectSubtreeIds(c));
    }
    return ids;
}

/** 从树中移除指定 id 的节点（禁止删除「全部角色」根）。 */
function removeCategoryDeep(nodes: AiRoleCategoryNode[], id: string): { tree: AiRoleCategoryNode[]; removed: boolean } {
    const idx = nodes.findIndex((n) => n.id === id);
    if (idx >= 0) {
        const hit = nodes[idx];
        if (hit.id === 'all-roles' || hit.name === '全部角色') return { tree: nodes, removed: false };
        return { tree: nodes.filter((_, j) => j !== idx), removed: true };
    }
    let removed = false;
    const tree = nodes.map((n) => {
        if (!n.children?.length) return n;
        const sub = removeCategoryDeep(n.children, id);
        if (sub.removed) {
            removed = true;
            return { ...n, children: sub.tree.length ? sub.tree : undefined };
        }
        return n;
    });
    return { tree, removed };
}

function migrateRolesOnCategoryDelete(
    roles: AiRoleLibraryItem[],
    deletedPathFromRoot: string[],
    defaultLeaf: string[]
): AiRoleLibraryItem[] {
    if (!deletedPathFromRoot.length) return roles;
    return roles.map((r) => {
        const cp = r.categoryPath;
        if (cp.length < deletedPathFromRoot.length) return r;
        const prefixOk = deletedPathFromRoot.every((seg, i) => cp[i] === seg);
        if (!prefixOk) return r;
        return { ...r, categoryPath: [...defaultLeaf], updatedAt: Date.now() };
    });
}

function migrateRolesCategoryRename(
    roles: AiRoleLibraryItem[],
    pathToNode: string[],
    newName: string
): AiRoleLibraryItem[] {
    if (!pathToNode.length) return roles;
    const idx = pathToNode.length - 1;
    const old = pathToNode[idx];
    const prefix = pathToNode.slice(0, idx);
    return roles.map((r) => {
        if (r.categoryPath.length <= idx) return r;
        if (!prefix.every((p, i) => r.categoryPath[i] === p)) return r;
        if (r.categoryPath[idx] !== old) return r;
        const cp = [...r.categoryPath];
        cp[idx] = newName;
        return { ...r, categoryPath: cp, updatedAt: Date.now() };
    });
}

function isRecord(x: unknown): x is Record<string, unknown> {
    return x !== null && typeof x === 'object' && !Array.isArray(x);
}

function normalizeAssetType(x: unknown): AiRoleAssetType {
    const s = typeof x === 'string' ? x : '';
    const ok: AiRoleAssetType[] = ['main', 'front', 'side', 'back', 'expression', 'detail', 'other'];
    return ok.includes(s as AiRoleAssetType) ? (s as AiRoleAssetType) : 'other';
}

function normalizeRoles(input: unknown): AiRoleLibraryItem[] {
    if (!Array.isArray(input)) return [];
    const out: AiRoleLibraryItem[] = [];
    for (const raw of input) {
        if (!isRecord(raw)) continue;
        const id = typeof raw.id === 'string' && raw.id ? raw.id : generateId();
        const name = typeof raw.name === 'string' ? raw.name : '未命名';
        const categoryPath = Array.isArray(raw.categoryPath)
            ? raw.categoryPath.filter((x): x is string => typeof x === 'string')
            : [];
        const tags = Array.isArray(raw.tags) ? raw.tags.filter((x): x is string => typeof x === 'string') : [];
        const attributes = isRecord(raw.attributes)
            ? Object.fromEntries(
                  Object.entries(raw.attributes).filter(([, v]) => typeof v === 'string') as [string, string][]
              )
            : {};
        const assets: AiRoleLibraryAssetRef[] = [];
        if (Array.isArray(raw.assets)) {
            for (const a of raw.assets) {
                if (!isRecord(a)) continue;
                const path = typeof a.path === 'string' ? a.path : '';
                if (!path || a.kind !== 'image') continue;
                assets.push({
                    id: typeof a.id === 'string' && a.id ? a.id : generateId(),
                    name: typeof a.name === 'string' ? a.name : path.split(/[/\\]/).pop() || 'image',
                    path,
                    kind: 'image',
                    roleAssetType: normalizeAssetType(a.roleAssetType),
                    label: typeof a.label === 'string' ? a.label : undefined,
                });
            }
        }
        const now = Date.now();
        const createdAt = typeof raw.createdAt === 'number' && Number.isFinite(raw.createdAt) ? raw.createdAt : now;
        const updatedAt = typeof raw.updatedAt === 'number' && Number.isFinite(raw.updatedAt) ? raw.updatedAt : now;
        out.push({
            id,
            name,
            categoryPath,
            tags,
            attributes,
            description: typeof raw.description === 'string' ? raw.description : undefined,
            demeanorPrompt: typeof raw.demeanorPrompt === 'string' ? raw.demeanorPrompt : undefined,
            costumePrompt: typeof raw.costumePrompt === 'string' ? raw.costumePrompt : undefined,
            assets,
            createdAt,
            updatedAt,
        });
    }
    return out;
}

function categoriesValid(c: unknown): c is AiRoleCategoryNode[] {
    if (!Array.isArray(c) || c.length === 0) return false;
    const walk = (n: unknown): boolean => {
        if (!isRecord(n)) return false;
        if (typeof n.id !== 'string' || typeof n.name !== 'string') return false;
        if (n.children !== undefined) {
            if (!Array.isArray(n.children)) return false;
            return n.children.every(walk);
        }
        return true;
    };
    return c.every(walk);
}

function normalizeCategories(c: unknown): AiRoleCategoryNode[] {
    if (!categoriesValid(c)) return DEFAULT_CATEGORIES;
    return c as AiRoleCategoryNode[];
}

function normalizeFilterOptions(input: unknown): AiRoleFilterOptionGroup[] {
    const byKey = new Map<string, Set<string>>();
    for (const g of DEFAULT_FILTER_OPTIONS) {
        byKey.set(g.key, new Set(g.values));
    }
    if (Array.isArray(input)) {
        for (const g of input) {
            if (!isRecord(g) || typeof g.key !== 'string' || !g.key) continue;
            const values = Array.isArray(g.values) ? g.values.filter((x): x is string => typeof x === 'string') : [];
            /** 持久化里的分组整表替换该 key 的选项（支持删除筛选项；未出现在 input 的 key 仍用默认集） */
            byKey.set(g.key, new Set(values));
        }
    }
    return Array.from(byKey.entries()).map(([key, set]) => ({ key, values: Array.from(set) }));
}

function normalizeCollapsedIds(input: unknown): string[] {
    if (!Array.isArray(input)) return [];
    return input.filter((x): x is string => typeof x === 'string');
}

function parseDisk(raw: unknown): { roles: AiRoleLibraryItem[]; config: AiRoleLibraryConfig } {
    if (raw == null) return { roles: [], config: {} };
    if (Array.isArray(raw)) {
        return { roles: normalizeRoles(raw), config: {} };
    }
    if (!isRecord(raw)) return { roles: [], config: {} };
    const roles = normalizeRoles(raw.roles);
    const cfg = isRecord(raw.config) ? raw.config : {};
    const config: AiRoleLibraryConfig = {
        categories: cfg.categories !== undefined ? normalizeCategories(cfg.categories) : undefined,
        filterOptions: cfg.filterOptions !== undefined ? normalizeFilterOptions(cfg.filterOptions) : undefined,
        collapsedCategoryIds:
            cfg.collapsedCategoryIds !== undefined ? normalizeCollapsedIds(cfg.collapsedCategoryIds) : undefined,
    };
    return { roles, config };
}

export function flattenImageAssets(tree: MaterialLibraryFolder | null): MaterialLibraryAsset[] {
    if (!tree) return [];
    const acc: MaterialLibraryAsset[] = [];
    const walk = (f: MaterialLibraryFolder) => {
        for (const a of f.assets) {
            if (a.kind === 'image') acc.push(a);
        }
        for (const c of f.children) walk(c);
    };
    walk(tree);
    return acc;
}

export function findRoleImportFolder(allFolders: MaterialLibraryFolder[]): MaterialLibraryFolder | null {
    for (const name of ROLE_FOLDER_NAMES) {
        const hit = allFolders.find((f) => f.name === name);
        if (hit) return hit;
    }
    return null;
}

function toMaterialAsset(ref: AiRoleLibraryAssetRef): MaterialLibraryAsset {
    return { id: ref.id, name: ref.name, path: ref.path, kind: 'image' };
}

export function getMainAsset(role: AiRoleLibraryItem): AiRoleLibraryAssetRef | undefined {
    const main = role.assets.find((a) => a.roleAssetType === 'main');
    if (main) return main;
    return role.assets[0];
}

/** 从素材绝对路径取所在文件夹（Windows / Tauri） */
function getMaterialAssetParentPath(assetPath: string): string {
    const m = assetPath.match(/^(.*)[/\\][^/\\]+$/);
    return m ? m[1] : assetPath;
}

/** 资源名称 → 磁盘文件名（保留原扩展名） */
function normalizeMaterialPathKey(p: string): string {
    return String(p || '').replace(/\\/g, '/').toLowerCase();
}

function roleDisplayNameFromFileName(fileName: string): string {
    const base = String(fileName || '').replace(/\.[^/.]+$/, '').trim();
    return base || String(fileName || '').trim();
}

/** 用当前素材库扫描结果构建 path → 磁盘素材 索引 */
export function buildMaterialImagePathMap(allFolders: MaterialLibraryFolder[]): Map<string, MaterialLibraryAsset> {
    const map = new Map<string, MaterialLibraryAsset>();
    for (const folder of allFolders) {
        for (const a of folder.assets) {
            if (a.kind === 'image' && a.path) {
                map.set(normalizeMaterialPathKey(a.path), a);
            }
        }
    }
    return map;
}

/**
 * 以磁盘为准校正资源库：剔除失效路径、同步文件名，资源名称跟随主图文件名（无扩展名）。
 */
export function reconcileRolesWithMaterialLibrary(
    roles: AiRoleLibraryItem[],
    pathMap: Map<string, MaterialLibraryAsset>
): { roles: AiRoleLibraryItem[]; changed: boolean } {
    let changed = false;
    const nextRoles = roles.map((role) => {
        const nextAssets: AiRoleLibraryAssetRef[] = [];

        for (const a of role.assets) {
            const disk = pathMap.get(normalizeMaterialPathKey(a.path));
            if (!disk) {
                changed = true;
                continue;
            }
            const idWasPath =
                a.id === a.path || normalizeMaterialPathKey(a.id) === normalizeMaterialPathKey(a.path);
            const refreshed: AiRoleLibraryAssetRef = {
                ...a,
                path: disk.path,
                name: disk.name,
                id: idWasPath ? disk.path : a.id,
            };
            if (
                refreshed.path !== a.path ||
                refreshed.name !== a.name ||
                refreshed.id !== a.id
            ) {
                changed = true;
            }
            nextAssets.push(refreshed);
        }

        const main = nextAssets.find((x) => x.roleAssetType === 'main') || nextAssets[0];
        const nextName = main ? roleDisplayNameFromFileName(main.name) : role.name.trim();
        const nameChanged = Boolean(main && nextName && nextName !== role.name.trim());
        const assetsChanged = nextAssets.length !== role.assets.length;

        if (nameChanged || assetsChanged) {
            changed = true;
            return {
                ...role,
                name: nextName || role.name,
                assets: nextAssets,
                updatedAt: Date.now(),
            };
        }

        if (nextAssets.some((na, i) => na.path !== role.assets[i]?.path || na.name !== role.assets[i]?.name)) {
            changed = true;
            return { ...role, assets: nextAssets, updatedAt: Date.now() };
        }

        return role;
    });

    return { roles: nextRoles, changed };
}

function buildMaterialFileNameFromRoleName(roleName: string, currentFileName: string): string {
    const trimmed = roleName.trim();
    if (!trimmed) return currentFileName;
    const hasExt = /\.[^./\\]+$/.test(trimmed);
    const ext = currentFileName.match(/(\.[^./\\]+)$/)?.[1] || '';
    return hasExt ? trimmed : ext ? `${trimmed}${ext}` : trimmed;
}

function extFromMime(blob: Blob): string {
    const t = (blob.type || '').toLowerCase();
    if (t.includes('png')) return 'png';
    if (t.includes('jpeg') || t.includes('jpg')) return 'jpg';
    if (t.includes('webp')) return 'webp';
    if (t.includes('gif')) return 'gif';
    return 'png';
}

function fileNameFromUrl(url: string, i: number): string {
    try {
        const u = new URL(url);
        const last = u.pathname.split('/').pop() || '';
        if (last && /\.[a-z0-9]+$/i.test(last)) return last.slice(0, 120);
    } catch {
        /* ignore */
    }
    return `image-${i}.png`;
}

async function fetchImageBlobForExternalSource(source: AiRoleExternalSource): Promise<Blob | null> {
    const url = (source.url || '').trim();
    if (!url || url.toLowerCase().startsWith('asset://')) return null;

    const acceptImageBlob = (b: Blob) =>
        b.type.startsWith('image/') || (!b.type && b.size > 0);

    if (source.sourceAssetId) {
        const { assetStore } = await import('../utils/assetStore');
        await assetStore.init();
        try {
            const b = await assetStore.getAssetBlob(source.sourceAssetId);
            if (b && acceptImageBlob(b)) return b;
        } catch {
            /* ignore */
        }
    }

    if (url.startsWith('content_ref:')) {
        try {
            await contentStore.init();
            const contentId = contentStore.extractId(url);
            let resolved = await contentStore.get(contentId);
            if (!resolved) {
                await new Promise((r) => setTimeout(r, 200));
                resolved = await contentStore.get(contentId);
            }
            if (!resolved) return null;
            const res = await fetch(resolved);
            if (!res.ok) return null;
            const blob = await res.blob();
            if (blob.type.startsWith('image/') || acceptImageBlob(blob)) return blob;
        } catch {
            return null;
        }
        return null;
    }

    try {
        const res = await fetch(url);
        if (!res.ok) return null;
        const blob = await res.blob();
        if (blob.type.startsWith('image/') || url.startsWith('blob:') || url.startsWith('data:image')) return blob;
        if (acceptImageBlob(blob)) return blob;
    } catch {
        return null;
    }
    return null;
}

export function useAiRoleLibrary(
    materialLibrary: MaterialLibraryForAiRoles,
    options?: { enabled?: boolean },
) {
    const enabled = options?.enabled !== false;
    const [roles, setRoles] = useState<AiRoleLibraryItem[]>([]);
    const [categories, setCategories] = useState<AiRoleCategoryNode[]>(DEFAULT_CATEGORIES);
    const [filterOptions, setFilterOptions] = useState<AiRoleFilterOptionGroup[]>(DEFAULT_FILTER_OPTIONS);
    const [collapsedCategoryIds, setCollapsedCategoryIds] = useState<string[]>([]);
    const [loading, setLoading] = useState(false);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const imageAssets = useMemo(() => flattenImageAssets(materialLibrary.tree), [materialLibrary.tree]);

    const importFolder = useMemo(() => findRoleImportFolder(materialLibrary.allFolders), [materialLibrary.allFolders]);

    const persist = useCallback(
        async (nextRoles: AiRoleLibraryItem[], nextConfig?: Partial<AiRoleLibraryConfig>) => {
            setSaving(true);
            try {
                const mergedConfig: AiRoleLibraryConfig = {
                    categories: nextConfig?.categories ?? categories,
                    filterOptions: nextConfig?.filterOptions ?? filterOptions,
                    collapsedCategoryIds: nextConfig?.collapsedCategoryIds ?? collapsedCategoryIds,
                };
                const payload = {
                    version: 1,
                    roles: nextRoles,
                    config: mergedConfig,
                    updatedAt: new Date().toISOString(),
                };
                const ok = await saveAiRoleLibrary(JSON.stringify(payload, null, 2));
                if (!ok) setError('未选择资源缓存目录或保存失败');
                else setError(null);
            } catch (e) {
                setError(e instanceof Error ? e.message : '保存失败');
            } finally {
                setSaving(false);
            }
        },
        [categories, filterOptions, collapsedCategoryIds]
    );

    const refresh = useCallback(async () => {
        setLoading(true);
        setError(null);
        try {
            const raw = await loadAiRoleLibraryData();
            const { roles: r, config } = parseDisk(raw);
            setRoles(normalizeRoles(r));
            setCategories(normalizeCategories(config.categories));
            setFilterOptions(normalizeFilterOptions(config.filterOptions));
            setCollapsedCategoryIds(normalizeCollapsedIds(config.collapsedCategoryIds));
        } catch (e) {
            setError(e instanceof Error ? e.message : '加载失败');
        } finally {
            setLoading(false);
        }
    }, []);

    /** 素材库扫描完成后：同步资源名称/路径，并写回 ai_role_library.json */
    const syncFromMaterialLibrary = useCallback(
        async (foldersFromScan?: MaterialLibraryFolder[]): Promise<boolean> => {
            const folders = foldersFromScan ?? materialLibrary.allFolders;
            const pathMap = buildMaterialImagePathMap(folders);
            const { roles: next, changed } = reconcileRolesWithMaterialLibrary(roles, pathMap);
            if (changed) {
                setRoles(next);
                await persist(next);
            }
            if (typeof window !== 'undefined') {
                window.dispatchEvent(new Event(AI_ROLE_LIBRARY_SYNCED_FROM_MATERIAL_EVENT));
            }
            return changed;
        },
        [materialLibrary.allFolders, persist, roles]
    );

    useEffect(() => {
        if (!enabled) return;
        void refresh();
    }, [enabled, refresh]);

    const replaceRoles = useCallback(
        (updater: (prev: AiRoleLibraryItem[]) => AiRoleLibraryItem[]) => {
            setRoles((prev) => {
                const next = updater(prev);
                void persist(next);
                return next;
            });
        },
        [persist]
    );

    const buildRoleFromAssets = useCallback((assets: MaterialLibraryAsset[], baseName?: string): AiRoleLibraryItem => {
        const now = Date.now();
        const refs: AiRoleLibraryAssetRef[] = assets.map((a, i) => ({
            id: a.id || generateId(),
            name: a.name,
            path: a.path,
            kind: 'image' as const,
            roleAssetType: (i === 0 ? 'main' : 'other') as AiRoleAssetType,
        }));
        const leaf = getDefaultCategoryLeaf(categories);
        return {
            id: generateId(),
            name: baseName || assets[0]?.name.replace(/\.[^/.]+$/, '') || '新资源',
            categoryPath: leaf,
            tags: [],
            attributes: {},
            assets: refs,
            createdAt: now,
            updatedAt: now,
        };
    }, [categories]);

    const createRoleFromImportedImages = useCallback(async () => {
        const folder = importFolder;
        if (!folder) {
            throw new Error('请先在素材库根下创建「AI角色」「角色」或 character 文件夹，并选择素材库目录');
        }
        const imported = await materialLibrary.importImageFiles(folder.path);
        if (!imported.length) return;
        const role = buildRoleFromAssets(imported);
        replaceRoles((prev) => [...prev, role]);
    }, [importFolder, materialLibrary, buildRoleFromAssets, replaceRoles]);

    const createRoleFromExistingAssets = useCallback(
        (assets: MaterialLibraryAsset[]) => {
            const imgs = assets.filter((a) => a.kind === 'image' && a.path);
            if (!imgs.length) return;
            const role = buildRoleFromAssets(imgs);
            replaceRoles((prev) => [...prev, role]);
        },
        [buildRoleFromAssets, replaceRoles]
    );

    const createRoleFromExternalSources = useCallback(
        async (sources: AiRoleExternalSource[]) => {
            const folder = importFolder;
            if (!folder) {
                throw new Error('请先在素材库根下创建「AI角色」「角色」或 character 文件夹');
            }
            const refs: AiRoleLibraryAssetRef[] = [];
            let i = 0;
            for (const s of sources) {
                const blob = await fetchImageBlobForExternalSource(s);
                if (!blob) continue;
                const ext = extFromMime(blob);
                const base = (s.label || fileNameFromUrl(s.url, i)).replace(/[\\/:*?"<>|]/g, '_').slice(0, 80) || `img-${i}`;
                const path = await materialLibrary.writeBlobToFolder(folder.path, `${base}-${Date.now()}.${ext}`, blob);
                refs.push({
                    id: generateId(),
                    name: `${base}.${ext}`,
                    path,
                    kind: 'image',
                    roleAssetType: i === 0 ? 'main' : 'other',
                });
                i += 1;
            }
            if (!refs.length) return;
            const now = Date.now();
            const leaf = getDefaultCategoryLeaf(categories);
            const role: AiRoleLibraryItem = {
                id: generateId(),
                name: refs[0]?.name.replace(/\.[^/.]+$/, '') || '新资源',
                categoryPath: leaf,
                tags: [],
                attributes: {},
                assets: refs,
                createdAt: now,
                updatedAt: now,
            };
            replaceRoles((prev) => [...prev, role]);
        },
        [importFolder, materialLibrary, categories, replaceRoles]
    );

    const updateRole = useCallback(
        async (id: string, patch: Partial<AiRoleLibraryItem>) => {
            let nextPatch: Partial<AiRoleLibraryItem> = { ...patch };
            let nextAssets = patch.assets;

            const prev = roles.find((r) => r.id === id);
            const trimmedName = patch.name?.trim();
            if (
                prev &&
                trimmedName &&
                trimmedName !== prev.name.trim() &&
                materialLibrary.renameAsset
            ) {
                const baseAssets = patch.assets ?? prev.assets;
                const main = getMainAsset({ ...prev, assets: baseAssets });
                if (main?.path) {
                    const finalName = buildMaterialFileNameFromRoleName(trimmedName, main.name);
                    if (finalName !== main.name) {
                        const parentPath = getMaterialAssetParentPath(main.path);
                        const newPath = await materialLibrary.renameAsset(main.path, parentPath, finalName);
                        nextAssets = baseAssets.map((a) => {
                            if (a.path !== main.path) return a;
                            const idWasPath =
                                a.id === main.path ||
                                a.id.replace(/\\/g, '/').toLowerCase() === main.path.replace(/\\/g, '/').toLowerCase();
                            return {
                                ...a,
                                path: newPath,
                                name: finalName,
                                id: idWasPath ? newPath : a.id,
                            };
                        });
                        nextPatch = { ...nextPatch, assets: nextAssets, name: trimmedName };
                    }
                }
            }

            replaceRoles((prevList) =>
                prevList.map((r) =>
                    r.id === id
                        ? {
                              ...r,
                              ...nextPatch,
                              assets: nextAssets ?? r.assets,
                              updatedAt: Date.now(),
                          }
                        : r
                )
            );
        },
        [materialLibrary, replaceRoles, roles]
    );

    const deleteRole = useCallback(
        (id: string) => {
            replaceRoles((prev) => prev.filter((r) => r.id !== id));
        },
        [replaceRoles]
    );

    const getAssetPreviewUrl = useCallback(
        (ref: AiRoleLibraryAssetRef) => materialLibrary.getPreviewUrl(toMaterialAsset(ref)),
        [materialLibrary]
    );

    const updateCategories = useCallback(
        (next: AiRoleCategoryNode[]) => {
            const norm = normalizeCategories(next);
            setCategories(norm);
            setRoles((r) => {
                void persist(r, { categories: norm });
                return r;
            });
        },
        [persist]
    );

    const updateFilterOptions = useCallback(
        (next: AiRoleFilterOptionGroup[]) => {
            const norm = normalizeFilterOptions(next);
            setFilterOptions(norm);
            setRoles((r) => {
                void persist(r, { filterOptions: norm });
                return r;
            });
        },
        [persist]
    );

    const updateCollapsedCategoryIds = useCallback(
        (next: string[]) => {
            setCollapsedCategoryIds(next);
            setRoles((r) => {
                void persist(r, { collapsedCategoryIds: next });
                return r;
            });
        },
        [persist]
    );

    const renameCategoryById = useCallback(
        (id: string, newName: string) => {
            const trimmed = newName.trim();
            if (!trimmed) return;
            const chain = findCategoryChain(categories, id);
            if (!chain?.length) return;
            const pathSeg = chain.map((n) => n.name).filter((n) => n !== '全部角色');
            const oldName = chain[chain.length - 1].name;
            if (trimmed === oldName) return;
            const nextTree = renameCategoryInTree(cloneCategoryTree(categories), id, trimmed);
            const nextPath = [...pathSeg.slice(0, -1), trimmed];
            const nextRoles = migrateRolesCategoryRename(roles, pathSeg, trimmed);
            setCategories(nextTree);
            setRoles(nextRoles);
            void persist(nextRoles, { categories: nextTree });
        },
        [categories, roles, persist]
    );

    const addCategoryChildById = useCallback(
        (parentId: string, childName: string) => {
            const trimmed = childName.trim();
            if (!trimmed) return;
            const child: AiRoleCategoryNode = { id: generateId(), name: trimmed };
            const nextTree = addCategoryChildInTree(cloneCategoryTree(categories), parentId, child);
            if (!nextTree) return;
            setCategories(nextTree);
            void persist(roles, { categories: nextTree });
        },
        [categories, roles, persist]
    );

    const addCategoryEra = useCallback(
        (eraName: string) => {
            const trimmed = eraName.trim();
            if (!trimmed || !categories[0]?.children) return;
            const child: AiRoleCategoryNode = { id: generateId(), name: trimmed };
            const root = categories[0];
            const nextRoot: AiRoleCategoryNode = {
                ...root,
                children: [...(root.children || []), child],
            };
            const nextTree = [nextRoot, ...categories.slice(1)];
            setCategories(nextTree);
            void persist(roles, { categories: nextTree });
        },
        [categories, roles, persist]
    );

    const deleteCategoryById = useCallback(
        (id: string) => {
            if (id === 'all-roles') return;
            const chain = findCategoryChain(categories, id);
            if (!chain?.length) return;
            const target = chain[chain.length - 1];
            if (target.name === '全部角色' || target.id === 'all-roles') return;
            const deletedPath = chain.map((n) => n.name).filter((n) => n !== '全部角色');
            const subtreeIds = new Set(collectSubtreeIds(target));
            const cloned = cloneCategoryTree(categories);
            const { tree: nextRoots, removed } = removeCategoryDeep(cloned, id);
            if (!removed) return;
            const nextTree = normalizeCategories(nextRoots);
            const defaultLeaf = getDefaultCategoryLeaf(nextTree);
            const nextRoles = migrateRolesOnCategoryDelete(roles, deletedPath, defaultLeaf);
            const nextCollapsed = collapsedCategoryIds.filter((cid) => !subtreeIds.has(cid));
            setCategories(nextTree);
            setRoles(nextRoles);
            setCollapsedCategoryIds(nextCollapsed);
            void persist(nextRoles, { categories: nextTree, collapsedCategoryIds: nextCollapsed });
        },
        [categories, roles, collapsedCategoryIds, persist]
    );

    const renameFilterOptionValue = useCallback(
        (key: string, oldVal: string, newVal: string) => {
            const t = newVal.trim();
            if (!t || oldVal === t) return;
            const nextOpts = filterOptions.map((g) =>
                g.key === key ? { ...g, values: g.values.map((v) => (v === oldVal ? t : v)) } : g
            );
            const norm = normalizeFilterOptions(nextOpts);
            const nextRoles = roles.map((r) => ({
                ...r,
                attributes:
                    r.attributes[key] === oldVal ? { ...r.attributes, [key]: t } : r.attributes,
                updatedAt: Date.now(),
            }));
            setFilterOptions(norm);
            setRoles(nextRoles);
            void persist(nextRoles, { filterOptions: norm });
        },
        [filterOptions, roles, persist]
    );

    const removeFilterOptionValue = useCallback(
        (key: string, value: string) => {
            const nextOpts = filterOptions.map((g) =>
                g.key === key ? { ...g, values: g.values.filter((v) => v !== value) } : g
            );
            const norm = normalizeFilterOptions(nextOpts);
            const nextRoles = roles.map((r) => ({
                ...r,
                attributes:
                    r.attributes[key] === value ? { ...r.attributes, [key]: '' } : r.attributes,
                updatedAt: Date.now(),
            }));
            setFilterOptions(norm);
            setRoles(nextRoles);
            void persist(nextRoles, { filterOptions: norm });
        },
        [filterOptions, roles, persist]
    );

    const addFilterDimension = useCallback(
        (key: string, initialValues: string[] = []) => {
            const k = key.trim();
            if (!k) return;
            if (filterOptions.some((g) => g.key === k)) return;
            const next = [...filterOptions, { key: k, values: initialValues }];
            const norm = normalizeFilterOptions(next);
            setFilterOptions(norm);
            void persist(roles, { filterOptions: norm });
        },
        [filterOptions, roles, persist]
    );

    return {
        roles,
        categories,
        filterOptions,
        collapsedCategoryIds,
        imageAssets,
        importFolder,
        loading,
        saving,
        error,
        refresh,
        syncFromMaterialLibrary,
        createRoleFromImportedImages,
        createRoleFromExistingAssets,
        createRoleFromExternalSources,
        updateRole,
        deleteRole,
        getAssetPreviewUrl,
        updateCategories,
        updateFilterOptions,
        updateCollapsedCategoryIds,
        renameCategoryById,
        addCategoryChildById,
        addCategoryEra,
        deleteCategoryById,
        renameFilterOptionValue,
        removeFilterOptionValue,
        addFilterDimension,
    };
}

function getDefaultCategoryLeaf(nodes: AiRoleCategoryNode[]): string[] {
    const root = nodes[0];
    if (!root?.children?.length) return ['当代现实', '校园青春'];
    const cont = root.children.find((c) => c.name === '当代现实');
    const youth = cont?.children?.find((c) => c.name === '校园青春');
    if (cont && youth) return [cont.name, youth.name];
    const first = root.children[0];
    const g = first.children?.[0];
    if (g) return [first.name, g.name];
    return [root.name, first.name];
}
