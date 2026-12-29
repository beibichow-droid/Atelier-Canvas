import type { PointerEvent } from 'react';

type Edge = 'North' | 'South';

/** 无边框窗口：webview 盖住了系统缩放边，这里补上上下两条细边触发原生缩放。 */
export function WindowResizeEdges() {
    const start = (direction: Edge) => async (event: PointerEvent<HTMLDivElement>) => {
        if (event.button !== 0) return;
        event.preventDefault();
        try {
            const { getCurrentWindow } = await import('@tauri-apps/api/window');
            const current = getCurrentWindow();
            if (await current.isMaximized()) return;
            await current.startResizeDragging(direction);
        } catch { /* 非 Tauri 环境忽略 */ }
    };
    return <>
        <div className="window-resize-edge is-top" aria-hidden onPointerDown={start('North')} />
        <div className="window-resize-edge is-bottom" aria-hidden onPointerDown={start('South')} />
    </>;
}
