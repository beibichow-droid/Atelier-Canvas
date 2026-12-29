import { localCacheManager } from '../../hooks/useCacheDirectory';
import { fetchWithTauriProxy } from '../../utils/tauriProxy';
import { stringifyPayload } from '../../utils/jsonStringifyWorker';
import { DEFAULT_SOURCES, emptyLibrary, parseInspirationSource, safeUrl, sourceDataUrl, type InspirationLibrary, type InspirationSource, type SourceSnapshot } from './inspirationLibrary';
import {
    FLOVA_CATALOG_VERSION, H3_CATALOG_VERSION, HANDRAW_CATALOG_VERSION, JIMENG_CATALOG_VERSION, LOVART_CATALOG_VERSION,
    METASO_CATALOG_VERSION, MOKE_SELECTION_VERSION, XYQ_CATALOG_VERSION, POSE_CATALOG_VERSION, ROLE_CATALOG_VERSION,
} from './inspirationCatalogVersions';
import { syncLeaderSource } from './leaderSource';
import { syncYouMindVideos } from './youmindSource';

// 内置目录 JSON 合计约 30MB：只在版本升级或手动同步时按来源 import()，各自成独立 chunk，
// 平常打开灵感页只读本地快照，不解析这些目录。
const mokeSnapshot = async () => (await import('./mokeSource')).mokeSnapshot();
const h3Snapshot = async () => (await import('./h3Source')).h3Snapshot();
const metasoSnapshot = async () => (await import('./metasoSource')).metasoSnapshot();
const flovaSnapshot = async () => (await import('./flovaSource')).flovaSnapshot();
const jimengSnapshot = async () => (await import('./jimengSource')).jimengSnapshot();
const lovartSnapshot = async () => (await import('./skillPlazaSource')).lovartSnapshot();
const xyqSnapshot = async () => (await import('./xyqSource')).xyqSnapshot();

const KEY = 'qiaodoumayi_inspiration_v1';
/** 轻量用户状态分文件键（favorites / sources / 目录版本戳，仅几 KB）：
 * 点击收藏、开关来源等高频操作不再同步 JSON.stringify 整份 ~45MB 的只读目录快照写盘。 */
const META_KEY = 'qiaodoumayi_inspiration_meta_v1';

type InspirationUserMeta = Omit<InspirationLibrary, 'snapshots'>;

function extractInspirationMeta(library: InspirationLibrary): InspirationUserMeta {
    const { snapshots: _ignored, ...meta } = library;
    return meta;
}

function sameSnapshotsMap(
    a: Record<string, SourceSnapshot> | null | undefined,
    b: Record<string, SourceSnapshot> | null | undefined,
): boolean {
    if (a === b) return true;
    if (!a || !b) return false;
    const keysA = Object.keys(a);
    const keysB = Object.keys(b);
    if (keysA.length !== keysB.length) return false;
    for (let i = 0; i < keysA.length; i++) {
        const k = keysA[i]!;
        if (a[k] !== b[k]) return false;
    }
    return true;
}

