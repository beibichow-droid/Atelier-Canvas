import type { CanvasNode } from '../../../../types';
import { contentStore } from '../../../../utils/contentStore';
import { getInputImageOssRemoteUrl, isOssPublicHttpUrl, resolveInputImageNodeContentForCrop } from '../../../../utils/globalOssMaterial';
import { resolveInputImageContentForLightbox } from '../../../../utils/inputImageLightbox';

/** Resolvers lend URLs; only the cache/resolver that created them may release them. */
export const inputImageToolOriginalIO = {
    crop: resolveInputImageNodeContentForCrop,
    lightbox: resolveInputImageContentForLightbox,
    isContentRef: (value: string) => contentStore.isContentRef(value),
    recover: async (url: string, assetId: string) => {
        const { ensureResolvableBlobUrl } = await import('../../../../utils/helpers');
        return ensureResolvableBlobUrl(url, [assetId]);
    },
};
export type InputImageToolOriginalIO = typeof inputImageToolOriginalIO;

export type ColorAdjustSourceOptions = {
    colorAdjustOriginalSetting?: string;
    localCacheOriginalUrl?: string | null;
    canvasSourceImageUrl?: string;
    originalContent?: string;
    displayContent?: string;
    safeImageSrc?: string;
    localCacheAssetId?: string;
};
export type LutSourceOptions = Pick<ColorAdjustSourceOptions,
    'colorAdjustOriginalSetting' | 'localCacheOriginalUrl' | 'originalContent' | 'localCacheAssetId'> & {
    lutColorOriginalSetting?: string;
    hasLutColorBaked?: boolean;
};

export function colorAdjustSourceFallback(node: CanvasNode, local: boolean, options: ColorAdjustSourceOptions): string {
    return local
        ? options.colorAdjustOriginalSetting || options.localCacheOriginalUrl || ''
        : options.colorAdjustOriginalSetting || options.canvasSourceImageUrl || options.originalContent ||
          options.localCacheOriginalUrl || options.displayContent || options.safeImageSrc ||
          (typeof node.content === 'string' ? node.content : '') || '';
}

export function toolOssOriginalUrl(node: CanvasNode): string {
    const remote = getInputImageOssRemoteUrl(node);
    const url = typeof remote === 'string' ? remote.trim() : '';
    return isOssPublicHttpUrl(url) && /\/thumbnails\//i.test(url) ? '' : url;
}

export function lutSourceFallback(node: CanvasNode, local: boolean, options: LutSourceOptions): string {
    return options.lutColorOriginalSetting || options.colorAdjustOriginalSetting ||
        (!local ? options.originalContent : '') || options.localCacheOriginalUrl || toolOssOriginalUrl(node) || '';
}

export async function resolveColorAdjustSource(node: CanvasNode, options: ColorAdjustSourceOptions,
    valid: () => boolean, io = inputImageToolOriginalIO): Promise<string | null> {
    if (!valid()) return null;
    const highRes = options.colorAdjustOriginalSetting && io.isContentRef(String(node.content || ''))
        ? await io.lightbox(String(node.content)) : await io.crop(node);
    if (!valid() || !highRes) return null;
    const live = options.localCacheAssetId ? await io.recover(highRes, options.localCacheAssetId) : highRes;
    return valid() && live ? live : null;
}

export async function resolveLutSource(node: CanvasNode, options: LutSourceOptions, fallback: string,
    valid: () => boolean, io = inputImageToolOriginalIO): Promise<string | null> {
    if (!valid()) return null;
    let url = options.lutColorOriginalSetting?.trim() || options.colorAdjustOriginalSetting?.trim() || '';
    if (!url) url = await io.crop(node);
    if (!valid()) return null;
    if (!url?.trim()) url = options.originalContent?.trim() || '';
    if (!url?.trim() && !options.hasLutColorBaked && node.content) {
        const content = await io.lightbox(String(node.content));
        if (content?.trim() && !(isOssPublicHttpUrl(content) && /\/thumbnails\//i.test(content))) url = content;
    }
    if (!valid()) return null;
    if (!url?.trim()) url = toolOssOriginalUrl(node) || fallback;
    if (!url?.trim()) return null;
    if (url.startsWith('blob:') && options.localCacheAssetId) {
        const live = await io.recover(url, options.localCacheAssetId);
        if (live) url = live;
    }
    return valid() ? url : null;
}
