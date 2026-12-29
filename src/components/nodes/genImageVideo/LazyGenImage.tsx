import React from 'react';
import { Loader2 } from 'lucide-react';
import { useLazyContent } from '../../../hooks/useLazyContent';
import {
    isConnectedRefOssDirectDisplayUrl,
    resolveConnectedRefOssDirectDisplayUrl,
} from '../../../utils/connectedReferenceStripUtils';
import { getCanvasImageLoadingProps } from '../../../utils/canvasImageDecodePriority';

const LazyImageInner: React.FC<{
    src: string;
    alt: string;
    className?: string;
    isDark?: boolean;
    /** 使用缩略图显示，省内存且缓存更久，避免移动视窗后黑一下再显示（需内容已存缩略图） */
    useThumbnail?: boolean;
    /** 为 true 时拖动画布不暂停加载（适合节点内小参考图，避免长时间转圈） */
    preferConstantDisplay?: boolean;
    /** 传入 useLazyContent 的节点类型，用于加载优先级（如 input-image 为高优先级） */
    nodeType?: string;
    /** blob 失效时从 assetStore 回源重建 */
    blobRecoveryAssetIds?: string[];
    onBlobRecovered?: (newUrl: string) => void;
}> = ({
    src,
    alt,
    className,
    isDark,
    useThumbnail = false,
    preferConstantDisplay = false,
    nodeType,
    blobRecoveryAssetIds,
    onBlobRecovered,
}) => {
    const { content, isLoading, hasError } = useLazyContent(src, {
        useThumbnail,
        preferConstantDisplay,
        ...(nodeType ? { nodeType } : {}),
        blobRecoveryAssetIds,
        onBlobUrlRecovered: onBlobRecovered,
    });
    const [recovered, setRecovered] = React.useState<string | null>(null);
    React.useEffect(() => {
        setRecovered(null);
    }, [src]);

    const displaySrc = recovered ?? content;

    if (isLoading) {
        return (
            <div className={`flex items-center justify-center min-w-[2rem] min-h-[2rem] ${className} ${isDark ? 'bg-zinc-800/50' : 'bg-zinc-200/50'}`}>
                <Loader2 size={10} className="animate-spin text-zinc-500" />
            </div>
        );
    }

    if (hasError || !displaySrc) {
        return (
            <div className={`flex items-center justify-center min-w-[2rem] min-h-[2rem] ${className} ${isDark ? 'bg-zinc-700' : 'bg-zinc-300'}`}>
                <span className="text-[8px] text-zinc-500">!</span>
            </div>
        );
    }

    return (
        <img
            src={displaySrc}
            className={className}
            alt={alt}
            {...getCanvasImageLoadingProps(false)}
            onError={async () => {
                if (!blobRecoveryAssetIds?.length) return;
                const url = recovered ?? content;
                if (!url?.startsWith('blob:')) return;
                const { recoverDeadBlobUrl } = await import('../../../utils/helpers');
                const next = await recoverDeadBlobUrl(url, blobRecoveryAssetIds);
                if (next) {
                    setRecovered(next);
                    onBlobRecovered?.(next);
                }
            }}
        />
    );
};

/** 全局 OSS HTTPS 参考图/首尾帧：直连 <img>，与 compactGenImgIsOssHttp 一致，避免 useLazyContent 转圈 */
export const LazyImage: React.FC<React.ComponentProps<typeof LazyImageInner>> = (props) => {
    const src = props.src;
    if (typeof src === 'string' && isConnectedRefOssDirectDisplayUrl(src)) {
        return (
            <img
                src={resolveConnectedRefOssDirectDisplayUrl(src)}
                className={props.className}
                alt={props.alt}
                {...getCanvasImageLoadingProps(false)}
                draggable={false}
            />
        );
    }
    return <LazyImageInner {...props} />;
};