// Bind each read/write to the current cache directory. Switching directories must not copy a library.
export function inspirationStorage() {
    const path = localCacheManager.getDirectoryPathTauri();
    const handle = localCacheManager.getDirectoryHandle();
    const disk = localCacheManager.isAvailable();
    let lastPersistedSnapshots: Record<string, SourceSnapshot> | null = null;
    const check = () => {
        if (path !== localCacheManager.getDirectoryPathTauri() || handle !== localCacheManager.getDirectoryHandle() || disk !== localCacheManager.isAvailable()) throw new Error('缓存目录已切换，请重新打开灵感库');
    };
    const browserEntry = async <T>(storeKey: string, value?: T): Promise<T | undefined> => {
        const db = await new Promise<IDBDatabase>((resolve, reject) => {
            const request = indexedDB.open(KEY, 1);
            request.onupgradeneeded = () => request.result.createObjectStore('library');
            request.onsuccess = () => resolve(request.result);
            request.onerror = () => reject(request.error);
        });
        try {
            check();
            return await new Promise((resolve, reject) => {
                const transaction = db.transaction('library', value !== undefined ? 'readwrite' : 'readonly');
                const store = transaction.objectStore('library');
                const request = value !== undefined ? store.put(value, storeKey) : store.get(storeKey);
                transaction.oncomplete = () => resolve(value !== undefined ? value : request.result);
                transaction.onerror = () => reject(transaction.error);
                transaction.onabort = () => reject(transaction.error || new Error('保存已中断'));
            });
        } finally { db.close(); }
    };
    const readMeta = async (): Promise<InspirationUserMeta | undefined> => {
        if (disk) {
            const raw = await localCacheManager.readDiskLocalStorageEntry(META_KEY);
            return raw ? (JSON.parse(raw) as InspirationUserMeta) : undefined;
        }
        return browserEntry<InspirationUserMeta>(META_KEY);
    };
    const writeMeta = async (data: InspirationLibrary): Promise<void> => {
        const meta = extractInspirationMeta(data);
        if (disk) {
            await localCacheManager.writeDiskLocalStorageEntry(META_KEY, JSON.stringify(meta));
        } else {
            await browserEntry(META_KEY, meta);
        }
    };
    const writeFullSnapshots = async (data: InspirationLibrary): Promise<void> => {
        if (disk) {
            // 超大目录快照走 Worker 异步 JSON.stringify，避免阻塞 UI 主线程
            const serialized = await stringifyPayload(data);
            check();
            await localCacheManager.writeDiskLocalStorageEntry(KEY, serialized);
        } else {
            await browserEntry(KEY, data);
        }
        lastPersistedSnapshots = data.snapshots;
    };
    return {
        async load(): Promise<InspirationLibrary> {
            check();
            const [raw, meta] = await Promise.all([
                disk ? localCacheManager.readDiskLocalStorageEntry(KEY) : Promise.resolve(null),
                readMeta().catch(() => undefined),
            ]);
            const baseData: InspirationLibrary | undefined = disk
                ? (raw ? (JSON.parse(raw) as InspirationLibrary) : undefined)
                : await browserEntry<InspirationLibrary>(KEY);
            check();
            const mergedData: InspirationLibrary | undefined = baseData
                ? meta && meta.version === 1 && Array.isArray(meta.sources) && Array.isArray(meta.favorites)
                    ? { ...baseData, ...meta, snapshots: baseData.snapshots }
                    : baseData
                : meta && meta.version === 1 && Array.isArray(meta.sources) && Array.isArray(meta.favorites)
                    ? { ...emptyLibrary(), ...meta }
                    : undefined;
            const library: InspirationLibrary = mergedData || emptyLibrary();
            if (library.version !== 1 || !Array.isArray(library.sources) || !library.snapshots || !Array.isArray(library.favorites)) throw new Error('灵感库缓存无法读取，原数据未改动');
            if (baseData) {
                lastPersistedSnapshots = library.snapshots;
            }
            let next = library;
            let dirty = false;
            if (!library.mokeAdded || library.mokeSelectionVersion !== MOKE_SELECTION_VERSION) {
                const source = DEFAULT_SOURCES.find(entry => entry.id === 'moke-skills')!;
                const exists = next.sources.some(entry => entry.id === source.id);
                next = { ...next, mokeAdded: true, mokeSelectionVersion: MOKE_SELECTION_VERSION, sources: !library.mokeAdded && !exists ? [...next.sources, { ...source }] : next.sources, snapshots: { ...next.snapshots } };
                if (!library.mokeAdded || exists) {
                    const previous = library.snapshots[source.id];
                    const incoming = await mokeSnapshot();
                    if (!previous) next.snapshots[source.id] = incoming;
                    else {
                        const incomingIds = new Set(incoming.items.map(item => item.id));
                        const kept = previous.items.filter(item => incomingIds.has(item.id));
                        const keptIds = new Set(kept.map(item => item.id));
                        next.snapshots[source.id] = { ...previous, items: [...kept, ...incoming.items.filter(item => !keptIds.has(item.id))] };
                        next.favorites = next.favorites.filter(id => !id.startsWith(`${source.id}:`) || incomingIds.has(id));
                    }
                }
                dirty = true;
            }
            if (!next.leaderAdded) {
                const additions = DEFAULT_SOURCES.filter(entry => entry.format === 'leader' && !next.sources.some(value => value.id === entry.id));
                next = { ...next, leaderAdded: true, sources: [...next.sources, ...additions.map(entry => ({ ...entry }))] };
                dirty = true;
            }
            if (!next.h3Added || next.h3CatalogVersion !== H3_CATALOG_VERSION) {
                const source = DEFAULT_SOURCES.find(entry => entry.id === 'minimax-h3')!;
                const exists = next.sources.some(entry => entry.id === source.id);
                const removed = !!next.h3Added && !exists;
                next = {
                    ...next, h3Added: true, h3CatalogVersion: H3_CATALOG_VERSION,
                    sources: exists || removed ? next.sources : [...next.sources, { ...source }],
                    snapshots: removed ? next.snapshots : { ...next.snapshots, [source.id]: await h3Snapshot() },
                };
                dirty = true;
            }
            if (!next.metasoAdded || next.metasoCatalogVersion !== METASO_CATALOG_VERSION) {
                const source = DEFAULT_SOURCES.find(entry => entry.id === 'metaso-h3')!;
                const exists = next.sources.some(entry => entry.id === source.id);
                const removed = !!next.metasoAdded && !exists;
                next = {
                    ...next, metasoAdded: true, metasoCatalogVersion: METASO_CATALOG_VERSION,
                    sources: exists || removed ? next.sources : [...next.sources, { ...source }],
                    snapshots: removed ? next.snapshots : { ...next.snapshots, [source.id]: await metasoSnapshot() },
                };
                dirty = true;
            }
            if (!next.flovaAdded || next.flovaCatalogVersion !== FLOVA_CATALOG_VERSION) {
                const source = DEFAULT_SOURCES.find(entry => entry.id === 'flova-skills')!;
                const exists = next.sources.some(entry => entry.id === source.id);
                const removed = !!next.flovaAdded && !exists;
                next = {
                    ...next, flovaAdded: true, flovaCatalogVersion: FLOVA_CATALOG_VERSION,
                    sources: exists || removed ? next.sources : [...next.sources, { ...source }],
                    snapshots: removed ? next.snapshots : { ...next.snapshots, [source.id]: await flovaSnapshot() },
                };
                dirty = true;
            }
            if (!next.jimengAdded || next.jimengCatalogVersion !== JIMENG_CATALOG_VERSION) {
                const source = DEFAULT_SOURCES.find(entry => entry.id === 'jimeng-skills')!;
                const exists = next.sources.some(entry => entry.id === source.id);
                const removed = !!next.jimengAdded && !exists;
                next = {
                    ...next, jimengAdded: true, jimengCatalogVersion: JIMENG_CATALOG_VERSION,
                    sources: exists || removed ? next.sources : [...next.sources, { ...source }],
                    snapshots: removed ? next.snapshots : { ...next.snapshots, [source.id]: await jimengSnapshot() },
                };
                dirty = true;
            }
            if (!next.lovartAdded || next.lovartCatalogVersion !== LOVART_CATALOG_VERSION) {
                const source = DEFAULT_SOURCES.find(entry => entry.id === 'lovart-skills')!;
                const exists = next.sources.some(entry => entry.id === source.id);
                const removed = !!next.lovartAdded && !exists;
                next = {
                    ...next, lovartAdded: true, lovartCatalogVersion: LOVART_CATALOG_VERSION,
                    sources: exists || removed ? next.sources : [...next.sources, { ...source }],
                    snapshots: removed ? next.snapshots : { ...next.snapshots, [source.id]: await lovartSnapshot() },
                };
                dirty = true;
            }
            if (!next.xyqAdded || next.xyqCatalogVersion !== XYQ_CATALOG_VERSION) {
                const source = DEFAULT_SOURCES.find(entry => entry.id === 'xyq-skills')!;
                const exists = next.sources.some(entry => entry.id === source.id);
                const removed = !!next.xyqAdded && !exists;
                next = {
                    ...next, xyqAdded: true, xyqCatalogVersion: XYQ_CATALOG_VERSION,
                    sources: exists || removed ? next.sources : [...next.sources, { ...source }],
                    snapshots: removed ? next.snapshots : { ...next.snapshots, [source.id]: await xyqSnapshot() },
                };
                dirty = true;
            }
            const previousNames: Record<string, string> = { 'minimax-h3': 'MiniMax H3 官方', 'flova-skills': 'Flova Skill' };
            if (!next.poseAdded || next.poseCatalogVersion !== POSE_CATALOG_VERSION) {
                const source = DEFAULT_SOURCES.find(entry => entry.id === 'ai-pose-gallery')!;
                const exists = next.sources.some(entry => entry.id === source.id);
                const removed = !!next.poseAdded && !exists;
                next = { ...next, poseAdded: true, poseCatalogVersion: POSE_CATALOG_VERSION,
                    sources: exists || removed ? next.sources : [...next.sources, { ...source }],
                    snapshots: removed ? next.snapshots : { ...next.snapshots, [source.id]: await (await import('./poseSource')).poseSnapshot() },
                };
                dirty = true;
            }
            if (!next.costumeAdded) {
                const source = DEFAULT_SOURCES.find(entry => entry.id === 'ai-costume-gallery')!;
                next = { ...next, costumeAdded: true,
                    sources: next.sources.some(entry => entry.id === source.id) ? next.sources : [...next.sources, { ...source }],
                    snapshots: { ...next.snapshots, [source.id]: next.snapshots[source.id] || await (await import('./costumeSource')).costumeSnapshot() },
                };
                dirty = true;
            }
            if (!next.handrawAdded || next.handrawCatalogVersion !== HANDRAW_CATALOG_VERSION) {
                const source = DEFAULT_SOURCES.find(entry => entry.id === 'handraw-style')!;
                const exists = next.sources.some(entry => entry.id === source.id);
                const removed = !!next.handrawAdded && !exists;
                next = { ...next, handrawAdded: true, handrawCatalogVersion: HANDRAW_CATALOG_VERSION,
                    sources: exists || removed ? next.sources : [...next.sources, { ...source }],
                    snapshots: removed ? next.snapshots : { ...next.snapshots, [source.id]: await (await import('./handrawSource')).handrawSnapshot() },
                };
                dirty = true;
            }
            if (!next.roleAdded || next.roleCatalogVersion !== ROLE_CATALOG_VERSION) {
                const source = DEFAULT_SOURCES.find(entry => entry.id === 'nopree-role')!;
                const exists = next.sources.some(entry => entry.id === source.id);
                const removed = !!next.roleAdded && !exists;
                next = { ...next, roleAdded: true, roleCatalogVersion: ROLE_CATALOG_VERSION,
                    sources: exists || removed ? next.sources : [...next.sources, { ...source }],
                    snapshots: removed ? next.snapshots : { ...next.snapshots, [source.id]: await (await import('./roleSource')).roleSnapshot() },
                };
                dirty = true;
            }
            const sources = next.sources.map(entry => {
                const builtin = DEFAULT_SOURCES.find(item => item.id === entry.id);
                return builtin && entry.name === previousNames[entry.id] ? { ...entry, name: builtin.name } : entry;
            });
            if (sources.some((entry, index) => entry !== next.sources[index])) {
                next = { ...next, sources };
                dirty = true;
            }
            if (!dirty) return library;
            check();
            await writeFullSnapshots(next);
            await writeMeta(next);
            return next;
        },
        async save(data: InspirationLibrary): Promise<void> {
            check();
            // 始终以毫秒级写入轻量 META_KEY（favorites/sources/版本戳）；
            // 仅当只读目录 snapshots 真正变化（如手动同步/删除来源快照）时才通过 Worker 异步写整份大快照。
            await writeMeta(data);
            if (!lastPersistedSnapshots || !sameSnapshotsMap(lastPersistedSnapshots, data.snapshots)) {
                await writeFullSnapshots(data);
            }
        },
    };
}

