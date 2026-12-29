import React, { useEffect, useState } from 'react';
import { ImageIcon } from 'lucide-react';
import {
    isChatMediaIoActive,
    resolveChatMediaListDisplayUrl,
} from '../../utils/chatLocalMedia';
import {
    recoverCompactUiThumbnailImage,
    resolveCompactUiThumbnailUrl,
} from '../../utils/ossThumbLodUrl';
import { acceptHistoryListDisplayUrl } from '../../utils/historyListLoadPolicy';

export function ChatAgentInlineRefThumb({
    src,
    assetId,
    className,
}: {
    src?: string;
    assetId?: string;
    className?: string;
}) {
    const compactDirect = resolveCompactUiThumbnailUrl(acceptHistoryListDisplayUrl(src) || '');
    const [resolved, setResolved] = useState('');
    const [failedSrc, setFailedSrc] = useState('');
    const direct = compactDirect === failedSrc ? '' : compactDirect;

    useEffect(() => {
        let cancelled = false;
        setResolved('');
        const id = String(assetId || '').trim();
        if (direct || !id || !isChatMediaIoActive()) return undefined;
        let attempt = 0;
        const tryResolve = () => {
            void resolveChatMediaListDisplayUrl(id).then((url) => {
                if (cancelled) return;
                if (url) {
                    setResolved(url);
                } else if (attempt === 0) {
                    attempt += 1;
                    window.setTimeout(tryResolve, 400);
                }
            });
        };
        tryResolve();
        return () => {
            cancelled = true;
        };
    }, [direct, assetId]);

    const display = direct || resolveCompactUiThumbnailUrl(resolved);
    if (!display || display === failedSrc) return <ImageIcon size={10} />;
    return (
        <img
            src={display}
            alt=""
            className={className}
            loading="lazy"
            onError={(event) => {
                if (!recoverCompactUiThumbnailImage(event.currentTarget)) setFailedSrc(display);
            }}
        />
    );
}
