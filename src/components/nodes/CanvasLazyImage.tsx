import { useRemoteImageRetry } from '../../hooks/useRemoteImageRetry';
/**
 * 双缓冲 <img>：旧图垫底，新图 load 后 50ms 晋级，换源不白闪（qiaodomayi jW）。
 * 远距/低质/boot 可跳过双缓冲直接换源；decode/promote 走全局限流。
 */
import React, { memo, useEffect, useMemo, useRef, useState } from 'react';
import {
    CANVAS_MEDIA_PROMOTE_MS,
    runAfterCanvasImageDecoded,
    shouldSkipCanvasLazyDualBuffer,
} from '../../utils/canvasMediaReveal';

interface Layer {
    id: number;
    src: string;
}

export interface CanvasLazyImageProps
    extends Omit<React.ImgHTMLAttributes<HTMLImageElement>, 'src' | 'onLoad' | 'onError'> {
    src: string;
    onLoad?: (image: HTMLImageElement) => void;
    onError?: () => void;
    /** 显式跳过双缓冲；未传时按远距/微档/boot 信号自动判断 */
    skipDualBuffer?: boolean;
}

export const CanvasLazyImage = memo(function CanvasLazyImage({
    src,
    alt = '',
    className,
    onLoad,
    onError,
    skipDualBuffer,
    ...rest
}: CanvasLazyImageProps) {
    const retryRemoteImage = useRemoteImageRetry(src);
    const next = String(src || '');
    const [current, setCurrent] = useState<Layer>(() => ({ id: 0, src: next }));
    const [pending, setPending] = useState<Layer | null>(null);
    const idRef = useRef(1);
    const aliveRef = useRef(false);
    const timerRef = useRef<number | null>(null);
    const cancelDecodeRef = useRef<(() => void) | null>(null);
    const srcRef = useRef(next);

    const clearPendingWork = () => {
        if (timerRef.current !== null) {
            window.clearTimeout(timerRef.current);
            timerRef.current = null;
        }
        cancelDecodeRef.current?.();
        cancelDecodeRef.current = null;
    };

    useEffect(() => {
        aliveRef.current = true;
        return () => {
            aliveRef.current = false;
            clearPendingWork();
        };
    }, []);

    useEffect(() => {
        srcRef.current = next;
        if (current.src === next) {
            clearPendingWork();
            setPending((p) => (p ? null : p));
            return;
        }
        // 远距/低质/boot：跳过双缓冲，直接换源，避免短时双倍解码
        const skip = skipDualBuffer === true || (skipDualBuffer !== false && shouldSkipCanvasLazyDualBuffer());
        if (skip) {
            clearPendingWork();
            setPending(null);
            setCurrent({ id: idRef.current++, src: next });
            return;
        }
        setPending((p) => (p?.src === next ? p : { id: idRef.current++, src: next }));
    }, [current.src, next, skipDualBuffer]);

    const stack = useMemo(() => (pending ? [pending, current] : [current]), [pending, current]);

    const isFresh = (layer: Layer) => aliveRef.current && srcRef.current === layer.src;

    const promote = (layer: Layer, image: HTMLImageElement) => {
        if (!isFresh(layer)) return;
        setCurrent(layer);
        setPending((p) => (p?.id === layer.id ? null : p));
        onLoad?.(image);
    };

    return (
        <>
            {stack.map((layer) => {
                const isCurrent = layer.id === current.id;
                return (
                    <img
                        key={layer.id}
                        src={layer.src}
                        alt={alt}
                        aria-hidden={isCurrent ? undefined : true}
                        decoding="async"
                        loading="lazy"
                        className={`${className || ''} absolute inset-0 ${
                            isCurrent ? 'z-[1]' : 'z-0 pointer-events-none'
                        }`}
                        onLoad={
                            isCurrent
                                ? (event) => onLoad?.(event.currentTarget)
                                : (event) => {
                                      if (!isFresh(layer)) return;
                                      const image = event.currentTarget;
                                      clearPendingWork();
                                      cancelDecodeRef.current = runAfterCanvasImageDecoded(image, () => {
                                          cancelDecodeRef.current = null;
                                          if (!isFresh(layer)) return;
                                          timerRef.current = window.setTimeout(() => {
                                              timerRef.current = null;
                                              promote(layer, image);
                                          }, CANVAS_MEDIA_PROMOTE_MS);
                                      });
                                  }
                        }
                        onError={(event) => {
                            if (!isFresh(layer)) return;
                            if (retryRemoteImage(event.currentTarget)) return;
                            clearPendingWork();
                            if (!isCurrent) setPending((p) => (p?.id === layer.id ? null : p));
                            onError?.();
                        }}
                        {...rest}
                    />
                );
            })}
        </>
    );
});
