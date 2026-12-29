import { getBlobFromUrl } from '../../../hooks/useGeneration/helpers';

/**
 * 图层缩略图共享缓存：同一图层在列表、画板、全屏、拖拽幽灵里只读一次文件、只建一个 blob URL。
 * 引用计数归零后延迟释放，避免切换全屏时反复读盘解码。
 */
type Entry = { refs: number; promise: Promise<string>; url?: string; timer?: ReturnType<typeof setTimeout> };
const entries = new Map<string, Entry>();
const RELEASE_DELAY_MS = 30_000;

export function acquireLayerPicture(content: string): Promise<string> {
    let entry = entries.get(content);
    if (!entry) {
        const created: Entry = { refs: 0, promise: Promise.resolve('') };
        created.promise = getBlobFromUrl(content, { compressForApi: false }).then(blob => {
            created.url = URL.createObjectURL(blob);
            return created.url;
        });
        created.promise.catch(() => { if (entries.get(content) === created) entries.delete(content); });
        entries.set(content, created);
        entry = created;
    }
    if (entry.timer) { clearTimeout(entry.timer); entry.timer = undefined; }
    entry.refs++;
    return entry.promise;
}

export function releaseLayerPicture(content: string) {
    const entry = entries.get(content);
    if (!entry) return;
    entry.refs = Math.max(0, entry.refs - 1);
    if (entry.refs > 0 || entry.timer) return;
    entry.timer = setTimeout(() => {
        if (entry.refs > 0 || entries.get(content) !== entry) return;
        entries.delete(content);
        if (entry.url) URL.revokeObjectURL(entry.url);
    }, RELEASE_DELAY_MS);
}
