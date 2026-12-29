import { useEffect, useState } from 'react';
import type { CanvasNode } from '../../../../types';
import type { GenerationDocumentSession } from '../../../../app/generation/generationDocumentSession';
import { useGenerationDocumentToken } from '../../../../app/generation/useGenerationDocumentToken';
import { isCanvasLocalCacheMode } from '../../../../utils/canvasStorageMode';
import { createLogger } from '../../../../utils/logger';
import {
    colorAdjustSourceFallback, lutSourceFallback, resolveColorAdjustSource, resolveLutSource,
    inputImageToolOriginalIO, type ColorAdjustSourceOptions, type LutSourceOptions,
} from './toolOriginalSourceResolution';

const logger = createLogger('InputImageNode');
type SourceLifecycle = { mediaBlobEpoch?: number; documentSession?: GenerationDocumentSession };

/** Color adjustment retains its content-ref preference; LUT retains its saved-original preference. */
export function useInputImageColorAdjustSource(node: CanvasNode, enabled: boolean, isImage: boolean,
    options: ColorAdjustSourceOptions & SourceLifecycle, io = inputImageToolOriginalIO) {
    const [url, setUrl] = useState('');
    const [loading, setLoading] = useState(false);
    const documentToken = useGenerationDocumentToken(options.documentSession);
    useEffect(() => {
        if (!enabled || !isImage) { setUrl(''); setLoading(false); return; }
        let cancelled = false;
        const lease = options.documentSession?.lease();
        const valid = () => !cancelled && (!lease || lease.isCurrent());
        const local = isCanvasLocalCacheMode();
        const fallback = colorAdjustSourceFallback(node, local, options);
        setUrl(fallback);
        setLoading(local || !fallback);
        void resolveColorAdjustSource(node, options, valid, io).then(result => {
            if (valid() && result) setUrl(result);
        }).catch(error => {
            if (valid()) logger.warn('[InputImageNode] 调色源图解析失败:', error);
        }).finally(() => { if (valid()) setLoading(false); });
        // These URLs are borrowed from settings or resolvers, never owned by this hook.
        return () => { cancelled = true; };
    }, [enabled, isImage, node.id, node.content, node.settings, options.colorAdjustOriginalSetting,
        options.localCacheOriginalUrl, options.canvasSourceImageUrl, options.originalContent,
        options.displayContent, options.safeImageSrc, options.localCacheAssetId,
        options.mediaBlobEpoch, options.documentSession, documentToken, io]);
    return { url, loading };
}

export function useInputImageLutSource(node: CanvasNode, enabled: boolean, isImage: boolean,
    options: LutSourceOptions & SourceLifecycle, io = inputImageToolOriginalIO) {
    const [url, setUrl] = useState('');
    const [loading, setLoading] = useState(false);
    const documentToken = useGenerationDocumentToken(options.documentSession);
    useEffect(() => {
        if (!enabled || !isImage) { setUrl(''); setLoading(false); return; }
        let cancelled = false;
        const lease = options.documentSession?.lease();
        const valid = () => !cancelled && (!lease || lease.isCurrent());
        const local = isCanvasLocalCacheMode();
        const fallback = lutSourceFallback(node, local, options);
        setUrl(fallback);
        setLoading(local || !fallback);
        void resolveLutSource(node, options, fallback, valid, io).then(result => {
            if (valid() && result) setUrl(result);
        }).catch(error => {
            if (valid()) logger.warn('[InputImageNode] LUT 源图解析失败:', error);
        }).finally(() => { if (valid()) setLoading(false); });
        return () => { cancelled = true; };
    }, [enabled, isImage, node.id, node.content, node.settings, options.lutColorOriginalSetting,
        options.colorAdjustOriginalSetting, options.originalContent, options.localCacheOriginalUrl,
        options.hasLutColorBaked, options.localCacheAssetId, options.mediaBlobEpoch, options.documentSession, documentToken, io]);
    return { url, loading };
}
