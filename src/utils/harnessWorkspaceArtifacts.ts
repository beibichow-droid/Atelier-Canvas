import * as fs from '@tauri-apps/plugin-fs';
import { join } from '@tauri-apps/api/path';
import type { HistoryItem } from '../types';
import { ensureHarnessDirectory, harnessImportPath } from './harnessSkillImport';
import { emitLocalSkillFileWrite } from './localSkillFileEvents';
import { readLocalOriginalAssetBlob } from './historyLocalAssetResolve';
import { downloadWithFallback } from './tauriDownloader';
import { isTauriAssetProtocolUrl } from './canvasStorageMode';
import { isLocalCacheThumbnailPathOrUrl } from './lightboxDownload';
import { pickHistoryOssOriginalUrl, resolveGlobalOssThumbnailToOriginalUrl, toHistoryOssBareOriginalUrl } from './globalOssMaterial';

const ASSET_FOLDER_TOP = /^(角色|人物|characters?|场景|scenes?|道具|props?|资产|assets?)$/i;

/** 参考图在角色 / 场景 / 道具文件夹里时，成图就落在那个文件夹，不再堆进 outputs。 */
export function harnessAssetOutputDir(paths: readonly (string | undefined)[] | undefined, fallback: string): string {
    for (const raw of paths || []) {
        const rel = String(raw || '').trim().replace(/\\/g, '/').replace(/^\.\//, '');
        if (!rel || /^[a-zA-Z]:/.test(rel) || rel.startsWith('/')) continue;
        const parts = rel.split('/').filter(Boolean);
        if (parts.length >= 2 && ASSET_FOLDER_TOP.test(parts[0])) return `${parts[0]}/${parts[1]}`;
    }
    return fallback;
}

function localAssetIdFromUrl(url: string): string | undefined {
    const raw = url.trim();
    if (!raw.startsWith('local-asset://')) return undefined;
    const id = raw.slice('local-asset://'.length).trim();
    if (!id) return undefined;
    try { return decodeURIComponent(id) || undefined; } catch { return id; }
}

function isHttpUrl(url: string): boolean {
    return /^https?:/i.test(url) && !isTauriAssetProtocolUrl(url);
}

/** 画布用来显示的公网地址，含缩略图。原图优先，缩略图只在原图下不到时作副本。 */
function expandHttpUrls(values: unknown[]): string[] {
    const urls: string[] = [];
    for (const value of values) {
        const url = String(value || '').trim();
        if (!isHttpUrl(url)) continue;
        for (const candidate of [url, toHistoryOssBareOriginalUrl(url), resolveGlobalOssThumbnailToOriginalUrl(url)]) {
            if (candidate && isHttpUrl(candidate) && !urls.includes(candidate)) urls.push(candidate);
        }
    }
    return urls;
}

export const HARNESS_WORKSPACE_SAVE = 'atelier-harness-workspace-save';
export function requestHarnessWorkspaceSave(id: string, scope: string): void {
    window.dispatchEvent(new CustomEvent(HARNESS_WORKSPACE_SAVE, { detail: { id, scope } }));
}

export function harnessWorkspaceFromScope(scope: string): string {
    const parts = scope.split(':');
    if (parts.length !== 3 || parts[0] !== 'studio-home') throw new Error('生成记录不属于 Harness 工作区');
    const root = decodeURIComponent(parts[1]);
    if (!root) throw new Error('生成记录没有工作区');
    return root;
}

function imageExtension(bytes: Uint8Array): string {
    if (bytes[0] === 137 && bytes[1] === 80 && bytes[2] === 78 && bytes[3] === 71) return 'png';
    if (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) return 'jpg';
    const head = new TextDecoder().decode(bytes.slice(0, 256));
    if (head.startsWith('RIFF') && head.slice(8, 12) === 'WEBP') return 'webp';
    if (/^GIF8[79]a/.test(head)) return 'gif';
    if (/^\s*(?:<\?xml[^>]*>\s*)?<svg[\s>]/.test(head)) return 'svg';
    if (head.slice(4, 12).startsWith('ftypavif')) return 'avif';
    throw new Error('原图不是可识别的图片文件，未保存');
}

export async function saveHarnessWorkspaceFile(root: string, relative: string, bytes: Uint8Array): Promise<string> {
    const safe = harnessImportPath(relative);
    const slash = safe.lastIndexOf('/');
    const directory = await ensureHarnessDirectory(root, safe.slice(0, slash));
    const name = safe.slice(slash + 1);
    for (let index = 0; index < 100; index++) {
        const candidate = index ? name.replace(/(\.[^.]+)$/, `-${index}$1`) : name;
        const path = await join(directory, candidate);
        if (await fs.exists(path)) {
            const info = await fs.lstat(path);
            if (info.isFile && !info.isSymlink && info.size === bytes.length) {
                const previous = await fs.readFile(path);
                if (previous.every((byte, offset) => byte === bytes[offset])) return `${safe.slice(0, slash)}/${candidate}`;
            }
            continue;
        }
        await fs.writeFile(path, bytes, { createNew: true });
        const written = await fs.readFile(path);
        if (written.length !== bytes.length || !written.every((byte, offset) => byte === bytes[offset])) throw new Error('成果回读校验失败，请重试保存');
        const relPath = `${safe.slice(0, slash)}/${candidate}`;
        emitLocalSkillFileWrite({ rootPath: root, relPath, absPath: path });
        return relPath;
    }
    throw new Error('同名成果过多，请整理工作区后重试');
}

const LOCAL_READ_TIMEOUT_MS = 8000;
/** OSS originals can be large; the backend otherwise retries up to 2 × 120 s before failing. */
const DOWNLOAD_TIMEOUT_MS = 45000;

export async function saveHarnessReferenceImage(root: string, id: string, blob: Blob): Promise<string> {
    if (!blob.size || blob.size > 40 * 1024 * 1024) throw new Error('参考原图为空或超过 40 MB');
    const bytes = new Uint8Array(await blob.arrayBuffer());
    return saveHarnessWorkspaceFile(root, `inputs/bot-references/${harnessImportPath(id)}.${imageExtension(bytes)}`, bytes);
}

function withTimeout<T>(task: Promise<T>, ms: number, message = '操作超时'): Promise<T> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    return Promise.race([task, new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error(message)), ms); })]).finally(() => clearTimeout(timer));
}

