import { invoke } from '@tauri-apps/api/core';
import type { HistoryItem } from '../types';
import { getResolvedCacheRootAbsolutePath, localCacheManager } from '../hooks/useCacheDirectory';
import { flushCacheDirectoryState, isCacheDirectoryContentKey } from './cacheDirectorySwitch';
import { flushDiskLocalStorage } from './cacheDirLocalStorage';
import { getCanvasStoreState, getCanvasStoreVersion } from './canvasStore';
import { readLocalSkillRecords } from './localSkillSessionDb';
import { beginStorageTransaction, endStorageTransaction } from './cacheStorageGuard';
import { taskRuntimeStore } from '../stores/taskRuntimeStore';
import { studioActivitySnapshot } from '../app/studioShell/studioActivity';
import { getAssetIdForDisplayBlobUrl } from './helpers';
import { getManagedLocalObjectAssetId } from './localObjectUrlRegistry';
import { yieldToMain } from './yieldToMain';
import { getMaterialRootPrefix, getMediaHostingProvider, getMediaHostingProviderDisplayName, loadMediaHostingOssConfig, normalizeQiniuRegion, type MediaHostingOssConfig } from './mediaHostingOss';

export type StorageArea = 'local' | 'cloud';
export type StorageCategory = 'media' | 'projects' | 'chats' | 'previews' | 'browser' | 'other';
export const STORAGE_CATEGORIES: { id: StorageCategory; label: string; description: string }[] = [
    { id: 'media', label: '图片、视频与音频', description: '原始导入与生成素材' },
    { id: 'projects', label: '项目存档', description: '画布项目、自动保存与项目素材' },
    { id: 'chats', label: '对话与记录', description: '对话、生成历史和工作区记录' },
    { id: 'previews', label: '缩略图与预览', description: '派生预览与列表封面' },
    { id: 'browser', label: '浏览器缓存', description: '浏览器中的素材、内容和缩略图' },
    { id: 'other', label: '其他文件', description: '配置、索引及待核对内容' },
];
export type StorageEntry = {
    path: string; size: number; modified: number; etag?: string;
    category: StorageCategory; aliases: string[]; reason: string;
    browser?: { name: string; id: string };
    legacy?: boolean;
};
export type StorageScan = {
    area: StorageArea; root: string; scope: string; providerName: string;
    entries: StorageEntry[]; complete: boolean; warnings: string[]; scannedAt: number;
    cloudReview?: { projectPrefixes: string[]; recordCount: number };
};
type LocalInventory = { files: { path: string; size: number; modified: number }[]; references: string[]; complete: boolean; warnings: string[] };
type CloudFile = { key: string; size: number; modified: number; etag: string };
type ScanOptions = { signal?: AbortSignal; onProgress?: (message: string) => void; history?: HistoryItem[] };

