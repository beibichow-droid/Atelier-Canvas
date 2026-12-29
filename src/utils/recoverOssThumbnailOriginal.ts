import { invoke } from '@tauri-apps/api/core';
import { buildMediaHostingOssPublicUrl, getMaterialRootPrefix, getMediaHostingProvider,
    loadMediaHostingOssConfig, normalizeQiniuRegion } from './mediaHostingOss';
import { rememberGlobalOssUploadForFile } from './globalOssUploadDedup';
import { downloadWithFallback } from './tauriDownloader';

/** Recover an orphaned generated thumbnail from an actual, uniquely matching cloud object. */
export async function recoverOssThumbnailOriginal(displayUrl: string): Promise<{ url: string; blob: Blob } | null> {
    const display = new URL(displayUrl);
    const file = decodeURIComponent(display.pathname.split('/').pop() || '');
    const match = /^(\d{13})-[^-]+-([a-z0-9-]+_\d+)-list\.(?:png|jpe?g|webp)$/i.exec(file);
    if (!match || !display.pathname.includes('/thumbnails/')) return null;
    const cfg = loadMediaHostingOssConfig(), provider = getMediaHostingProvider(cfg);
    if (provider !== 'qiniu' && provider !== 'aliyun-oss') return null;
    const root = getMaterialRootPrefix(cfg);
    if (new URL(buildMediaHostingOssPublicUrl(cfg, `${root}images/`)).origin !== display.origin) return null;
    const page = await invoke<{ items: Array<{ key: string; size: number }>; complete: boolean }>('storage_cloud_page', {
        args: { provider, endpoint: provider === 'qiniu' ? normalizeQiniuRegion(cfg.endpoint) : cfg.endpoint,
            bucket: cfg.bucket, accessKeyId: cfg.accessKeyId, accessKeySecret: cfg.accessKeySecret,
            prefix: `${root}images/${match[1].slice(0, 10)}`, marker: '' },
    });
    if (!page.complete) return null;
    const matches = page.items.filter(item => item.size > 0 &&
        item.key.split('/').pop()?.replace(/\.(?:png|jpe?g|webp)$/i, '').endsWith(`-${match[2]}`));
    if (matches.length !== 1) return null;
    const url = buildMediaHostingOssPublicUrl(cfg, matches[0].key);
    const [blob, thumbnail] = await Promise.all([
        downloadWithFallback(url, 120000), downloadWithFallback(displayUrl, 30000),
    ]);
    if (!blob.size || !thumbnail.size) throw new Error('对应原图或缩略图不可读取，已停止发送');
    await rememberGlobalOssUploadForFile(new File([thumbnail], file, { type: thumbnail.type }), {
        remoteUrl: url, displayUrl, mediaType: 'image',
    });
    return { url, blob };
}
