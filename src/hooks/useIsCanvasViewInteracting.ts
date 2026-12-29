import { useEffect, useState } from 'react';
import {
    getCanvasPanning,
    getCanvasZooming,
    subscribeCanvasPanning,
    subscribeCanvasZooming,
} from '../utils/canvasDragState';

/**
 * 订阅画布是否正在「平移 / 滚轮缩放」。
 *
 * 用途：节点内部对 canvas zoom 做反向补偿（scale(1/zoom)）的 UI（如生图/文本/语音/音乐节点
 * 的提示词面板）在静止状态下用 220ms transition 让 hasScale ↔ 1 之间过渡更柔和；但缩放
 * 交互期 promptCanvasView.zoom 每帧都在变，transition 会让补偿 scale 永远追不上 zoom，
 * 视觉表现为「画布缩放时节点先放大一下再缩回」。
 *
 * 在交互期返回 true，调用方将 transition 设为 'none'，让补偿瞬时跟随每帧 zoom。
 */
export function useIsCanvasViewInteracting(): boolean {
    const [interacting, setInteracting] = useState<boolean>(
        () => getCanvasPanning() || getCanvasZooming(),
    );

    useEffect(() => {
        const sync = () => {
            setInteracting(getCanvasPanning() || getCanvasZooming());
        };
        const unsubPan = subscribeCanvasPanning(sync);
        const unsubZoom = subscribeCanvasZooming(sync);
        // 挂载时立即同步一次（订阅者注册前的中间状态）
        sync();
        return () => {
            unsubPan();
            unsubZoom();
        };
    }, []);

    return interacting;
}
