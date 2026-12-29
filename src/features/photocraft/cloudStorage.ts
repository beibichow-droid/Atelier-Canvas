import type { HistoryItem } from '../../types';
import { assetStore } from '../../utils/assetStore';
import { getMediaHostingProvider, loadMediaHostingOssConfig } from '../../utils/mediaHostingOss';
import { assertMediaHostingBackupReady, buildMediaHostingPublicUrl, isMediaHostingBackupConfigured, isMediaHostingNotFoundError, mediaHostingGetBytes, mediaHostingListObjectKeys, mediaHostingPutBytes } from '../../utils/mediaHostingBackupStorage';
import { addDeletedHistoryIds, addDeletedHistoryUrls, filterDeletedHistoryItems, loadAllHistoryPages, persistHistoryToStorage } from '../../utils/historyPersistence';
import { isTauriApp } from '../../utils/environment';
import { generateThumbnail } from '../../utils/thumbnailGenerator';
import { getFullBlobForDisplayUrl } from '../../utils/helpers';
import { fetchMediaUrlAsBlobForChat } from '../../utils/chatLocalMedia';

export const PHOTOCRAFT_CLOUD_ROOT = 'PS/';
export const PHOTOCRAFT_RECORDS_CHANGED = 'atelier-photocraft-records-changed';
type CloudProject = NonNullable<HistoryItem['photoCraftCloudProject']>;
const validId = /^[a-zA-Z0-9_-]{1,160}$/;
const encoder = new TextEncoder();

export function photoCraftCloudScope(cfg = loadMediaHostingOssConfig()): string {
    return [getMediaHostingProvider(cfg), cfg.endpoint, cfg.bucket, cfg.cloudinaryCloudName, cfg.qiniuDomain].join('|');
}
async function digest(bytes: Uint8Array): Promise<string> {
    const hash = await crypto.subtle.digest('SHA-256', new Uint8Array(bytes));
    return Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, '0')).join('');
}
function validProject(value: CloudProject, id: string): boolean {
    return validId.test(id) && value.key === `${PHOTOCRAFT_CLOUD_ROOT}projects/${id}/project.pcraft`
        && /^[a-f0-9]{64}$/.test(value.sha256) && Number.isSafeInteger(value.size) && value.size > 0 && value.size <= 256 * 1024 * 1024;
}
function parseRecord(bytes: Uint8Array, id: string, scope: string): { item: HistoryItem; deleted: boolean } {
    const parsed = JSON.parse(new TextDecoder().decode(bytes));
    const item = parsed?.item as HistoryItem;
    if (parsed?.version !== 1 || !item || item.id !== id || item.studioTool !== 'photocraft' || item.type !== 'image'
        || !item.photoCraftCloudProject || !validProject(item.photoCraftCloudProject, id)
        || item.photoCraftCloudProject.scope !== scope) throw new Error('PS 云端记录格式无效');
    return { item, deleted: parsed.deleted === true };
}

/** Older canvas nodes only carry the local project ID; their newly uploaded record has the cloud reference. */
export async function findCloudPhotoCraftProject(assetId: string): Promise<CloudProject | undefined> {
    if (!assetId.startsWith('local_photocraft_') || !isMediaHostingBackupConfigured()) return;
    const id = assetId.slice('local_photocraft_'.length);
    if (!validId.test(id)) return;
    const cfg = assertMediaHostingBackupReady();
    try {
        return parseRecord(await mediaHostingGetBytes(`${PHOTOCRAFT_CLOUD_ROOT}records/${id}.json`, cfg), id, photoCraftCloudScope(cfg)).item.photoCraftCloudProject;
    } catch (error) {
        if (isMediaHostingNotFoundError(error)) return;
        throw error;
    }
}