export function storageReferenceTokens(raw: string): string[] {
    if (/^(data|blob):/i.test(raw)) return [];
    raw = raw.replace(/^(content_ref:|local-asset:(?:\/\/)?)/i, '');
    let decoded = raw;
    try { decoded = decodeURIComponent(raw); } catch { /* Keep malformed legacy addresses protected by their literal value. */ }
    const clean = decoded.split(/[?#]/)[0].replace(/\\/g, '/').toLowerCase();
    if (clean.length > 8192 || !(/[/.]/.test(clean) || /^[a-z0-9_-]{6,160}$/.test(clean) || /^(asset_|local_|history_|preview_|thumb_|pm_|node_)/.test(clean))) return [];
    const name = clean.split('/').pop() || clean;
    const stem = name.replace(/\.[^.]+$/, '');
    return [...new Set([clean, name, stem, stem.replace(/^(preview_|thumb_)/, '').replace(/(-list|_thumbnail|_preview)(?:_\d+)?$/, '')])].filter(Boolean);
}

export function collectStorageReferences(value: unknown, references = new Set<string>(), live = false): Set<string> {
    if (typeof value === 'string') {
        if (value.startsWith('blob:')) {
            const id = getManagedLocalObjectAssetId(value) || getAssetIdForDisplayBlobUrl(value);
            if (id) collectStorageReferences(id, references);
            else if (live) references.add('__storage_unresolved_live_blob__');
            return references;
        }
        if (/^[\[{]/.test(value)) {
            try { return collectStorageReferences(JSON.parse(value), references, live); } catch { /* ordinary message text */ }
        }
        for (const token of storageReferenceTokens(value)) references.add(token);
        if (!value.startsWith('data:') && /https?:|local-asset:/.test(value)) {
            for (const part of value.split(/[\s"'()<>]+/)) if (part.includes('://')) {
                for (const token of storageReferenceTokens(part)) references.add(token);
            }
        }
    } else if (Array.isArray(value)) {
        for (const item of value) collectStorageReferences(item, references, live);
    } else if (value && typeof value === 'object') {
        for (const [key, item] of Object.entries(value)) {
            if (!/secret|token|apikey|accesskey|password/i.test(key)) collectStorageReferences(item, references, live);
        }
    }
    return references;
}

export function storageCategory(path: string): StorageCategory {
    const p = `/${path.replace(/\\/g, '/').toLowerCase()}`;
    if (/\/(project management|projects|assets)\//.test(p)) return 'projects';
    if (/\/(thumbnails|previews)\//.test(p) || /-list\.(webp|png|jpe?g)$/.test(p)) return 'previews';
    if (/\/(images|videos|audio|local)\//.test(p)) return 'media';
    if (/\/(chat|history|local-skill|conversations)\//.test(p) || /chat_sessions|studio_home_(chat|local_skill)|production-state/.test(p)) return 'chats';
    return 'other';
}

const cloudMediaFile = (path: string) => /\.(png|jpe?g|webp|gif|bmp|avif|tiff?|ico|mp4|webm|mov|m4v|mkv|mp3|wav|ogg|m4a|aac|flac)$/i.test(path) &&
    !path.startsWith('/') && !path.includes('\\') && path.split('/').every(part => part !== '.' && part !== '..' && part !== '');

function cloudProjectPrefixes(files: { path: string }[]): string[] {
    const prefixes = new Set<string>();
    for (const { path } of files) {
        if (/(^|\/)(payload|meta|projects-index)\.json$/i.test(path)) {
            const slash = path.lastIndexOf('/');
            if (slash >= 0) prefixes.add(path.slice(0, slash + 1));
        }
        if (/\/assets\/assets-manifest\.json$/i.test(path)) prefixes.add(path.replace(/assets\/assets-manifest\.json$/i, ''));
    }
    return [...prefixes];
}

export function expandStorageReferences(references: Set<string>, links: string[][]): void {
    const groups = links.map(link => [...new Set(link.flatMap(storageReferenceTokens))]);
    const byToken = new Map<string, number[]>();
    groups.forEach((group, index) => { for (const token of group) { const list = byToken.get(token); if (list) list.push(index); else byToken.set(token, [index]); } });
    const queue = [...references];
    const visited = new Set<number>();
    for (let i = 0; i < queue.length; i++) for (const index of byToken.get(queue[i]) || []) {
        if (visited.has(index)) continue;
        visited.add(index);
        for (const token of groups[index]) if (!references.has(token)) { references.add(token); queue.push(token); }
    }
}

export function storageProtection(entry: Omit<StorageEntry, 'reason'>, references: Set<string>, complete: boolean, now = Date.now()): string {
    if (entry.browser && entry.browser.name !== 'qiaodoumayi_thumbnail_store') return '原始内容缓存，请从对应素材入口管理';
    if (entry.category === 'projects') return '项目存档与项目素材，请从项目管理删除整个存档';
    if (entry.category === 'chats') return '对话及历史记录，请从对应记录入口管理';
    if (entry.category === 'other' || /\.(json|sqlite|db)(-|$|\.)/i.test(entry.path)) return '配置、索引或文件归属待核对，已保留';
    if (/(^|\/)local\//i.test(entry.path)) return '本机导入的原始素材，已保留';
    if (!complete) return '引用核对未完成，暂不可删除';
    if (!entry.modified || entry.modified + 3_600_000 > now) return '最近一小时内写入，暂不可删除';
    if (entry.aliases.some(alias => storageReferenceTokens(alias).some(token => references.has(token)))) return '项目、对话或素材库仍在使用';
    return '';
}

function openBrowserDatabase(name: string): Promise<IDBDatabase> {
    return new Promise((resolve, reject) => {
        const request = indexedDB.open(name);
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(new Error('浏览器缓存读取失败，请重新扫描。'));
    });
}

async function browserInventory(): Promise<StorageEntry[]> {
    const [{ assetStore }, { contentStore }, { thumbnailStore }] = await Promise.all([import('./assetStore'), import('./contentStore'), import('./thumbnailStore')]);
    await Promise.all([assetStore.init(), contentStore.init(), thumbnailStore.init()]);
    const entries: StorageEntry[] = [];
    for (const name of ['QiaodoumayiAssetCache', 'qiaodoumayi_content_store', 'qiaodoumayi_thumbnail_store']) {
        const db = await openBrowserDatabase(name);
        try {
            const groups = new Map<string, StorageEntry>();
            for (const storeName of Array.from(db.objectStoreNames)) {
                await new Promise<void>((resolve, reject) => {
                    const transaction = db.transaction(storeName, 'readonly');
                    const request = transaction.objectStore(storeName).openCursor();
                    request.onsuccess = () => {
                        const cursor = request.result;
                        if (!cursor) return;
                        const record = cursor.value;
                        const id = String(record.id || '');
                        if (id) {
                            const entry = groups.get(id) || { path: `浏览器缓存/${name}/${id}`, category: 'browser' as const, size: 0, modified: 0, aliases: [id], reason: '', browser: { name, id } };
                            entry.size += Number(record.size_bytes ?? (storeName === 'metadata' ? JSON.stringify(record).length * 2 : record.size ?? record.blob?.size ?? ((record.content || record.data || '').length * 2))) || 0;
                            entry.modified = Math.max(entry.modified, Number(record.cachedAt || record.createdAt || 0));
                            if (record.remoteUrl) entry.aliases.push(record.remoteUrl);
                            groups.set(id, entry);
                        }
                        cursor.continue();
                    };
                    request.onerror = () => reject(new Error('浏览器缓存扫描失败。'));
                    transaction.oncomplete = () => resolve();
                    transaction.onerror = transaction.onabort = () => reject(new Error('浏览器缓存扫描未完成。'));
                });
            }
            entries.push(...groups.values());
        } finally { db.close(); }
    }
    return entries;
}

async function resolveBrowserReferences(references: Set<string>): Promise<void> {
    const [{ assetStore }, { contentStore }] = await Promise.all([import('./assetStore'), import('./contentStore')]);
    await Promise.all([assetStore.init(), contentStore.init()]);
    for (const [name, store] of [['qiaodoumayi_content_store', 'contents'], ['QiaodoumayiAssetCache', 'assets']]) {
        const db = await openBrowserDatabase(name);
        try {
            await new Promise<void>((resolve, reject) => {
                const transaction = db.transaction(store, 'readonly');
                const request = transaction.objectStore(store).openCursor();
                request.onsuccess = () => {
                    const cursor = request.result;
                    if (!cursor) return;
                    const record = cursor.value;
                    if (storageReferenceTokens(String(record.id || '')).some(token => references.has(token))) {
                        collectStorageReferences(record.remoteUrl, references);
                        collectStorageReferences(record.content, references);
                    }
                    cursor.continue();
                };
                transaction.oncomplete = () => resolve();
                transaction.onerror = transaction.onabort = () => reject(new Error('浏览器原始内容的引用核对未完成，已停止扫描。'));
            });
        } finally { db.close(); }
    }
}

async function deleteBrowserEntry(entry: StorageEntry): Promise<void> {
    if (entry.browser?.name !== 'qiaodoumayi_thumbnail_store') throw new Error('原始内容缓存已保留。');
    const db = await openBrowserDatabase(entry.browser.name);
    try {
        await new Promise<void>((resolve, reject) => {
            const transaction = db.transaction(Array.from(db.objectStoreNames), 'readwrite');
            for (const storeName of Array.from(db.objectStoreNames)) {
                const request = transaction.objectStore(storeName).openCursor();
                request.onsuccess = () => {
                    const cursor = request.result;
                    if (!cursor) return;
                    if (cursor.value.id === entry.browser!.id) cursor.delete();
                    cursor.continue();
                };
            }
            transaction.oncomplete = () => resolve();
            transaction.onerror = transaction.onabort = () => reject(new Error('浏览器预览缓存删除失败。'));
        });
        const { thumbnailStore } = await import('./thumbnailStore');
        await thumbnailStore.clearMemoryCache();
    } finally { db.close(); }
}

function stopped(options: ScanOptions) {
    if (options.signal?.aborted) throw new DOMException('扫描已取消', 'AbortError');
}

async function scanStep<T>(label: string, work: () => Promise<T>, options: ScanOptions, timeoutMs = 45_000): Promise<T> {
    stopped(options);
    options.onProgress?.(`${label}…`);
    return new Promise<T>((resolve, reject) => {
        const started = Date.now();
        let finished = false;
        const finish = () => {
            if (finished) return false;
            finished = true; clearTimeout(timeout); clearInterval(heartbeat);
            options.signal?.removeEventListener('abort', abort);
            return true;
        };
        const abort = () => { if (finish()) reject(new DOMException('扫描已取消', 'AbortError')); };
        const timeout = setTimeout(() => { if (finish()) reject(new Error(`${label}超时，已停止本次操作，未继续删除。请检查磁盘或网络后重试。`)); }, timeoutMs);
        const heartbeat = setInterval(() => options.onProgress?.(`${label}（已等待 ${Math.floor((Date.now() - started) / 1000)} 秒）…`), 1000);
        options.signal?.addEventListener('abort', abort, { once: true });
        Promise.resolve().then(() => { stopped(options); return work(); }).then(value => { if (finish()) resolve(value); }, error => { if (finish()) reject(error); });
    });
}

export function assertStorageIdle(): void {
    const activity = studioActivitySnapshot();
    if (taskRuntimeStore.hasActiveGeneratingTasks() || Object.values(activity).some(set => set.size > 0) ||
        getCanvasStoreState().nodes.some(node => node.isGenerating || node.settings?.isGenerating)) {
        throw new Error('仍有生成或对话任务运行，请等待任务结束后再清理。');
    }
}

function scopeKey(cfg: MediaHostingOssConfig): string {
    // Only compared in memory. Never render or persist this credential-bound snapshot.
    return JSON.stringify([getMediaHostingProvider(cfg), cfg.bucket, cfg.endpoint, cfg.prefix, cfg.materialPrefix, cfg.qiniuDomain, cfg.accessKeyId, cfg.accessKeySecret]);
}

export async function isStorageScanCurrent(scan: StorageScan): Promise<boolean> {
    return scan.root === await getResolvedCacheRootAbsolutePath() &&
        (scan.area === 'local' || scan.scope === scopeKey(loadMediaHostingOssConfig()));
}

function cloudArgs(cfg: MediaHostingOssConfig, prefix = '', marker = '') {
    return {
        provider: getMediaHostingProvider(cfg), endpoint: getMediaHostingProvider(cfg) === 'qiniu' ? normalizeQiniuRegion(cfg.endpoint) : cfg.endpoint,
        bucket: cfg.bucket.trim(), accessKeyId: cfg.accessKeyId.trim(), accessKeySecret: cfg.accessKeySecret.trim(), prefix, marker,
    };
}

async function liveReferences(history: HistoryItem[]): Promise<Set<string>> {
    const references = collectStorageReferences(getCanvasStoreState().nodes, new Set(), true);
    collectStorageReferences(history, references);
    for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (key && isCacheDirectoryContentKey(key) && !/dedup|deleted/.test(key)) collectStorageReferences(localStorage.getItem(key), references);
    }
    collectStorageReferences(await readLocalSkillRecords(''), references);
    return references;
}

async function readCloudRecord(cfg: MediaHostingOssConfig, key: string): Promise<unknown> {
    // 清理核对必须读取存储源站；不使用 CDN 回退或浏览器缓存中的旧清单。
    const args = cloudArgs(cfg);
    const response = await invoke<{ body_base64: string }>(getMediaHostingProvider(cfg) === 'qiniu' ? 'qiniu_get_object_bucket' : 'oss_get_object', {
        args: { region: args.endpoint, endpoint: args.endpoint, bucket: args.bucket, object_key: key, access_key_id: args.accessKeyId, access_key_secret: args.accessKeySecret },
    });
    const bytes = Uint8Array.from(atob(response.body_base64), char => char.charCodeAt(0));
    return JSON.parse(new TextDecoder().decode(bytes));
}

export async function scanStorage(area: StorageArea, options: ScanOptions = {}): Promise<StorageScan> {
    stopped(options);
    const parentSignal = options.signal;
    const abort = new AbortController();
    const cancel = () => abort.abort();
    parentSignal?.addEventListener('abort', cancel, { once: true });
    options = { ...options, signal: abort.signal };
    try {
    await scanStep('正在连接资源缓存目录', () => localCacheManager.ensureRestored(), options);
    await scanStep('正在保存画布、对话与生成记录', flushCacheDirectoryState, options);
    await scanStep('正在等待素材写入完成', () => localCacheManager.flushPendingAssets({ force: true }), options);
    await scanStep('正在保存素材索引', () => localCacheManager.flushManifest({ force: true }), options);
    await scanStep('正在保存本地设置记录', flushDiskLocalStorage, options);
    const root = await scanStep('正在确认缓存目录', getResolvedCacheRootAbsolutePath, options);
    if (!root) throw new Error('请先连接资源缓存目录，再扫描存储空间。');
    const cfg = loadMediaHostingOssConfig();
    const scope = area === 'local' ? root : scopeKey(cfg);
    if (area === 'cloud' && (!cfg.bucket?.trim() || !cfg.accessKeyId?.trim() || !cfg.accessKeySecret?.trim())) throw new Error('请先在图床设置中配置七牛云或阿里云的存储空间与密钥。');
    if (area === 'cloud' && getMediaHostingProvider(cfg) === 'cloudinary') throw new Error('当前云存档管理支持七牛云和阿里云，请先切换图床。');
    let localProgress = '正在核对本地项目与引用';
    let cloudProgress = '';
    const report = () => options.onProgress?.([localProgress, cloudProgress].filter(Boolean).join('；'));
    const [[local, references], objects] = await Promise.all([
        scanStep('正在核对本地项目与引用', () => Promise.all([
            invoke<LocalInventory>('storage_scan_local', { path: root, referencesOnly: area === 'cloud' }), liveReferences(options.history || []),
        ]), { ...options, onProgress: text => { localProgress = text; report(); } }, 120_000).then(value => { localProgress = '本地引用核对完成'; report(); return value; }),
        (async () => {
            const objects = new Map<string, CloudFile>();
            if (area !== 'cloud') return objects;
            let marker = '';
            const markers = new Set<string>();
            do {
                stopped(options);
                const label = `正在扫描${getMediaHostingProviderDisplayName(getMediaHostingProvider(cfg))}：已发现 ${objects.size.toLocaleString('zh-CN')} 个文件`;
                const page = await scanStep(label, () => invoke<{ items: CloudFile[]; marker: string; complete: boolean }>('storage_cloud_page', { args: cloudArgs(cfg, '', marker) }), { ...options, onProgress: text => { cloudProgress = text; report(); } });
                for (const item of page.items) objects.set(item.key, item);
                if (page.complete) break;
                if (!page.marker || markers.has(page.marker)) throw new Error('云端分页未完成，已停止扫描，请重试。');
                marker = page.marker; markers.add(marker);
            } while (true);
            cloudProgress = `云端已发现 ${objects.size.toLocaleString('zh-CN')} 个文件`; report();
            return objects;
        })(),
    ]);
    stopped(options);
    for (const value of local.references) collectStorageReferences(value, references);
    let complete = local.complete && !references.has('__storage_unresolved_live_blob__');
    const warnings = [...local.warnings];
    if (references.has('__storage_unresolved_live_blob__')) warnings.push('当前画布有临时素材地址尚未完成核对，请保存画布后重新扫描。');
    const manifest = localCacheManager.getManifest();
    const aliases = new Map<string, string[]>();
    for (const [id, entry] of Object.entries(manifest?.assets || {})) {
        const path = entry.fileName.replace(/\\/g, '/');
        aliases.set(path, [...(aliases.get(path) || []), id, entry.remoteUrl || '']);
    }
    let files: { path: string; size: number; modified: number; etag?: string }[] = local.files;
    let cloudReview: StorageScan['cloudReview'];
    if (area === 'cloud') {
        files = [...objects.values()].map(item => ({ path: item.key, size: item.size, modified: item.modified, etag: item.etag }));
        const projectPrefixes = cloudProjectPrefixes(files);
        const records = files.filter(file => /\.json$/i.test(file.path) &&
            (!/^(oss[-_])?upload[-_]dedup\.json$|^deleted_(ids|urls)\.json$/i.test(file.path.split('/').pop() || '') || projectPrefixes.some(prefix => file.path.startsWith(prefix))));
        cloudReview = { projectPrefixes, recordCount: records.length };
        const expectedPayloads = new Set<string>();
        let nextRecord = 0, checkedRecords = 0, recordFailed = false;
        options.onProgress?.(`正在核对云端项目与记录 0 / ${records.length}…`);
        await Promise.all(Array.from({ length: Math.min(6, records.length) }, async () => {
            while (nextRecord < records.length && !recordFailed) {
                stopped(options);
                const file = records[nextRecord++];
                try {
                    if (file.size > 64 * 1024 * 1024) throw new Error('记录过大');
                    const value = await scanStep('正在读取云端项目记录', () => readCloudRecord(cfg, file.path), { signal: options.signal }, 30_000);
                    collectStorageReferences(value, references);
                    const record = value as { projects?: { id?: unknown }[]; id?: unknown; nodeCount?: unknown } | null;
                    if (/(^|\/)projects-index\.json$/i.test(file.path)) {
                        if (!Array.isArray(record?.projects)) throw new Error('项目索引格式无法核对');
                        const prefix = file.path.slice(0, -'projects-index.json'.length);
                        for (const project of record.projects) {
                            if (typeof project?.id !== 'string' || !project.id || /[/\\]/.test(project.id) || project.id === '.' || project.id === '..') throw new Error('项目索引无法核对');
                            expectedPayloads.add(`${prefix}${project.id}/payload.json`);
                        }
                    } else if (/(^|\/)meta\.json$/i.test(file.path) && typeof record?.id === 'string' && typeof record.nodeCount === 'number') {
                        expectedPayloads.add(file.path.replace(/meta\.json$/i, 'payload.json'));
                    }
                } catch {
                    stopped(options);
                    recordFailed = true;
                    complete = false;
                    if (warnings.length < 8) warnings.push(`未能核对云端记录：${file.path}`);
                }
                checkedRecords++;
                options.onProgress?.(`正在核对云端项目与记录 ${checkedRecords} / ${records.length}…`);
                await yieldToMain();
            }
        }));
        for (const path of expectedPayloads) if (!objects.has(path)) {
            complete = false;
            if (warnings.length < 8) warnings.push(`云端项目内容缺失，未能完整核对：${path}`);
        }
    }
    stopped(options);
    if (root !== await getResolvedCacheRootAbsolutePath() || (area === 'cloud' && scope !== scopeKey(loadMediaHostingOssConfig()))) throw new Error('存储位置或云端配置已变化，请重新扫描。');
    await scanStep('正在核对浏览器缓存引用', () => resolveBrowserReferences(references), options, 60_000);
    expandStorageReferences(references, [...aliases].map(([path, values]) => [path, ...values]));
    const materialRoot = getMaterialRootPrefix(cfg).replace(/\/+$/, '');
    const entries: StorageEntry[] = files.map(file => {
        const managed = materialRoot ? file.path.startsWith(materialRoot + '/') : /^(images|videos|audio|thumbnails)\//.test(file.path);
        const project = cloudReview?.projectPrefixes.some(prefix => file.path.startsWith(prefix));
        const legacy = area === 'cloud' && getMediaHostingProvider(cfg) === 'qiniu' && !managed && cloudMediaFile(file.path);
        let category = storageCategory(file.path);
        if (project) category = 'projects';
        else if (legacy && category === 'other') category = 'media';
        const entry = { ...file, category, aliases: [file.path, ...(area === 'local' ? aliases.get(file.path) || [] : [])], ...(legacy ? { legacy: true } : {}) };
        const reason = area === 'cloud' && !managed && !legacy && !project ? '不属于当前画布素材目录，已保留' : storageProtection(entry, references, complete);
        return { ...entry, reason };
    });
    if (area === 'local') for (const entry of await scanStep('正在统计浏览器缓存', browserInventory, options, 60_000)) entries.push({ ...entry, reason: storageProtection(entry, references, complete) });
    stopped(options);
    if (root !== await getResolvedCacheRootAbsolutePath() || (area === 'cloud' && scope !== scopeKey(loadMediaHostingOssConfig()))) throw new Error('存储位置或云端配置已变化，请重新扫描。');
    return { area, root, scope, providerName: getMediaHostingProviderDisplayName(getMediaHostingProvider(cfg)), entries, complete, warnings: [...new Set(warnings)], scannedAt: Date.now(), ...(cloudReview ? { cloudReview } : {}) };
    } finally { abort.abort(); parentSignal?.removeEventListener('abort', cancel); }
}

export async function deleteStorageSelection(scan: StorageScan, selected: StorageEntry[], options: ScanOptions = {}): Promise<{ deleted: string[]; failed: string[]; snapshot: StorageScan; warning?: string }> {
    if (!selected.length || selected.length > 500) throw new Error('每次请选择 1 至 500 个文件。');
    if (!scan.complete || selected.some(entry => entry.reason)) throw new Error('所选内容含有受保护文件，请重新扫描并选择。');
    assertStorageIdle();
    if (!beginStorageTransaction('storage-cleanup')) throw new Error('另一项存储操作正在进行，请稍后重试。');
    const deleted: string[] = [];
    let fresh: StorageScan | undefined;
    const outcome = (warning?: string) => ({ deleted, failed: selected.filter(entry => !deleted.includes(entry.path)).map(entry => entry.path),
        snapshot: { ...fresh!, entries: fresh!.entries.filter(entry => !deleted.includes(entry.path)) }, ...(warning ? { warning } : {}) });
    try {
        if (scan.root !== await getResolvedCacheRootAbsolutePath() || (scan.area === 'cloud' && scan.scope !== scopeKey(loadMediaHostingOssConfig()))) throw new Error('存储位置或云端密钥已变化，请重新扫描。');
        options.onProgress?.('删除前正在重新核对素材引用…');
        const version = getCanvasStoreVersion();
        fresh = await scanStorage(scan.area, options);
        if (!fresh.complete) throw new Error('项目引用核对未完成，已停止清理，请重新扫描。');
        const current = new Map(fresh.entries.map(entry => [entry.path, entry]));
        for (const entry of selected) {
            const match = current.get(entry.path);
            if (!match || match.reason || match.size !== entry.size || match.modified !== entry.modified || match.etag !== entry.etag) throw new Error(`所选文件已变化或正在使用，已停止清理：${entry.path}`);
        }
        assertStorageIdle();
        const live = await liveReferences(options.history || []);
        await resolveBrowserReferences(live);
        expandStorageReferences(live, Object.entries(localCacheManager.getManifest()?.assets || {}).map(([id, asset]) => [id, asset.fileName, asset.remoteUrl || '']));
        if (live.has('__storage_unresolved_live_blob__') || selected.some(entry => entry.aliases.some(alias => storageReferenceTokens(alias).some(token => live.has(token))))) throw new Error('所选文件正在使用或引用尚未核对，已停止清理，请重新扫描。');
        const check = async () => {
            stopped(options); assertStorageIdle();
            if (getCanvasStoreVersion() !== version || scan.root !== await getResolvedCacheRootAbsolutePath() || (scan.area === 'cloud' && scan.scope !== scopeKey(loadMediaHostingOssConfig()))) throw new Error('画布或存储配置已变化，已停止清理，请重新扫描。');
        };
        await check();
        if (scan.area === 'local') {
            const diskFiles = selected.filter(entry => !entry.browser);
            const paths = diskFiles.length ? await invoke<string[]>('storage_delete_local', { path: scan.root, files: diskFiles.map(entry => ({ path: entry.path, size: entry.size, modified: entry.modified, aliases: entry.aliases })), extraReferences: [...live] }) : [];
            deleted.push(...paths);
            await localCacheManager.forgetDeletedStorageFiles(paths);
            for (const entry of selected.filter(entry => entry.browser)) {
                await check();
                await deleteBrowserEntry(entry);
                deleted.push(entry.path);
            }
        } else {
            const { forgetGlobalOssUploadKeys } = await import('./globalOssUploadDedup');
            await forgetGlobalOssUploadKeys(selected.map(entry => entry.path));
            for (const entry of selected) {
                await check();
                options.onProgress?.(`正在删除云端文件 ${deleted.length + 1} / ${selected.length}…`);
                const cfg = loadMediaHostingOssConfig();
                await invoke('storage_delete_cloud', { args: cloudArgs(cfg, getMaterialRootPrefix(cfg)), file: { key: entry.path, size: entry.size, modified: entry.modified, etag: entry.etag },
                    legacyMediaChecked: !!current.get(entry.path)?.legacy && fresh.complete, protectedPrefixes: fresh.cloudReview?.projectPrefixes || [] });
                deleted.push(entry.path);
            }
        }
        return outcome();
    } catch (error) {
        if (deleted.length && fresh) return outcome(`已删除 ${deleted.length} 项，其余已停止。${error instanceof Error ? error.message : '清理失败。'}`);
        throw error;
    } finally { endStorageTransaction(); }
}
