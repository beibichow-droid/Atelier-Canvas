import type { LightboxItem } from '../components/UI/Lightbox';
import { isTauriAssetProtocolUrl } from './canvasStorageMode';
import { isOssPublicHttpUrl } from './globalOssMaterial';

/** URL-only 灵感参考沿用 OSS 标记，但外部图库原图不需要 OSS 恢复或本地缓存。 */
export function externalLightboxImageUrl(item: LightboxItem | null | undefined): string {
    if (!item || item.type !== 'image' || item._assetId || item.mjImages?.length
        || !(item.preferDisplayUrls || item._globalOssUrlOnly)) return '';
    const url = String(item._ossRemoteUrl || item.originalUrl || item.url || '').trim();
    if (!/^https?:\/\//i.test(url) || isOssPublicHttpUrl(url) || isTauriAssetProtocolUrl(url)) return '';
    try {
        const parsed = new URL(url);
        return parsed.username || parsed.password ? '' : url;
    } catch {
        return '';
    }
}
