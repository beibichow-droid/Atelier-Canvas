import { useEffect, useLayoutEffect, useRef, useState, type Dispatch, type MutableRefObject, type SetStateAction } from 'react';
import type { ViewState } from '../types';
import {
    getCanvasPanning,
    getCanvasZooming,
    getLatestCanvasView,
    isCanvasViewInteracting,
    subscribeCanvasPanning,
    subscribeCanvasView,
    subscribeCanvasZooming,
} from '../utils/canvasDragState';

/** 阈值放宽到 0.005：textarea 缩放补偿对 1‰ 抖动无感，避免每帧 setState */
const ZOOM_SNAP_EPSILON = 0.005;
const POS_SNAP_EPSILON_PX = 1;

function promptViewSnapChanged(a: ViewState, b: ViewState): boolean {
    if (Math.abs(a.zoom - b.zoom) > ZOOM_SNAP_EPSILON) return true;
    if (Math.abs(a.x - b.x) >= POS_SNAP_EPSILON_PX) return true;
    if (Math.abs(a.y - b.y) >= POS_SNAP_EPSILON_PX) return true;
    return false;
}

function promptViewZoomChanged(a: ViewState, b: ViewState): boolean {
    return Math.abs(a.zoom - b.zoom) > ZOOM_SNAP_EPSILON;
}

/**
 * ComfyUI 画布交互期间 view 走 viewRef + DOM transform，React 不重渲染。
 * 生图/视频节点的提示词区单独订阅帧级 view，使缩放补偿与展开高度随 zoom 更新。
 *
 * 性能优化：
 *  - 平移期（zoom 未变）跳过 setLiveView，避免 N 个 gen 节点同时 React commit
 *    （x/y 变化对提示词区 textarea 重测、缩放补偿都没意义）
 *  - 缩放期才走 RAF 节流的 setLiveView
 *  - 平移/缩放结束时补一次 setLiveView，保证停下来位置/缩放最终一致
 */
function flushPromptLiveViewFromLatest(
    liveRef: MutableRefObject<ViewState>,
    setLiveView: Dispatch<SetStateAction<ViewState>>,
): ViewState {
    const latest = getLatestCanvasView();
    if (!promptViewSnapChanged(liveRef.current, latest)) return liveRef.current;
    liveRef.current = latest;
    setLiveView({ x: latest.x, y: latest.y, zoom: latest.zoom });
    return latest;
}

export function useGenPromptLiveCanvasView(view: ViewState, enabled = true): ViewState {
    const [liveView, setLiveView] = useState(view);
    const liveRef = useRef(view);
    const prevEnabledRef = useRef(enabled);

    useEffect(() => {
        liveRef.current = view;
        if (!enabled) {
            return;
        }
        if (!isCanvasViewInteracting()) {
            setLiveView(view);
        }
    }, [enabled, view.x, view.y, view.zoom]);

    // 面板关→开：ComfyUI 热路径下 React view 可能滞后于 viewRef；首帧须对齐最新 zoom，
    // 否则反向补偿 scale 从 1 跳到 1/z（文字/语音/音乐悬浮提示词「弹一下」）。绘画节点常开订阅故不明显。
    useLayoutEffect(() => {
        const justEnabled = enabled && !prevEnabledRef.current;
        prevEnabledRef.current = enabled;

        if (!enabled) {
            liveRef.current = getLatestCanvasView();
            return;
        }
        if (justEnabled) {
            flushPromptLiveViewFromLatest(liveRef, setLiveView);
        }
    }, [enabled]);

    useEffect(() => {
        if (!enabled) {
            liveRef.current = getLatestCanvasView();
            return;
        }
        const flushFromLatest = () => {
            flushPromptLiveViewFromLatest(liveRef, setLiveView);
        };
        flushFromLatest();
        const unsubView = subscribeCanvasView((v) => {
            // 平移期 zoom 不变，提示词 layout 不需要响应 x/y 变化（remeasureKey 在松手后补一次即可）
            const panning = getCanvasPanning();
            const zooming = getCanvasZooming();
            if (panning && !zooming && !promptViewZoomChanged(liveRef.current, v)) return;
            if (!promptViewSnapChanged(liveRef.current, v)) return;
            // 关键：同步 setLiveView，不要再 RAF 推迟一帧。
            // 上游 wheel / pan 自身已经按帧 RAF 节流（每帧最多一次 publishCanvasView），
            // 这里再 RAF 一次就让反向补偿 scale(1/z) 比外层 canvas-world transform 落后整整一帧 →
            // 视觉上看到「画布缩了，但提示词面板比例还是旧的 → 节点像被反向放大一下又弹回」。
            // React 18 在 RAF 里 setState 会同步渲染（事件循环回到 paint 之前），
            // 所以同步提交不会破坏帧节奏，反而让外层 transform 与内层补偿同帧到位。
            liveRef.current = v;
            setLiveView({ x: v.x, y: v.y, zoom: v.zoom });
        });
        // 平移 / 缩放结束（active=false）：补一次同步，吃掉中途被阈值过滤的更新
        const onInteractionEnd = (active: boolean) => {
            if (active) return;
            flushFromLatest();
        };
        const unsubPan = subscribeCanvasPanning(onInteractionEnd);
        const unsubZoom = subscribeCanvasZooming(onInteractionEnd);
        return () => {
            unsubView();
            unsubPan();
            unsubZoom();
        };
    }, [enabled, view.x, view.y, view.zoom]);

    if (!enabled) return view;

    return liveView;
}
