import { assertMediaHostingBackupReady, isMediaHostingNotFoundError, mediaHostingDeleteObject, mediaHostingGetBytes, mediaHostingListObjectKeys, mediaHostingPutBytes } from '../../utils/mediaHostingBackupStorage';
import { buildProjectOssRootPrefix, loadProjectOssBackupSettings } from '../../utils/projectOssBackup';
import { getMediaHostingProvider, loadMediaHostingOssConfig } from '../../utils/mediaHostingOss';
import { listLocalLibrary, readLibraryRecord, writeLibraryRecord } from './contentLibraryDb';
import { libraryAssetCount, libraryHash, packLibraryMedia } from './contentLibraryMedia';
import { isTeachingVisible, teachingTag } from '../../utils/teachingMode';
import { CONTENT_KINDS, contentSourceId, contentSummary, type ContentKind, type LibraryArchive, type LibraryContent, type LibraryMeta, type LibraryRecord } from './contentLibraryTypes';

const idPattern = /^entry_[a-z0-9-]+$/;
const revisionPattern = /^[a-z0-9-]+$/;
const hashPattern = /^[a-f0-9]{64}$/;
const json = (value: unknown) => new TextEncoder().encode(JSON.stringify(value));
const parse = (bytes: Uint8Array): unknown => JSON.parse(new TextDecoder().decode(bytes));
export function libraryCloudScope(): string {
    const cfg = loadMediaHostingOssConfig();
    return [getMediaHostingProvider(cfg), cfg.endpoint, cfg.bucket, cfg.cloudinaryCloudName, cfg.qiniuDomain, loadProjectOssBackupSettings().folderName].join('|');
}
function cloudContext() {
    const cfg = assertMediaHostingBackupReady();
    return { cfg, root: `${buildProjectOssRootPrefix(cfg, loadProjectOssBackupSettings().folderName)}library/`, scope: libraryCloudScope() };
}
function validMeta(value: unknown): value is LibraryMeta {
    if (!value || typeof value !== 'object') return false;
    const meta = value as LibraryMeta;
    return idPattern.test(meta.id) && CONTENT_KINDS.includes(meta.kind) && revisionPattern.test(meta.revision)
        && typeof meta.name === 'string' && typeof meta.sourceId === 'string' && Number.isFinite(meta.updatedAt)
        && typeof meta.summary === 'string' && Array.isArray(meta.incomplete);
}
function cloudMeta(meta: LibraryMeta): LibraryMeta {
    const { cloudScope: _scope, cloudRevision: _revision, cloudError: _error, sourceStamp: _stamp, ...portable } = meta;
    return portable;
}
async function getJson(key: string, context: ReturnType<typeof cloudContext>): Promise<unknown | undefined> {
    try { return parse(await mediaHostingGetBytes(key, context.cfg)); }
    catch (error) { if (isMediaHostingNotFoundError(error)) return undefined; throw error; }
}

export async function saveLocalContent(content: LibraryContent, name: string, options: { copy?: boolean; sourceStamp?: string; progress?: (message: string) => void } = {}): Promise<LibraryRecord> {
    const sourceId = contentSourceId(content);
    const existing = !options.copy ? (await listLocalLibrary()).find(meta => meta.kind === content.kind && meta.sourceId === sourceId) : undefined;
    const packed = await packLibraryMedia(content, options.progress);
    const keepPrevious = !!existing && !existing.incomplete.length && !!packed.incomplete.length;
    const meta: LibraryMeta = {
        ...(existing ? { teaching: existing.teaching } : teachingTag()),
        id: (!keepPrevious && existing?.id) || `entry_${crypto.randomUUID()}`, kind: content.kind, name: (name.trim() || '未命名内容') + (keepPrevious ? '（未完成）' : ''), sourceId: options.copy || keepPrevious ? `copy:${sourceId}:${crypto.randomUUID()}` : sourceId,
        revision: crypto.randomUUID(), updatedAt: Date.now(), ...contentSummary(content),
        assetCount: libraryAssetCount(packed.content, packed.assets.length), bytes: packed.assets.reduce((sum, asset) => sum + asset.size, 0), incomplete: packed.incomplete,
        sourceStamp: options.copy || keepPrevious ? undefined : options.sourceStamp, cloudRevision: keepPrevious ? undefined : existing?.cloudRevision, cloudScope: keepPrevious ? undefined : existing?.cloudScope,
    };
    const record: LibraryRecord = { version: 1, meta, ...packed };
    await writeLibraryRecord(record);
    return record;
}

