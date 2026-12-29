import { useEffect, useState } from 'react';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


export function StudioFileThumbnail({
    url,
    name,
    isVideo,
    size = 20,
    fallback,
    onForceRetry,
    showTitle = true,
}: {
    url?: string | null;
    name: string;
    isVideo?: boolean;
    size?: number;
    fallback?: string;
    onForceRetry?: () => Promise<string | null> | string | null | void;
    showTitle?: boolean;
}) {
    useUiLanguage();
    const [retried, setRetried] = useState(false);
    const [failed, setFailed] = useState(false);
    const [src, setSrc] = useState(url || '');
    const radius = Math.max(4, Math.round(size * 0.28));

    useEffect(() => {
        setSrc(url || '');
        setRetried(false);
        setFailed(false);
    }, [url]);

    const badge = (
        <span
            className="studio-file-thumb-badge"
            title={showTitle ? name : undefined}
            aria-hidden="true"
            style={{
                flex: '0 0 auto',
                width: size,
                height: size,
                borderRadius: radius,
                display: 'grid',
                placeItems: 'center',
                fontSize: Math.max(10, Math.round(size * 0.5)),
                fontWeight: 550,
                lineHeight: 1,
                overflow: 'hidden',
            }}
        >
            {fallback || name.slice(0, 1) || tUi("画")}
        </span>
    );
    if (!src || failed) return badge;

    return (
        <span
            className="studio-file-thumb"
            style={{
                position: 'relative',
                flex: '0 0 auto',
                width: size,
                height: size,
                borderRadius: radius,
                overflow: 'hidden',
            }}
            title={showTitle ? name : undefined}
        >
            <img
                src={src}
                alt=""
                loading="lazy"
                decoding="async"
                style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
                onError={() => {
                    if (retried) {
                        setFailed(true);
                        return;
                    }
                    setRetried(true);
                    if (onForceRetry) {
                        void Promise.resolve(onForceRetry()).then((next) => {
                            if (next && next !== src) setSrc(next);
                            else setFailed(true);
                        });
                        return;
                    }
                    if (!src.includes('force=1')) {
                        setSrc(`${src}${src.includes('?') ? '&' : '?'}force=1`);
                    } else {
                        setFailed(true);
                    }
                }}
            />
            {isVideo ? (
                <span
                    className="studio-file-thumb-play"
                    aria-hidden="true"
                    style={{
                        position: 'absolute',
                        inset: 0,
                        display: 'grid',
                        placeItems: 'center',
                        color: '#fff',
                        textShadow: '0 1px 2px rgba(0,0,0,.6)',
                    }}
                >
                    <svg width="9" height="9" viewBox="0 0 24 24" fill="currentColor">
                        <path d="M8 5.2c0-.7.8-1.2 1.4-.8l8.2 5.3c.6.4.6 1.2 0 1.6l-8.2 5.3c-.6.4-1.4 0-1.4-.8V5.2Z" />
                    </svg>
                </span>
            ) : null}
        </span>
    );
}
