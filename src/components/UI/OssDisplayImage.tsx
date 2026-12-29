import { useRemoteImageRetry } from '../../hooks/useRemoteImageRetry';
import React, { useEffect, useRef, useState } from 'react';
import { useOssUrlDisplayCache } from '../../hooks/useOssUrlDisplayCache';
import { isCanvasOssDisplayMode } from '../../utils/canvasStorageMode';
import { isOssPublicHttpUrl } from '../../utils/globalOssMaterial';
import type { UrlPriority } from '../../utils/ossUrlPriorityQueue';

type OssDisplayImageProps = {
    src: string | undefined;
    enabled?: boolean;
    assetId?: string;
    className?: string;
    alt?: string;
    loading?: 'lazy' | 'eager';
    decoding?: 'async' | 'sync' | 'auto';
    /** 资源获取优先级：首屏可见卡片用 high，预加载/屏外用 low（React 18 须用小写 fetchpriority 属性透传） */
    fetchPriority?: 'high' | 'low' | 'auto';
    /** 加载优先级：critical(视口中心), high(视口内), medium(预加载), low(屏外), deferred(延迟) */
    priority?: UrlPriority;
    onDoubleClick?: (e: React.MouseEvent<HTMLImageElement>) => void;
    onError?: () => void;
};

/**
 * 已映射的 blob 失效时，OSS 模式可临时退回原始 HTTPS；本地模式不允许借此出网。
 * 返回 undefined 时组件不渲染 img，避免浏览器显示蓝色“坏图/刷新”图标。
 */
export function pickOssDisplayImageSource(
    displaySrc: string | undefined,
    sourceSrc: string | undefined,
    failedSrc: string | undefined,
    allowRemoteFallback: boolean,
): string | undefined {
    const display = String(displaySrc || '').trim() || undefined;
    if (display && display !== failedSrc) return display;

    const source = String(sourceSrc || '').trim() || undefined;
    if (allowRemoteFallback && source && source !== failedSrc && source !== display) return source;
    return undefined;
}

/**
 * asset protocol 偶发读盘失败后必须生成一个真正不同的 src 才会重新请求。
 * blob/data URL 不可拼查询参数；OSS 自身有独立的重新映射与远程回退链。
 */
export function appendLocalDisplayRetryToken(
    src: string | undefined,
    retryToken: number,
): string | undefined {
    const value = String(src || '').trim();
    if (!value || retryToken <= 0) return value || undefined;
    if (
        value.startsWith('blob:') ||
        value.startsWith('data:') ||
        isOssPublicHttpUrl(value)
    ) {
        return value;
    }
    const hashIndex = value.indexOf('#');
    const base = hashIndex >= 0 ? value.slice(0, hashIndex) : value;
    const hash = hashIndex >= 0 ? value.slice(hashIndex) : '';
    const separator = base.includes('?') ? '&' : '?';
    return `${base}${separator}__qdm_retry=${retryToken}${hash}`;
}

/** 列表/节点：<img> 展示前将 OSS HTTPS 映射为本地 blob，避免重复出网
 * 优化：使用优先级队列，根据节点在视口中的位置控制加载顺序
 */
export function OssDisplayImage({
    src,
    enabled = true,
    assetId,
    className,
    alt = '',
    loading = 'lazy',
    decoding = 'async',
    fetchPriority = 'auto',
    priority = 'medium',
    onDoubleClick,
    onError,
}: OssDisplayImageProps) {
    const retryRemoteImage = useRemoteImageRetry(src);
    const blockedOssInLocalMode =
        !isCanvasOssDisplayMode() && !!src && isOssPublicHttpUrl(src);
    const [failedSrc, setFailedSrc] = useState<string | undefined>();
    const [refreshToken, setRefreshToken] = useState(0);
    const retryCountRef = useRef(0);
    const displaySrc = useOssUrlDisplayCache(
        blockedOssInLocalMode ? undefined : src,
        enabled && !!src && !blockedOssInLocalMode,
        assetId,
        priority,
        undefined,
        undefined,
        refreshToken,
    );

    useEffect(() => {
        setFailedSrc(undefined);
        retryCountRef.current = 0;
    }, [src]);

    const retryableDisplaySrc = appendLocalDisplayRetryToken(
        displaySrc,
        refreshToken,
    );
    const renderSrc = pickOssDisplayImageSource(
        retryableDisplaySrc,
        src,
        failedSrc,
        !blockedOssInLocalMode && !!src && isOssPublicHttpUrl(src),
    );

    if (!renderSrc) return null;

    // React 18 不识别 camelCase fetchPriority，须用小写 fetchpriority 透传（同 canvasImageDecodePriority）
    const fetchPriorityAttr: { fetchpriority?: 'high' | 'low' | 'auto' } =
        fetchPriority && fetchPriority !== 'auto' ? { fetchpriority: fetchPriority } : {};

    return (
        <img
            src={renderSrc}
            className={className}
            alt={alt}
            loading={loading}
            decoding={decoding}
            {...fetchPriorityAttr}
            onDoubleClick={onDoubleClick}
            onError={(event) => {
                if (retryRemoteImage(event.currentTarget)) return;
                // 先移除失效 src，下一帧不再展示浏览器原生坏图标。
                setFailedSrc(renderSrc);
                // 同一资源最多自动重建两次；失败期间 OSS 可显示远程直链，本地模式保持静默背景。
                if (retryCountRef.current < 2) {
                    retryCountRef.current += 1;
                    setRefreshToken((value) => value + 1);
                }
                onError?.();
            }}
        />
    );
}
