import { useEffect, useState, type ReactNode } from 'react';
import { loadStudioProjectCover } from './studioProjectCover';

/**
 * Project cover <img> that never shows the browser's broken-image icon:
 * on a decode error it rebuilds the cover once (which falls through to the
 * next usable node image), and renders `fallback` if that also fails.
 */
export function StudioCoverImage({
    projectId,
    updatedAt,
    url,
    fallback,
}: {
    projectId: string;
    updatedAt?: number;
    url: string;
    fallback: ReactNode;
}) {
    const [src, setSrc] = useState(url);
    const [retried, setRetried] = useState(false);
    const [failed, setFailed] = useState(false);

    useEffect(() => {
        setSrc(url);
        setRetried(false);
        setFailed(false);
    }, [url]);

    if (failed || !src) return <>{fallback}</>;
    return (
        <img
            src={src}
            alt=""
            loading="lazy"
            decoding="async"
            draggable={false}
            onError={() => {
                if (retried) {
                    setFailed(true);
                    return;
                }
                setRetried(true);
                void loadStudioProjectCover(projectId, updatedAt ?? 0, { force: true })
                    .then((next) => {
                        if (next && next !== src) setSrc(next);
                        else setFailed(true);
                    })
                    .catch(() => setFailed(true));
            }}
        />
    );
}