async function cloudTypeIndex(kind: ContentKind, context: ReturnType<typeof cloudContext>): Promise<LibraryMeta[]> {
    const prefix = `${context.root}${kind}/`;
    try {
        const listed = await mediaHostingListObjectKeys(prefix, context.cfg, { delimiter: '/' });
        const ids = new Set([...listed.keys, ...listed.prefixes].filter(key => key.startsWith(prefix)).map(key => key.slice(prefix.length).split('/')[0]).filter(id => idPattern.test(id)));
        const entries: LibraryMeta[] = [];
        for (const id of ids) {
            const meta = await getJson(`${prefix}${id}/meta.json`, context);
            if (validMeta(meta) && meta.kind === kind && meta.id === id) entries.push(meta);
        }
        return entries;
    } catch (listingError) {
        const index = await getJson(`${prefix}index.json`, context);
        if (index === undefined) return [];
        if (!Array.isArray(index)) throw listingError;
        const entries: LibraryMeta[] = [];
        for (const item of index.filter(validMeta)) {
            if (item.kind !== kind) continue;
            // An index entry alone is never proof of a committed archive.
            const meta = await getJson(`${prefix}${item.id}/meta.json`, context);
            if (validMeta(meta) && meta.id === item.id && meta.kind === kind) entries.push(meta);
        }
        return entries;
    }
}
export async function listCloudLibrary(): Promise<LibraryMeta[]> {
    const context = cloudContext();
    const all = await Promise.all(CONTENT_KINDS.map(kind => cloudTypeIndex(kind, context)));
    return all.flat().filter(isTeachingVisible).map(meta => ({ ...meta, cloudScope: context.scope, cloudRevision: meta.revision })).sort((a, b) => b.updatedAt - a.updatedAt);
}
const uploading = new Set<string>();
export async function uploadLibrary(id: string, progress: (message: string) => void = () => {}): Promise<void> {
    const context = cloudContext();
    if (uploading.has(id)) throw new Error('这份内容正在上传');
    uploading.add(id);
    let record: LibraryRecord | undefined;
    try {
        record = await readLibraryRecord(id);
        if (record.meta.incomplete.length) throw new Error(`有 ${record.meta.incomplete.length} 项素材未保存，请回原会话重新保存`);
        const prefix = `${context.root}${record.meta.kind}/${id}/`;
        const previous = await getJson(`${prefix}meta.json`, context);
        const expected = record.meta.cloudScope === context.scope ? record.meta.cloudRevision : undefined;
        if (validMeta(previous) && previous.revision !== expected && previous.revision !== record.meta.revision) throw new Error('云端已有不同版本，请先下载查看，或将当前内容另存为副本');
        const previousArchive = validMeta(previous) ? await getJson(`${prefix}snapshots/${previous.revision}.json`, context) as LibraryArchive | undefined : undefined;
        const existingAssets = new Set(previousArchive?.assets?.map(asset => asset.id) || []);
        let completed = 0;
        for (const asset of record.assets) {
            progress(`上传素材 ${++completed} / ${record.assets.length}`);
            if (existingAssets.has(asset.id)) continue;
            const blob = record.blobs[asset.id];
            if (!blob || blob.size !== asset.size) throw new Error('本地素材不完整，请重新保存');
            await mediaHostingPutBytes(`${prefix}assets/${asset.id}`, new Uint8Array(await blob.arrayBuffer()), 'application/octet-stream', context.cfg);
        }
        const archive: LibraryArchive = { version: 1, meta: cloudMeta(record.meta), content: record.content, assets: record.assets };
        progress('提交云端存档');
        await mediaHostingPutBytes(`${prefix}snapshots/${record.meta.revision}.json`, json(archive), 'application/json', context.cfg);
        // Read again after media upload to avoid silently overwriting a newer remote save.
        const current = await getJson(`${prefix}meta.json`, context);
        if (validMeta(current) && current.revision !== (validMeta(previous) ? previous.revision : undefined) && current.revision !== record.meta.revision) throw new Error('上传期间云端版本已变化，本地存档已保留');
        await mediaHostingPutBytes(`${prefix}meta.json`, json(archive.meta), 'application/json', context.cfg);
        const index = await cloudTypeIndex(record.meta.kind, context);
        await mediaHostingPutBytes(`${context.root}${record.meta.kind}/index.json`, json([...index.filter(meta => meta.id !== id), archive.meta]), 'application/json', context.cfg);
        const latest = await readLibraryRecord(id);
        await writeLibraryRecord({ ...latest, meta: { ...latest.meta, cloudRevision: record.meta.revision, cloudScope: context.scope, cloudError: undefined } });
        if (typeof window !== 'undefined') window.dispatchEvent(new Event('studio-content-library-cloud-changed'));
    } catch (error) {
        if (record) {
            const latest = await readLibraryRecord(id);
            await writeLibraryRecord({ ...latest, meta: { ...latest.meta, cloudError: error instanceof Error ? error.message : '云端上传失败' } });
        }
        throw error;
    } finally { uploading.delete(id); }
}

