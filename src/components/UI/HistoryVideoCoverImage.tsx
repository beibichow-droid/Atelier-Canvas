import React, { useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import {
    peekHistoryVideoCoverDisplayUrl,
    resolveHistoryVideoCoverDisplayUrl,
} from '../../utils/historyVideoCoverDisplay';
import { isOssVideoFrameProcessUrl, isOssPublicHttpUrl } from '../../utils/globalOssMaterial';

type HistoryVideoCoverImageProps = {
    src: string | undefined;
    itemId: string;
    enabled?: boolean;
    className?: string;
    onDoubleClick?: (e: React.MouseEvent<HTMLImageElement>) => void;
};

function needsJpegResolve(url: string | undefined): boolean {
    const u = String(url || '').trim();
    if (!u) return false;
    if (isOssVideoFrameProcessUrl(u)) return true;
    return isOssPublicHttpUrl(u) && /\/videos\//i.test(u) && /\.mp4(\?|$)/i.test(u);
}

export function HistoryVideoCoverImage({
    src,
    itemId,
    enabled = true,
    className,
    onDoubleClick,
}: HistoryVideoCoverImageProps) {
    const raw = String(src || '').trim() || undefined;
    const [displaySrc, setDisplaySrc] = useState<string | undefined>(() =>
        raw ? peekHistoryVideoCoverDisplayUrl(raw) : undefined,
    );

    useEffect(() => {
        if (!enabled || !raw) {
            setDisplaySrc(undefined);
            return;
        }
        const peeked = peekHistoryVideoCoverDisplayUrl(raw);
        if (peeked) {
            setDisplaySrc(peeked);
            return;
        }
        if (!needsJpegResolve(raw)) {
            setDisplaySrc(raw);
            return;
        }
        let cancelled = false;
        void resolveHistoryVideoCoverDisplayUrl(raw, itemId).then((url: string | null) => {
            if (cancelled) return;
            setDisplaySrc(url || undefined);
        });
        return () => {
            cancelled = true;
        };
    }, [raw, itemId, enabled]);

    if (!enabled || !raw) return null;
    if (!displaySrc) {
        return (
            <div className="w-full h-full flex items-center justify-center bg-zinc-800">
                <Loader2 size={22} className="text-zinc-500 animate-spin" />
            </div>
        );
    }

    return (
        <img
            src={displaySrc}
            className={className}
            alt=""
            loading="eager"
            decoding="async"
            fetchPriority="high"
            draggable={false}
            onDoubleClick={onDoubleClick}
        />
    );
}