/** Publish the record last. Per-version records avoid cross-computer index overwrites. */
export async function uploadPhotoCraftProject(item: HistoryItem, project: Uint8Array, image: Blob): Promise<HistoryItem> {
    const cfg = assertMediaHostingBackupReady();
    const scope = photoCraftCloudScope(cfg);
    if (!validId.test(item.id) || !project.length || project.length > 256 * 1024 * 1024) throw new Error('PS 图层工程大小或记录 ID 无效');
    const root = `${PHOTOCRAFT_CLOUD_ROOT}projects/${item.id}/`;
    const cloud: CloudProject = { key: `${root}project.pcraft`, scope, size: project.length, sha256: await digest(project) };
    const imageUrl = URL.createObjectURL(image);
    let thumb: Uint8Array;
    try { thumb = new Uint8Array(await (await fetch(await generateThumbnail(imageUrl))).arrayBuffer()); }
    finally { URL.revokeObjectURL(imageUrl); }
    await mediaHostingPutBytes(cloud.key, project, 'application/x-photocraft', cfg);
    await mediaHostingPutBytes(`${root}preview.png`, new Uint8Array(await image.arrayBuffer()), 'image/png', cfg);
    await mediaHostingPutBytes(`${root}thumbnail.jpg`, thumb, 'image/jpeg', cfg);
    const url = buildMediaHostingPublicUrl(cfg, `${root}preview.png`, 'image/png');
    const thumbnail = buildMediaHostingPublicUrl(cfg, `${root}thumbnail.jpg`, 'image/jpeg');
    // Only portable metadata goes to OSS; never include transient blob URLs or local file paths.
    const saved: HistoryItem = { id: item.id, type: 'image', status: 'completed', progress: 100,
        prompt: item.prompt, modelName: 'PhotoCraft · PS', timestamp: item.timestamp, time: item.time,
        width: item.width, height: item.height, studioTool: 'photocraft',
        photoCraftProjectAssetId: item.photoCraftProjectAssetId || `local_photocraft_${item.id}`,
        photoCraftCloudProject: cloud, url: thumbnail, thumbnailUrl: thumbnail, originalUrl: url,
        _globalOssUrlOnly: true, ossUploaded: true, _ossRemoteUrl: url, _ossThumbnailUrl: thumbnail };
    if (photoCraftCloudScope() !== scope) throw new Error('图床配置已切换，请重新保存 PS 工程');
    await mediaHostingPutBytes(`${PHOTOCRAFT_CLOUD_ROOT}records/${item.id}.json`, encoder.encode(JSON.stringify({ version: 1, item: saved })), 'application/json', cfg);
    return saved;
}

export async function downloadPhotoCraftProject(cloud: CloudProject, assetId: string): Promise<Blob> {
    const cfg = assertMediaHostingBackupReady();
    const id = cloud.key.split('/')[2] || '';
    if (!validProject(cloud, id)) throw new Error('PS 云端工程记录无效');
    if (cloud.scope !== photoCraftCloudScope(cfg)) throw new Error('请切换到保存此 PS 工程时使用的图床配置');
    const bytes = await mediaHostingGetBytes(cloud.key, cfg);
    if (bytes.length !== cloud.size || await digest(bytes) !== cloud.sha256) throw new Error('PS 云端工程校验失败，请重试下载');
    if (photoCraftCloudScope() !== cloud.scope) throw new Error('图床配置已切换，请重新打开工程');
    const blob = new Blob([new Uint8Array(bytes)], { type: 'application/x-photocraft' });
    await assetStore.init();
    if (!await assetStore.saveBlobAsset(assetId, blob, 'file://photocraft/project.pcraft', 'local')) throw new Error('云端工程已下载，但本地缓存写入失败，请检查缓存目录');
    return blob;
}

