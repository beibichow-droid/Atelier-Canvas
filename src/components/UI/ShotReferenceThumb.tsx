import React, { useEffect, useRef, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { useLazyContent } from '../../hooks/useLazyContent';
import { createThumbnailForAi, recoverDeadBlobUrl } from '../../utils/helpers';
import {
    isGlobalOssUploadEnabled,
    isOssPublicHttpUrl,
    resolveShotMediaDisplayUrl,
    resolveShotMediaUrlForApi,
} from '../../utils/globalOssMaterial';
import { getCanvasImageLoadingProps } from '../../utils/canvasImageDecodePriority';

/** 灯箱 / 下载：OSS 用原图路径，本地链路与 storedUrl 一致 */
export function resolveShotReferenceLightboxUrl(storedUrl: string): string {
    const u = String(storedUrl || '').trim();
    if (!u) return u;
    return resolveShotMediaUrlForApi(u) || u;
}

/**
 * 分镜镜头参考图缩略图（与 AI 视频节点参考条一致：OSS 展示 thumbnails/，本地 blob/content_ref 走懒加载与小图压缩）。
 */
export const ShotReferenceThumb: React.FC<{
    storedUrl: string;
    alt: string;
    className?: string;
    isDark?: boolean;
    blobRecoveryAssetIds?: string[];
    onBlobRecovered?: (newUrl: string) => void;
    onDoubleClick?: React.MouseEventHandler<HTMLImageElement>;
    /** 画布拾取时写入的真实 OSS 缩略图 URL，优先于 storedUrl 推导 */
    displayUrlOverride?: string;
}> = ({
    storedUrl,
    alt,
    className,
    isDark,
    blobRecoveryAssetIds,
    onBlobRecovered,
    onDoubleClick,
    displayUrlOverride,
}) => {
    const displaySrc =
        (displayUrlOverride?.trim() || '') ||
        resolveShotMediaDisplayUrl(storedUrl) ||
        storedUrl;
    const skipLazy = isGlobalOssUploadEnabled() && isOssPublicHttpUrl(displaySrc);

    const { content, isLoading, hasError } = useLazyContent(displaySrc, {
        enabled: !skipLazy,
        useThumbnail: true,
        preferConstantDisplay: true,
        nodeType: 'input-image',
        blobRecoveryAssetIds,
        onBlobUrlRecovered: onBlobRecovered,
    });

    const [stripThumb, setStripThumb] = useState<string | null>(null);
    const [recovered, setRecovered] = useState<string | null>(null);
    const [ossFallbackSrc, setOssFallbackSrc] = useState<string | null>(null);
    const stripInflightRef = useRef<Set<string>>(new Set());
    const stripReadyRef = useRef<Set<string>>(new Set());

    useEffect(() => {
        setRecovered(null);
        setStripThumb(null);
        setOssFallbackSrc(null);
    }, [storedUrl, displayUrlOverride]);

    const resolvedLocal = skipLazy ? displaySrc : recovered ?? content ?? displaySrc;

    useEffect(() => {
        if (skipLazy || !resolvedLocal) return;
        const u = resolvedLocal;
        if (stripReadyRef.current.has(u) || stripInflightRef.current.has(u)) return;
        const isLikelyBlobOrHugeData =
            u.startsWith('blob:') || (u.startsWith('data:image') && u.length > 100_000);
        if (!isLikelyBlobOrHugeData) return;
        stripInflightRef.current.add(u);
        const src = u;
        createThumbnailForAi(src, 256)
            .then(({ url: small }) => {
                stripReadyRef.current.add(src);
                setStripThumb((prev) => (prev === small ? prev : small));
            })
            .catch(() => {
                stripInflightRef.current.delete(src);
            });
    }, [skipLazy, resolvedLocal]);

    const finalSrc = ossFallbackSrc || (skipLazy ? displaySrc : stripThumb || resolvedLocal);

    if (!skipLazy && isLoading) {
        return (
            <div
                className={`flex min-h-[2rem] min-w-[2rem] items-center justify-center ${className ?? ''} ${
                    isDark ? 'bg-zinc-800/50' : 'bg-zinc-200/50'
                }`}
            >
                <Loader2 size={10} className="animate-spin text-zinc-500" />
            </div>
        );
    }

    if (!skipLazy && (hasError || !finalSrc)) {
        return (
            <div
                className={`flex min-h-[2rem] min-w-[2rem] items-center justify-center ${className ?? ''} ${
                    isDark ? 'bg-zinc-700' : 'bg-zinc-300'
                }`}
            >
                <span className="text-[8px] text-zinc-500">!</span>
            </div>
        );
    }

    return (
        <img
            src={finalSrc}
            className={className}
            alt={alt}
            {...getCanvasImageLoadingProps(false)}
            draggable={false}
            onDoubleClick={onDoubleClick}
            onError={async () => {
                if (
                    isOssPublicHttpUrl(displaySrc) &&
                    storedUrl &&
                    displaySrc !== storedUrl &&
                    !ossFallbackSrc
                ) {
                    setOssFallbackSrc(resolveShotMediaDisplayUrl(storedUrl) || storedUrl);
                    return;
                }
                if (!blobRecoveryAssetIds?.length) return;
                const url = recovered ?? content ?? displaySrc;
                if (!url?.startsWith('blob:')) return;
                const next = await recoverDeadBlobUrl(url, blobRecoveryAssetIds);
                if (next) {
                    setRecovered(next);
                    onBlobRecovered?.(next);
                }
            }}
        />
    );
};
