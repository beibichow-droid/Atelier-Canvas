import type { CanvasNode } from '../../../types';
import type { GenerationDocumentSession } from '../../../app/generation/generationDocumentSession';
import type { SeedanceMaterialItem } from './types/genImageVideoNodeTypes';

export type MaterialImportState = {
    node: CanvasNode; model: string; max: number;
    document?: GenerationDocumentSession;
};
export const seedanceMaterialIO = {
    createUrl: (file: File) => URL.createObjectURL(file),
    revokeUrl: (url: string) => URL.revokeObjectURL(url),
    async persist(id: string, file: File, url: string) {
        const { assetStore } = await import('../../../utils/assetStore');
        const { localCacheManager } = await import('../../../hooks/useCacheDirectory');
        await assetStore.saveBlobAsset(id, file, url);
        if (localCacheManager.isAvailable()) await localCacheManager.saveAsset(id, file, file.type || 'application/octet-stream');
    },
};
/** 只在目标会话及素材身份仍有效时提交，持久化失败沿用原有内存素材降级。 */
export async function importSeedanceMaterial(file: File, replaceIndex: number | null,
    get: () => MaterialImportState | null, commit: (settings: NonNullable<CanvasNode['settings']>) => void,
    io = seedanceMaterialIO): Promise<'saved' | 'stale' | 'full'> {
    const origin = get();
    if (!origin) return 'stale';
    const lease = origin.document?.lease();
    if (lease && !lease.isCurrent()) return 'stale';
    const initial = (origin.node.settings?.seedanceMaterials as SeedanceMaterialItem[] | undefined) || [];
    const target = replaceIndex !== null && replaceIndex >= 0 ? initial[replaceIndex] : undefined;
    if (replaceIndex !== null && replaceIndex >= 0 && !target) return 'stale';
    if (!target && initial.length >= origin.max) return 'full';
    const id = `sm-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
    const url = io.createUrl(file), cacheId = `seedance-mat-${origin.node.id}-${id}`;
    let saved = false;
    try {
        try { await io.persist(cacheId, file, url); } catch { /* 保留内存素材 */ }
        const current = get();
        if (!current || current.document !== origin.document || (lease && !lease.isCurrent()) ||
            current.node.id !== origin.node.id || current.node.type !== origin.node.type || current.model !== origin.model) return 'stale';
        const materials = (current.node.settings?.seedanceMaterials as SeedanceMaterialItem[] | undefined) || [];
        const index = target ? materials.findIndex(item => item.id === target.id && item.url === target.url) : -1;
        if (target && index < 0) return 'stale';
        if (!target && materials.length >= current.max) return 'full';
        const item: SeedanceMaterialItem = { id, url, name: file.name,
            type: file.type.startsWith('video/') ? 'video' : file.type.startsWith('audio/') ? 'audio' : 'image', _cacheAssetId: cacheId };
        const next = materials.slice();
        if (target) next.splice(index, 1, item); else next.push(item);
        commit({ ...current.node.settings, seedanceMaterials: next });
        saved = true;
        // 已提交的旧 URL 可能仍被其他节点/历史引用，不能按 blob: 前缀推断独占所有权。
        return 'saved';
    } finally { if (!saved) io.revokeUrl(url); }
}
