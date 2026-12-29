import { assetStore } from '../../utils/assetStore';
import { localCacheManager } from '../../hooks/useCacheDirectory';
import { fetchMediaUrlAsBlobForChat } from '../../utils/chatLocalMedia';
import { isQiniuPublicHttpUrl } from '../../utils/mediaHostingOss';
import type { LibraryAsset, LibraryContent, LibraryRecord } from './contentLibraryTypes';
import type { CanvasNode } from '../../types';
import { readChatDocumentSource, saveChatDocumentSource } from '../../utils/chatDocumentPreview';

const URL_TOKEN = 'library-media:';
const ID_TOKEN = 'library-id:';
const mediaKeys = /^(url|originalUrl|fullUrl|thumbUrl|thumbnailUrl|ossRemoteUrl|ossThumbnailUrl|videoPosterUrl|videoPoster|audioUrl|videoUrl|imageUrl|image|maskContent|selectedPreviewImage|selectedPreviewVideo|_ossRemoteUrl|_ossOriginalUrl|_ossThumbnailUrl|localCacheUrl|preview)$/;
const dispensableMedia = /^(preview|thumbUrl|thumbnailUrl|ossThumbnailUrl|_ossThumbnailUrl|videoPosterUrl|videoPoster|localCacheUrl)$/;

