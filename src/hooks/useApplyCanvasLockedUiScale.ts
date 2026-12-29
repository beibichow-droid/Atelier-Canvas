import { useLayoutEffect, type RefObject } from 'react';
import { getCanvasLockedUiScale } from '../constants/genPromptComposerLayout';
import { getLatestCanvasView, subscribeCanvasView, subscribeCanvasZoomChrome } from '../utils/canvasDragState';

/**
 * 将提示词面板的 scale(1/zoom) 补偿直写到 DOM。
 *
 * 画布缩放热路径在同一 RAF 里：先写 canvas-world.transform，再 publishCanvasView。
 * 若补偿仍走 React setState → commit，会落后一帧，视觉上就是「滚一下弹一下」。
 * 在 publish 回调里同步写 transform，与外层同帧到位。
 *
 * 注意：调用方不要再把 transform 放进 React style，否则后续 commit 会盖掉直写值。
 */
export function applyCanvasLockedUiScaleToElement(
    el: HTMLElement | null | undefined,
    zoom: number,
    transformOrigin = '50% 0%',
): void {
    if (!el) return;
    el.setAttribute('data-canvas-locked-ui-scale', '');
    // 含文字的 1/zoom 层不能提升成合成层，否则会被栅格化成位图再缩放 → 糊
    el.style.removeProperty('will-change');
    el.style.removeProperty('backface-visibility');
    const scale = getCanvasLockedUiScale(zoom);
    el.style.transition = 'none';
    if (scale === 1) {
        el.style.removeProperty('transform');
        el.style.removeProperty('transform-origin');
        return;
    }
    el.style.transform = `scale(${scale})`;
    el.style.transformOrigin = transformOrigin;
}

export function useApplyCanvasLockedUiScale(
    elRef: RefObject<HTMLElement | null>,
    transformOrigin = '50% 0%',
    enabled = true,
): void {
    useLayoutEffect(() => {
        if (!enabled) {
            const el = elRef.current;
            if (el) {
                el.removeAttribute('data-canvas-locked-ui-scale');
                el.style.removeProperty('transform');
                el.style.removeProperty('transform-origin');
                el.style.removeProperty('transition');
                el.style.removeProperty('will-change');
                el.style.removeProperty('backface-visibility');
            }
            return;
        }
        const apply = (zoom: number) => {
            applyCanvasLockedUiScaleToElement(elRef.current, zoom, transformOrigin);
        };
        apply(getLatestCanvasView().zoom);

        // 打开首帧若 ref 尚未挂上（例如曾把 ref 绑在 bodyReady 后的子树），
        // layout effect 不会因 .current 变化重跑；短时 rAF 重试直到元素出现。
        let raf = 0;
        let tries = 0;
        const ensureApplied = () => {
            raf = 0;
            if (elRef.current) {
                apply(getLatestCanvasView().zoom);
                return;
            }
            if (tries++ < 24) {
                raf = requestAnimationFrame(ensureApplied);
            }
        };
        if (!elRef.current) {
            raf = requestAnimationFrame(ensureApplied);
        }

        const unsub = subscribeCanvasView((view) => apply(view.zoom));
        // 滚轮缩放帧只走 zoom-chrome 通道，不订阅的话补偿值会停在起手 zoom
        const unsubZoom = subscribeCanvasZoomChrome((view) => apply(view.zoom));
        return () => {
            if (raf) cancelAnimationFrame(raf);
            unsub();
            unsubZoom();
        };
    }, [elRef, transformOrigin, enabled]);
}