export function hasHarnessArtifacts(item: HistoryItem): boolean {
    return item.status === 'completed' || item.status === 'failed' && !!item.url && !!item.harnessImage?.toolbox?.files?.length;
}
export async function saveHarnessImageArtifacts(item: HistoryItem): Promise<string[]> {
    const video = item.type === 'video';
    const audio = item.type === 'audio';
    const model = item.type === '3d';
    const directory = model ? 'outputs/models' : video ? 'outputs/videos' : audio ? 'outputs/audio' : 'outputs/images';
    const metadata = item.harnessImage;
    if (!metadata || !hasHarnessArtifacts(item) || !['image', 'video', 'audio', '3d'].includes(item.type)) throw new Error('素材尚未完成');
    const root = metadata.workspaceRoot || harnessWorkspaceFromScope(metadata.scope);
    if (root.replace(/\\/g, '/').replace(/\/$/, '').toLowerCase() !== harnessWorkspaceFromScope(metadata.scope).toLowerCase()) throw new Error('生成记录与工作区不一致');
    const id = harnessImportPath(item.id);
    if (id.includes('/')) throw new Error('生成记录 ID 无效');
    const listed = !audio && item.mjImages?.length ? item.mjImages : [item.originalUrl || item.audioUrl || item.url];
    const referencePaths = metadata.referenceFiles ?? metadata.referencePaths;
    const outputDirectory = model || video || audio ? directory : harnessAssetOutputDir([metadata.outputDir, ...(referencePaths || [])], directory);
    const paths: string[] = [];
    const displays: Array<{ ossUrl?: string; thumbUrl?: string; file?: string }> = [];
    const slotCount = Math.max(listed.length, item.mjThumbnails?.length || 0, item._mjAssetIds?.length || 0, item._ossRemoteUrl ? 1 : 0);
    for (let index = 0; index < slotCount; index++) {
        let ossOriginal: string | null = null;
        if (index === 0) { try { ossOriginal = pickHistoryOssOriginalUrl(item); } catch { ossOriginal = null; } }
        const originals = expandHttpUrls([ossOriginal, index === 0 ? item._ossRemoteUrl : undefined, index === 0 ? item.originalUrl : undefined, index === 0 ? item.mjOriginalUrl : undefined, item.mjImages?.[index], listed[index], index === 0 ? item.audioUrl : undefined])
            .filter(url => !isLocalCacheThumbnailPathOrUrl(url));
        const thumbs = expandHttpUrls([item.mjThumbnails?.[index], index === 0 ? item._ossThumbnailUrl : undefined, index === 0 ? item.thumbnailUrl : undefined, index === 0 ? item.url : undefined])
            .filter(url => !originals.includes(url));
        const flowHdOriginal = item.flowResultReceipt && metadata.resolution === '2K' && item._globalOssUrlOnly ? item._ossRemoteUrl : undefined;
        const httpUrls = flowHdOriginal ? [flowHdOriginal] : [...originals, ...thumbs];
        const localIds = [item.mjImages?.[index], listed[index], index === 0 ? item.url : undefined].map(value => localAssetIdFromUrl(String(value || '')));
        const assetIds = [item._mjAssetIds?.[index], index === 0 ? item._audioAssetId || item._assetId : undefined, ...localIds].filter((value): value is string => !!value);
        const hint = originals[0] || httpUrls[0];
        let blob: Blob | null = null;
        for (const assetId of flowHdOriginal ? [] : assetIds) {
            blob = await withTimeout(readLocalOriginalAssetBlob(assetId, hint, { allowPreviewFallback: false }), LOCAL_READ_TIMEOUT_MS).catch(() => null);
            if (blob?.size) break;
        }
        if (!blob) {
            let lastError: unknown;
            for (const url of httpUrls) {
                try {
                    blob = await withTimeout(downloadWithFallback(url, DOWNLOAD_TIMEOUT_MS), DOWNLOAD_TIMEOUT_MS + 5000, '下载原图超时，请重试保存');
                    if (blob?.size) break;
                    blob = null;
                } catch (error) {
                    lastError = error;
                    blob = null;
                }
            }
            if (!blob && flowHdOriginal) throw new Error('Flow 的 2K 原图下载失败，请重试保存到工作区');
            if (!blob) {
                const direct = [item.mjImages?.[index], listed[index], index === 0 ? item.url : undefined].map(value => String(value || '').trim())
                    .find(url => url && !url.startsWith('local-asset:') && !isHttpUrl(url) && !isLocalCacheThumbnailPathOrUrl(url));
                if (direct) {
                    const response = await fetch(direct);
                    if (!response.ok) throw new Error(`读取原图失败：${response.status}`);
                    blob = await response.blob();
                }
            }
            if (!blob) {
                if (httpUrls.length) {
                    displays.push({ ossUrl: originals[0] || httpUrls[0], thumbUrl: thumbs[0] || originals[0] || httpUrls[0] });
                    continue;
                }
                if (lastError instanceof Error) throw lastError;
                throw new Error('本地原图不可用，请检查资源缓存后重试保存');
            }
        }
        const bytes = new Uint8Array(await blob.arrayBuffer());
        const head = new TextDecoder().decode(bytes.slice(0, 32));
        const ext = model ? (head.startsWith('glTF') ? 'glb' : '') : audio ? (head.startsWith('RIFF') && head.slice(8,12) === 'WAVE' ? 'wav' : head.startsWith('OggS') ? 'ogg' : head.startsWith('fLaC') ? 'flac' : head.slice(4,8) === 'ftyp' ? 'm4a' : head.startsWith('ID3') || bytes[0] === 255 && (bytes[1] & 224) === 224 ? 'mp3' : '') : video ? (head.slice(4, 8) === 'ftyp' ? 'mp4' : bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3 ? 'webm' : '') : imageExtension(bytes);
        if (!ext) throw new Error('原素材不是可识别的媒体文件，未保存');
        const file = await saveHarnessWorkspaceFile(root, `${outputDirectory}/${id}-${index + 1}.${ext}`, bytes);
        paths.push(file);
        displays.push({ ossUrl: originals[0] || httpUrls[0], thumbUrl: thumbs[0] || originals[0] || httpUrls[0], file });
    }
    if (!paths.length && !displays.length) throw new Error('本地原图不可用，请检查资源缓存后重试保存');
    for (const file of metadata.toolbox?.files || []) {
        let blob = file.assetId ? await withTimeout(readLocalOriginalAssetBlob(file.assetId, undefined, { allowPreviewFallback: false }), LOCAL_READ_TIMEOUT_MS).catch(() => null) : null;
        if (!blob && /^https?:/.test(file.url)) blob = await withTimeout(downloadWithFallback(file.url, DOWNLOAD_TIMEOUT_MS), DOWNLOAD_TIMEOUT_MS + 5000);
        if (!blob || blob.size !== file.bytes) throw new Error(`工具原始文件无法回读：${file.name}；请重试保存，不要重新运行工具`);
        paths.push(await saveHarnessWorkspaceFile(root, `outputs/tools/${id}/${harnessImportPath(file.name)}`, new Uint8Array(await blob.arrayBuffer())));
    }
    const prompt = metadata.prompt || item.prompt || '';
    paths.push(await saveHarnessWorkspaceFile(root, `${outputDirectory}/${id}.prompt.md`, new TextEncoder().encode(`# ${audio ? '音频' : video ? '视频' : '图片'}提示词\n\n${prompt}\n`)));
    const record = { duration: metadata.duration, videoMode: metadata.videoMode, historyId: item.id, requestId: metadata.requestId, prompt, model: metadata.modelId, ratio: metadata.ratio, resolution: metadata.resolution, references: metadata.references, referencePaths, outputDir: metadata.outputDir, toolbox: metadata.toolbox, files: paths, displays };
    paths.push(await saveHarnessWorkspaceFile(root, `${outputDirectory}/${id}.json`, new TextEncoder().encode(JSON.stringify(record, null, 2))));
    return paths;
}