export async function syncInspirationSource(source: InspirationSource, signal: AbortSignal, previous?: SourceSnapshot): Promise<SourceSnapshot> {
    if (source.format === 'costume') return (await import('./costumeSource')).syncCostumeSource(signal);
    if (source.format === 'role') return (await import('./roleSource')).syncRoleSource(signal);
    if (source.format === 'handraw') return (await import('./handrawSource')).syncHandrawSource(signal);
    if (source.format === 'pose') return (await import('./poseSource')).syncPoseSource(source, signal);
    if (source.format === 'moke') return (await import('./mokeSource')).syncMokeSource(signal);
    if (source.format === 'leader') return syncLeaderSource(source, signal);
    if (source.format === 'h3') return (await import('./h3Source')).syncH3Source(signal);
    if (source.format === 'metaso') return (await import('./metasoSource')).syncMetasoSource(signal);
    if (source.format === 'flova') return (await import('./flovaSource')).syncFlovaSource(signal);
    if (source.format === 'jimeng') return (await import('./jimengSource')).syncJimengSource(signal);
    if (source.format === 'lovart') return (await import('./skillPlazaSource')).syncLovartSource(signal);
    if (source.format === 'xyq') return (await import('./xyqSource')).syncXyqSource(signal);
    const response = await fetchWithTauriProxy(sourceDataUrl(source), { signal, credentials: 'omit' });
    signal.throwIfAborted();
    if (!response.ok) throw new Error(`同步失败（HTTP ${response.status}），已保留上次内容`);
    const text = await response.text();
    signal.throwIfAborted();
    if (text.length > 12_000_000) throw new Error('来源文件过大，请前往仓库浏览');
    let items = parseInspirationSource(source, text);
    if (source.kind === 'video' && source.repo.startsWith('YouMind-OpenLab/') && items.some(item => !item.video && item.videoPage)) {
        try {
            const videos = await fetchWithTauriProxy(sourceDataUrl({ ...source, path: 'video-urls.json' }), { signal, credentials: 'omit' });
            if (videos.ok) {
                const index = await videos.json();
                for (const item of items) {
                    const id = item.videoPage ? new URL(item.videoPage).searchParams.get('id') : null;
                    const url = id && index?.prompts?.[id];
                    if (!item.video && typeof url === 'string' && /\.mp4(?:\?|$)/i.test(url)) item.video = safeUrl(url);
                }
            }
        } catch { /* Optional video index: keep prompts and their original viewing links available. */ }
        signal.throwIfAborted();
    }
    if (source.kind === 'video' && source.format === 'markdown' && source.repo === 'YouMind-OpenLab/awesome-seedance-2-prompts') {
        items = await syncYouMindVideos(source, items, previous?.items || [], signal);
    }
    signal.throwIfAborted();
    return { items, syncedAt: Date.now() };
}