/** App OSS / 图床公网链。 */
function isDurableOssLink(url: string): boolean {
    const value = String(url || '').trim();
    if (!/^https?:\/\//i.test(value)) return false;
    if (/aliyuncs\.com/i.test(value) || /res\.cloudinary\.com/i.test(value) || /qiniucdn\.com/i.test(value) || /clouddn\.com/i.test(value)) return true;
    if (/\/canvas-materials\/(?:images|thumbnails|videos|Music)\//i.test(value)) return true;
    return typeof isQiniuPublicHttpUrl === 'function' && isQiniuPublicHttpUrl(value);
}
function isListCover(url: string): boolean {
    return /\/thumbnails\//i.test(url) || /-list\.(webp|jpe?g|png)(?:$|\?)/i.test(url);
}
function ossCanonical(object: Record<string, unknown>): string | undefined {
    const values: unknown[] = [object._ossRemoteUrl, object.ossRemoteUrl, object.originalUrl, object.fullUrl, object.audioUrl, object.videoUrl, object.imageUrl, object.url, object.content];
    if (Array.isArray(object.mjImages)) values.push(...object.mjImages);
    if (Array.isArray(object.images)) values.push(...object.images);
    const links = values.filter((item): item is string => typeof item === 'string' && isDurableOssLink(item));
    return links.find(link => !isListCover(link)) || (object._globalOssUrlOnly ? links[0] : undefined);
}
const mediaLists = /^(nodes|history|files|frames|selectedKeyframes|generatedImages|generationVersions|images|mjImages|mjThumbnails|batchImages|previewMjImages|previewMjVideos|threeDFiles|image_url|video_url)$/;
const assetKeys = /^(assetId|previewAssetId|_assetId|_audioAssetId|_thumbnailAssetId|_documentAssetId|_contentAssetId|_localCacheAssetId|_localCachePrimaryAssetId|_selectedImageAssetId|_selectedVideoAssetId)$/;
const secrets = /^(apiKey|key|globalApiKey|accessKeyId|accessKeySecret|authorization|password|secret|token|apiConfig|codexThreadId)$/i;
const isSource = (value: string) => /^(https?:|data:|blob:|asset:|local-asset:|content_ref:)/i.test(value);

export async function libraryHash(blob: Blob): Promise<string> {
    return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', await blob.arrayBuffer())), byte => byte.toString(16).padStart(2, '0')).join('');
}
export function portableContent<T>(value: T): T {
    return JSON.parse(JSON.stringify(value, (key, item) => secrets.test(key) ? undefined : item)) as T;
}
async function originalAsset(id: string): Promise<Blob | null> {
    const blob = await assetStore.getAssetBlob(id);
    if (blob) return blob;
    await localCacheManager.ensureRestored();
    return (await localCacheManager.readAsset(id).catch(() => null))?.blob || null;
}

/** Only media fields are resolved. URLs in prompts, messages and tool output stay text. */
export async function packLibraryMedia(input: LibraryContent, progress: (message: string) => void = () => {}) {
    const content = portableContent(input);
    const blobs: Record<string, Blob> = {};
    const assets: LibraryAsset[] = [];
    const incomplete: string[] = [];
    const resolved = new Map<string, string>();
    const keepOssLinks = input.kind === 'harness';
    async function keep(blob: Blob): Promise<string> {
        const id = await libraryHash(blob);
        if (!blobs[id]) { blobs[id] = blob; assets.push({ id, size: blob.size, mime: blob.type || 'application/octet-stream' }); }
        return id;
    }
    async function source(value: string): Promise<string> {
        if (resolved.has(value)) return resolved.get(value)!;
        if (keepOssLinks && isDurableOssLink(value)) { resolved.set(value, value); return value; }
        if (value.startsWith('content_ref:')) {
            const { contentStore } = await import('../../utils/contentStore');
            const stored = await contentStore.get(value.slice('content_ref:'.length));
            if (!stored || stored === value) throw new Error('原素材引用已失效');
            const token = await source(stored); resolved.set(value, token); return token;
        }
        const localId = value.startsWith('local-asset:') ? value.replace(/^local-asset:(\/\/)?/, '') : '';
        const blob = localId ? await originalAsset(localId) : await fetchMediaUrlAsBlobForChat(value);
        if (!blob || !blob.size && /^(image|video|audio)\//.test(blob.type)) throw new Error('原文件不可用');
        const token = URL_TOKEN + await keep(blob); resolved.set(value, token); return token;
    }
    async function walk(value: unknown, media = false, path = ''): Promise<unknown> {
        if (Array.isArray(value)) {
            const result: unknown[] = [];
            for (let index = 0; index < value.length; index++) result.push(await walk(value[index], media, `${path}[${index}]`));
            return result;
        }
        if (!value || typeof value !== 'object') {
            if (media && typeof value === 'string' && isSource(value)) {
                try { return await source(value); } catch { incomplete.push(path); }
            }
            return value;
        }
        const object = value as Record<string, unknown>;
        const canonical = keepOssLinks ? ossCanonical(object) : undefined;
        for (const [key, item] of Object.entries(object)) {
            if (assetKeys.test(key) && typeof item === 'string' && item) {
                if (canonical && key !== '_documentAssetId') { delete object[key]; continue; }
                try {
                    const blob = key === '_documentAssetId' ? await readChatDocumentSource({ name: String(object.name || ''), _documentAssetId: item }) : await originalAsset(item);
                    if (blob) {
                        const id = await keep(blob); object[key] = ID_TOKEN + id;
                        if (key === '_documentAssetId') object.url = URL_TOKEN + id;
                        else if (key === '_assetId' || key === '_contentAssetId' || key === 'assetId') {
                            if (typeof object.content === 'string' && isSource(object.content)) { resolved.set(object.content, URL_TOKEN + id); object.content = URL_TOKEN + id; }
                            if (typeof object.url === 'string') resolved.set(object.url, URL_TOKEN + id);
                            if (!object.url && key !== '_contentAssetId') object.url = URL_TOKEN + id;
                        }
                    } else if (key === '_documentAssetId' || ![object.url, object.content, object.originalUrl, object._ossRemoteUrl, object.fullUrl].some(item => typeof item === 'string' && (isSource(item) || item.startsWith(URL_TOKEN)))) incomplete.push(`${path}.${key}`);
                    else delete object[key];
                } catch { incomplete.push(`${path}.${key}`); }
            }
        }
        for (const [key, item] of Object.entries(object)) {
            if (assetKeys.test(key)) continue;
            if (/_libraryMedia/.test(key)) { delete object[key]; continue; }
            if (canonical && /AssetIds$/.test(key)) { delete object[key]; continue; }
            if (canonical && Array.isArray(item) && /thumb|preview|Poster/i.test(key)) {
                const links = item.filter((entry): entry is string => typeof entry === 'string' && isDurableOssLink(entry));
                if (links.length) object[key] = links; else delete object[key];
                continue;
            }
            if (/AssetIds$/.test(key) && Array.isArray(item)) {
                object[key] = await Promise.all(item.map(async id => {
                    if (typeof id !== 'string') return null;
                    const blob = await originalAsset(id);
                    return blob ? ID_TOKEN + await keep(blob) : null;
                }));
                continue;
            }
            if (typeof item === 'string' && (mediaKeys.test(key) && media || key === 'content' && media && !('role' in object)) && isSource(item)) {
                if (keepOssLinks && isDurableOssLink(item)) continue;
                if (canonical) {
                    if (dispensableMedia.test(key)) delete object[key];
                    else object[key] = canonical;
                    continue;
                }
                progress(`整理素材 ${assets.length + 1}`);
                try { object[key] = await source(item); } catch {
                    if (dispensableMedia.test(key) && [object.url, object.content, object.originalUrl, object.fullUrl, object._ossRemoteUrl].some(candidate => typeof candidate === 'string' && candidate !== item && (isSource(candidate) || candidate.startsWith(URL_TOKEN)))) delete object[key];
                    else incomplete.push(`${path}.${key}`);
                }
            } else if (item && typeof item === 'object') object[key] = await walk(item, media || mediaLists.test(key), `${path}.${key}`);
        }
        return object;
    }
    await walk(content);
    return { content, blobs, assets, incomplete: [...new Set(incomplete)] };
}

/** Embedded blobs plus distinct OSS originals. Thumbnails and repeated fields count once. */
export function libraryAssetCount(content: LibraryContent, blobs: number): number {
    if (content.kind !== 'harness') return blobs;
    const urls = new Set<string>();
    const visit = (value: unknown, media: boolean): void => {
        if (Array.isArray(value)) {
            for (const item of value) {
                if (media && typeof item === 'string' && isDurableOssLink(item) && !isListCover(item)) urls.add(item);
                else if (item && typeof item === 'object') visit(item, media);
            }
            return;
        }
        if (!value || typeof value !== 'object') return;
        const record = value as Record<string, unknown>;
        for (const [key, child] of Object.entries(record)) {
            if (key === 'apiHistory' || key === 'executions' || key === 'contextLog' || dispensableMedia.test(key) || key === 'mjThumbnails') continue;
            if (key === 'content' && 'role' in record) continue;
            if (typeof child === 'string') {
                if ((mediaKeys.test(key) && media || key === 'content' && media) && isDurableOssLink(child) && !isListCover(child)) urls.add(child);
            } else visit(child, media || mediaLists.test(key));
        }
    };
    visit(content, false);
    return blobs + urls.size;
}

export async function unpackLibraryMedia(record: LibraryRecord): Promise<LibraryContent> {
    if (record.meta.incomplete.length) throw new Error('存档有未保存的素材，请回到原会话重新保存后再恢复');
    for (const asset of record.assets) {
        const blob = record.blobs[asset.id];
        if (!blob || blob.size !== asset.size || await libraryHash(blob) !== asset.id) throw new Error('存档素材不完整，请重新下载');
        if (!await assetStore.saveBlobAsset(`library_${asset.id}`, blob, '', 'local')) throw new Error('素材恢复失败，请检查本地存储空间');
    }
    const content = JSON.parse(JSON.stringify(record.content), (_key, value) => {
        if (typeof value !== 'string') return value;
        if (value.startsWith(URL_TOKEN)) return `local-asset://library_${value.slice(URL_TOKEN.length)}`;
        if (value.startsWith(ID_TOKEN)) return `library_${value.slice(ID_TOKEN.length)}`;
        return value;
    });
    const annotate = async (value: unknown): Promise<void> => {
        if (!value || typeof value !== 'object') return;
        if (Array.isArray(value)) { for (const item of value) await annotate(item); return; }
        const object = value as Record<string, unknown>;
        const settings = object.settings as Record<string, unknown> | undefined;
        const remoteOss = [settings?._ossRemoteUrl, object._ossRemoteUrl, object.ossRemoteUrl, object.originalUrl, object.fullUrl, object.url, object.content, ...(Array.isArray(object.mjImages) ? object.mjImages : [])].some(item => typeof item === 'string' && isDurableOssLink(item));
        const original = [settings?._ossRemoteUrl, object._ossRemoteUrl, object.ossRemoteUrl, object.originalUrl, object.fullUrl, object.url, object.content].find(item => typeof item === 'string' && item.startsWith('local-asset://library_')) as string | undefined;
        if (!remoteOss || original) { for (const key of ['_globalOssUrlOnly', 'preferDisplayUrls', 'ossUploaded', '_ossUrlOnlyMode', '_ossUploading']) delete object[key]; }
        else { delete object.preferDisplayUrls; delete object._ossUploading; }
        if (original) {
            const id = original.slice('local-asset://'.length);
            if ('x' in object && 'type' in object) object._contentAssetId = id;
            else { object.assetId = id; object._assetId = id; }
            if (object._documentAssetId) await saveChatDocumentSource(String(object._documentAssetId), record.blobs[id.slice('library_'.length)]);
        }
        for (const item of Object.values(object)) await annotate(item);
    };
    await annotate(content);
    if (content.kind === 'generation') content.nodes = content.nodes.map((node: CanvasNode) => ({ ...node, settings: { ...node.settings, _libraryMedia: true } }));
    return content;
}

/** Archive-owned media stays portable in persistence, including when global OSS mode is enabled. */
export function freezeLibraryGenerationNode(node: CanvasNode): CanvasNode {
    const urls = (node.settings?._libraryMediaUrls || {}) as Record<string, string>;
    return JSON.parse(JSON.stringify(node, (key, value) => key === '_libraryMediaUrls' ? undefined : typeof value === 'string' && urls[value] ? `local-asset://${urls[value]}` : value));
}
export async function hydrateLibraryGenerationNodes(nodes: CanvasNode[]): Promise<CanvasNode[]> {
    const cached = new Map<string, string>();
    const result: CanvasNode[] = [];
    for (const node of nodes) {
        if (!node.settings?._libraryMedia) { result.push(node); continue; }
        const refs = new Set<string>();
        JSON.stringify(node, (_key, value) => { if (typeof value === 'string' && value.startsWith('local-asset://library_')) refs.add(value); return value; });
        for (const value of refs) {
            const id = value.slice('local-asset://'.length);
            const url = cached.get(value) || await assetStore.getAssetUrl(id);
            if (!url) throw new Error('存档素材缓存不存在，请从项目库重新恢复');
            cached.set(value, url);
        }
        const restored: CanvasNode = JSON.parse(JSON.stringify(node), (_key, value) => typeof value === 'string' ? cached.get(value) || value : value);
        restored.settings = { ...restored.settings, _libraryMediaUrls: Object.fromEntries([...refs].map(ref => [cached.get(ref)!, ref.slice('local-asset://'.length)])) };
        result.push(restored);
    }
    return result;
}
