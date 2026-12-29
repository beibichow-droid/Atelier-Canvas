import { useEffect, useRef, useState } from 'react';
import type { MaterialLibraryAsset } from '../../config/materialLibrary';

/** Shared by lazy cards and the preview. Try the fallback once, then wait for an explicit retry. */
export function useMaterialLibraryMedia(
    asset: MaterialLibraryAsset,
    enabled: boolean,
    getPreviewUrl: (asset: MaterialLibraryAsset) => Promise<string | null>,
    getFallback?: (path: string) => string | null,
    invalidate?: (path: string) => void,
) {
    const [url, setUrl] = useState<string | null>(null);
    const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');
    const [attempt, setAttempt] = useState(0);
    const fallbackUsed = useRef(false);
    useEffect(() => {
        let cancelled = false;
        setUrl(null);
        setState('loading');
        fallbackUsed.current = false;
        if (!enabled || asset.kind === 'file') return;
        void Promise.resolve().then(() => getPreviewUrl(asset)).catch(() => null).then((resolved) => {
            if (cancelled) return;
            const fallback = !resolved ? getFallback?.(asset.path) : null;
            fallbackUsed.current = Boolean(fallback);
            setUrl(resolved || fallback || null);
            if (!resolved && !fallback) setState('error');
        });
        return () => { cancelled = true; };
    }, [asset.path, asset.kind, enabled, getPreviewUrl, getFallback, attempt]);

    const onError = () => {
        const fallback = getFallback?.(asset.path);
        if (!fallbackUsed.current && fallback && fallback !== url) {
            fallbackUsed.current = true;
            setState('loading');
            setUrl(fallback);
        } else {
            setUrl(null);
            setState('error');
        }
    };
    return {
        url, state, onError,
        onLoad: () => setState('ready'),
        retry: () => { invalidate?.(asset.path); setAttempt((n) => n + 1); },
    };
}