export async function listCloudPhotoCraftRecords(): Promise<HistoryItem[]> {
    const cfg = assertMediaHostingBackupReady(), scope = photoCraftCloudScope(cfg);
    const prefix = `${PHOTOCRAFT_CLOUD_ROOT}records/`;
    const listed = await mediaHostingListObjectKeys(prefix, cfg);
    const records: { item: HistoryItem; deleted: boolean }[] = [];
    // Bounded batches prevent a large library from flooding native IPC.
    const keys = listed.keys.filter(key => key.startsWith(prefix) && validId.test(key.slice(prefix.length, -5)) && key.endsWith('.json'));
    for (let i = 0; i < keys.length; i += 6) {
        records.push(...await Promise.all(keys.slice(i, i + 6).map(async key => {
            return parseRecord(await mediaHostingGetBytes(key, cfg), key.slice(prefix.length, -5), scope);
        })));
    }
    if (photoCraftCloudScope() !== scope) throw new Error('图床配置已切换，请刷新 PS 列表');
    const deleted = filterDeletedHistoryItems(records.filter(record => record.deleted).map(record => record.item));
    if (deleted.length) {
        addDeletedHistoryIds(deleted.map(item => item.id)); addDeletedHistoryUrls(deleted);
        window.dispatchEvent(new Event(PHOTOCRAFT_RECORDS_CHANGED));
    }
    return filterDeletedHistoryItems(records.filter(record => !record.deleted).map(record => record.item));
}

export async function loadPhotoCraftRecords(): Promise<{ items: HistoryItem[]; error?: string }> {
    const local = filterDeletedHistoryItems((await loadAllHistoryPages({ mediaType: 'image' })).items.filter(item => item.studioTool === 'photocraft'));
    if (!isMediaHostingBackupConfigured()) return { items: local };
    try {
        const cloud = await listCloudPhotoCraftRecords();
        // SQL stays the local authority; cloud records can rebuild it on a new computer.
        if (cloud.length) await persistHistoryToStorage(cloud, { force: true, requireSql: isTauriApp() });
        return { items: filterDeletedHistoryItems([...new Map([...local, ...cloud].map(item => [item.id, item])).values()]) };
    } catch (error) {
        return { items: local, error: error instanceof Error ? error.message : String(error) };
    }
}

/** Remove the listing, retaining files needed by existing canvas references. */
export async function deletePhotoCraftRecord(item: HistoryItem): Promise<void> {
    if (item.studioTool !== 'photocraft' || !validId.test(item.id)) throw new Error('PS 工程记录无效');
    if (item.photoCraftCloudProject) {
        const cfg = assertMediaHostingBackupReady(), scope = photoCraftCloudScope(cfg);
        if (item.photoCraftCloudProject.scope !== scope) throw new Error('请切换到保存此 PS 工程时使用的图床配置');
        const key = `${PHOTOCRAFT_CLOUD_ROOT}records/${item.id}.json`;
        const record = parseRecord(await mediaHostingGetBytes(key, cfg), item.id, scope);
        await mediaHostingPutBytes(key, encoder.encode(JSON.stringify({ version: 1, item: record.item, deleted: true })), 'application/json', cfg);
    }
    addDeletedHistoryIds([item.id]); addDeletedHistoryUrls([item]);
    window.dispatchEvent(new Event(PHOTOCRAFT_RECORDS_CHANGED));
}

export async function backUpLocalPhotoCraftRecord(item: HistoryItem): Promise<void> {
    if (!item.photoCraftProjectAssetId) throw new Error('此记录没有图层工程');
    const project = await assetStore.getAssetBlob(item.photoCraftProjectAssetId);
    if (!project?.size) throw new Error('本地图层工程已丢失，无法补传，请先恢复原缓存');
    const imageUrl = item.originalUrl || item._ossRemoteUrl || item.url;
    const image = await getFullBlobForDisplayUrl(imageUrl, item._assetId) || await fetchMediaUrlAsBlobForChat(imageUrl);
    if (!image?.size) throw new Error('预览原图不可用，请检查素材缓存');
    const saved = await uploadPhotoCraftProject(item, new Uint8Array(await project.arrayBuffer()), image);
    await persistHistoryToStorage([saved], { force: true, requireSql: isTauriApp() });
    window.dispatchEvent(new Event(PHOTOCRAFT_RECORDS_CHANGED));
}
