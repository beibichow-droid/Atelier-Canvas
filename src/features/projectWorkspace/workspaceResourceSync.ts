import { observeHarnessImageHistory, getHarnessImages, ownsHarnessWorkspace, type HarnessImageRecord } from '../../app/studioShell/studioHarnessImages';
import { registerCanvasCardThumbLookup } from '../../utils/canvasCardThumbBridge';
import { historySqliteGetById } from '../../utils/historySqlite';
import type { HistoryItem } from '../../types';
import type { WorkspaceFile } from './workspaceFiles';
import { generationHistoryId, listWorkspaceDiskFiles } from './workspaceDiskFiles';

const http = (value: string | undefined) => /^https?:/i.test(value || '') ? value! : '';

/** 和对话缩略图同一组字段：oss 地址、原图、缩略图。 */
function resourceEntries(item: HistoryItem): Array<{ full: string; thumb: string; index: number }> {
    const urls = item.mjImages?.length ? item.mjImages : [item.originalUrl || item._ossRemoteUrl || item.url];
    return Array.from({ length: Math.max(urls.length, item._mjAssetIds?.length || 0) }, (_, index) => urls[index] || '').flatMap((url, index) => {
        if (!url && !item._mjAssetIds?.[index] && !(index === 0 && item._assetId)) return [];
        const remote = http(item._globalOssUrlOnly || item.ossUploaded ? url : index === 0 ? item._ossRemoteUrl : undefined);
        const full = remote || http(url);
        const thumb = http(item.mjThumbnails?.[index]) || http(index === 0 ? item._ossThumbnailUrl || item.thumbnailUrl : undefined) || full;
        return full || thumb ? [{ full: full || thumb, thumb: thumb || full, index }] : [];
    });
}

/**
 * 左栏看到的地址和右侧对话是同一条生成记录。
 * ponytail: 没有远端事件流，生成记录就是资源表；水位线等有服务端推送再加。
 */
export function workspaceResourceView(records: readonly HarnessImageRecord[], rootPath: string | null): { files: WorkspaceFile[]; hiddenPaths: string[] } {
    if (!rootPath) return { files: [], hiddenPaths: [] };
    const files: WorkspaceFile[] = [];
    const hiddenPaths: string[] = [];
    for (const { item } of records) {
        const meta = item.harnessImage;
        const dir = meta?.outputDir?.replace(/\\/g, '/').replace(/\/+$/, '');
        if (item.status !== 'completed' || item.type !== 'image' || !dir || !ownsHarnessWorkspace(meta, rootPath)) continue;
        const entries = resourceEntries(item);
        if (!entries.length) continue;
        const paths = (meta.workspaceFiles || []).map(path => path.replace(/\\/g, '/'));
        const metaRelPath = paths.find(path => path.endsWith(`/${item.id}.json`));
        hiddenPaths.push(...paths);
        const label = dir.split('/').pop()?.split(/[·•]/)[0].trim() || dir;
        entries.forEach(({ full, thumb, index }) => {
            const canvasPath = `${dir}/${item.id}-${index + 1}`;
            files.push({
                id: `resource:${item.id}:${index}`, kind: 'image', name: label, source: 'disk',
                group: dir, relPath: paths.find(path => path.split('/').pop()?.startsWith(`${item.id}-${index + 1}.`)) || canvasPath, canvasPath, metaRelPath, tag: 'AI 生成',
                generation: { prompt: meta.prompt || item.prompt, model: meta.modelId, referencePaths: meta.referenceFiles ?? meta.referencePaths ?? [] },
                thumbUrl: thumb, mediaUrl: full, excerpt: '', generated: true, uploaded: false,
            });
        });
    }
    return { files, hiddenPaths };
}

const listCover = (url: string) => /\/thumbnails\//i.test(url) || /-list\.(webp|jpe?g|png)(?:$|\?)/i.test(url);