export async function downloadLibrary(meta: LibraryMeta, progress: (message: string) => void = () => {}): Promise<LibraryRecord> {
    if (!validMeta(meta)) throw new Error('不支持的云端存档');
    const context = cloudContext();
    if (meta.cloudScope && meta.cloudScope !== context.scope) throw new Error('云端配置已改变，请刷新后重试');
    const downloadedSource = `download:${context.scope}:${meta.id}:${meta.revision}`;
    const priorCopy = (await listLocalLibrary()).find(item => item.sourceId === downloadedSource && item.revision === meta.revision);
    if (priorCopy) return readLibraryRecord(priorCopy.id);
    const prefix = `${context.root}${meta.kind}/${meta.id}/`;
    const value = await getJson(`${prefix}snapshots/${meta.revision}.json`, context) as LibraryArchive | undefined;
    if (value?.version !== 1 || !validMeta(value.meta) || value.meta.id !== meta.id || value.meta.revision !== meta.revision || value.content?.kind !== meta.kind || !Array.isArray(value.assets)) throw new Error('存档格式无效或版本不受支持');
    const blobs: Record<string, Blob> = {};
    for (const asset of value.assets) {
        if (!hashPattern.test(asset.id) || !Number.isFinite(asset.size) || typeof asset.mime !== 'string') throw new Error('素材清单无效');
        progress(`下载素材 ${Object.keys(blobs).length + 1} / ${value.assets.length}`);
        const bytes = await mediaHostingGetBytes(`${prefix}assets/${asset.id}`, context.cfg);
        const blob = new Blob([new Uint8Array(bytes)], { type: asset.mime });
        if (blob.size !== asset.size || await libraryHash(blob) !== asset.id) throw new Error('云端素材校验失败，本地原存档未改动');
        blobs[asset.id] = blob;
    }
    const local = (await listLocalLibrary()).find(item => item.id === meta.id);
    const conflict = local && local.revision !== meta.revision;
    const record: LibraryRecord = { ...value, blobs, meta: { ...value.meta, ...(conflict ? { id: `entry_${crypto.randomUUID()}`, name: `${meta.name}（云端副本）`, sourceId: downloadedSource } : {}), cloudRevision: conflict ? undefined : meta.revision, cloudScope: conflict ? undefined : context.scope } };
    await writeLibraryRecord(record);
    return record;
}
export async function deleteCloudLibrary(meta: LibraryMeta): Promise<void> {
    if (!validMeta(meta)) throw new Error('无效的存档');
    const context = cloudContext();
    if (meta.cloudScope && meta.cloudScope !== context.scope) throw new Error('云端配置已改变，请刷新后重试');
    const prefix = `${context.root}${meta.kind}/${meta.id}/`;
    const current = await getJson(`${prefix}meta.json`, context);
    if (validMeta(current) && current.revision !== meta.revision) throw new Error('云端版本已变化，请刷新后重新确认');
    // Delete the commit marker first. Failed cleanup cannot resurrect a half-deleted entry.
    await mediaHostingDeleteObject(`${prefix}meta.json`, context.cfg);
    const index = await cloudTypeIndex(meta.kind, context);
    await mediaHostingPutBytes(`${context.root}${meta.kind}/index.json`, json(index.filter(item => item.id !== meta.id)), 'application/json', context.cfg);
    const objects = await mediaHostingListObjectKeys(prefix, context.cfg);
    for (const key of objects.keys) if (key.startsWith(prefix)) await mediaHostingDeleteObject(key, context.cfg);
    const local = await readLibraryRecord(meta.id).catch(() => undefined);
    if (local?.meta.cloudScope === context.scope) await writeLibraryRecord({ ...local, meta: { ...local.meta, cloudRevision: undefined, cloudScope: undefined } });
    if (typeof window !== 'undefined') window.dispatchEvent(new Event('studio-content-library-cloud-changed'));
}