/** 项目文件里能放上画布的地址。优先公网原图，和素材管理是同一条；列表缩略图不拿去入画布。 */
export function canvasMediaAddress(file: Pick<WorkspaceFile, 'kind' | 'name' | 'group' | 'relPath' | 'mediaUrl' | 'thumbUrl'>): { name: string; group: string; path: string; url: string; thumb: string } | null {
    if (file.kind !== 'image' && file.kind !== 'video') return null;
    const bare = (value: string) => {
        const raw = String(value || '').trim();
        if (!/^https?:/i.test(raw) || listCover(raw)) return '';
        const cleaned = raw.replace(/[?#].*$/, '');
        return listCover(cleaned) ? '' : cleaned;
    };
    const url = bare(file.mediaUrl) || bare(file.thumbUrl);
    const thumbRaw = String(file.thumbUrl || '').trim().replace(/[?#].*$/, '');
    const displayThumb = /^https?:/i.test(thumbRaw) && /\/thumbnails\//i.test(thumbRaw) && !/-list\.(webp|jpe?g|png)(?:$|\?)/i.test(thumbRaw) ? thumbRaw : '';
    const path = String(file.relPath || '').replace(/\\/g, '/');
    if (!url && !displayThumb && !/\.(png|jpe?g|webp|gif|mp4|webm|mov)$/i.test(path)) return null;
    return { name: file.name, group: file.group, path, url, thumb: displayThumb };
}

/** 原图或素材编号对上项目记录时，返回能直接显示的缩略图。七牛不接受裸原图上屏。 */
export function canvasCardThumb(hint: string): string {
    let clean = String(hint || '').trim().replace(/[?#].*$/, '').replace(/^(?:local-asset|asset):\/\//, '');
    try { clean = decodeURIComponent(clean); } catch { /* 编号里没有转义 */ }
    if (!clean) return '';
    const usable = (value: string | undefined) => {
        const thumb = String(value || '').replace(/[?#].*$/, '');
        return /^https?:/i.test(thumb) && /\/thumbnails\//i.test(thumb) && !/-list\.(webp|jpe?g|png)(?:$|\?)/i.test(thumb) ? thumb : '';
    };
    const direct = usable(clean);
    if (direct) return direct;
    const https = (value: string | undefined) => /^https?:/i.test(String(value || '')) ? String(value).replace(/[?#].*$/, '') : '';
    const sameAsset = (left: string, right: string) => Boolean(left && right && (left === right || left.startsWith(`${right}-`) || right.startsWith(`${left}-`)));
    for (const { item } of getHarnessImages()) {
        if (item.status !== 'completed' || (item.type !== 'image' && item.type !== 'video')) continue;
        const entries = resourceEntries(item);
        const ids = [item._assetId, ...(item._mjAssetIds || [])].map(id => String(id || ''));
        const historyId = String(item.id || '');
        const slot = ids.findIndex(id => sameAsset(id, clean));
        const matchedEntry = entries.find(entry => sameAsset(entry.full.replace(/[?#].*$/, ''), clean) || sameAsset(entry.thumb.replace(/[?#].*$/, ''), clean));
        const entry = matchedEntry || (slot >= 0 ? entries.find(value => value.index === slot) || entries[0] : undefined) || (sameAsset(historyId, clean) ? entries[0] : undefined);
        if (!entry) continue;
        const thumb = usable(entry.thumb) || usable(item._ossThumbnailUrl) || usable(item.thumbnailUrl) || (item.mjThumbnails || []).map(usable).find(Boolean) || https(entry.thumb) || https(entry.full);
        if (thumb) return thumb;
    }
    return '';
}

registerCanvasCardThumbLookup(canvasCardThumb);

/** 左栏项目文件里的图片和视频，带可直接放上画布的公网地址。 */
export async function listWorkspaceCanvasMedia(rootPath: string): Promise<Array<{ name: string; group: string; path: string; url: string; thumb: string }>> {
    const disk = await listWorkspaceDiskFiles(rootPath);
    const resources = workspaceResourceView(getHarnessImages(), rootPath);
    const hidden = new Set(resources.hiddenPaths.map(path => path.replace(/\\/g, '/')));
    const files = [
        ...disk.filter(file => !hidden.has((file.relPath || '').replace(/\\/g, '/'))),
        ...resources.files,
    ];
    const seen = new Set<string>();
    const items: Array<{ name: string; group: string; path: string; url: string; thumb: string }> = [];
    for (const file of files) {
        const item = canvasMediaAddress(file);
        if (!item) continue;
        const key = item.url || item.path;
        if (seen.has(key)) continue;
        seen.add(key);
        items.push(item);
    }
    return items;
}

export function historyIdsOnDisk(files: readonly { relPath?: string }[]): string[] {
    return [...new Set(files.map(file => file.relPath ? generationHistoryId(file.relPath) : null).filter((id): id is string => !!id))];
}

export async function hydrateWorkspaceResources(ids: readonly string[], rootPath: string): Promise<void> {
    const known = new Set(getHarnessImages().filter(record => record.item.status === 'completed').map(record => record.item.id));
    const missing = ids.filter(id => !known.has(id));
    if (!missing.length) return;
    const items = await Promise.all(missing.map(id => historySqliteGetById(id).catch(() => null)));
    const owned = items.filter((item): item is HistoryItem => !!item && ownsHarnessWorkspace(item.harnessImage, rootPath));
    observeHarnessImageHistory(owned, true, true);
}
