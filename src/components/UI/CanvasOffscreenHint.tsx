// 视口里一个节点都没有时，底部提示「回到节点」；点击走与快捷键相同的 fit 命令。
import React, { useEffect, useState } from 'react';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';
import { subscribeCanvasInteractionSettled } from '../../utils/canvasDragState';
import { WORKAXIS_CANVAS_EVENT, type WorkAxisCanvasRequest } from '../../app/workAxis/workAxisShortcuts';

type CanvasWindow = Window & { __NODE_COUNT__?: number };

/**
 * 可见集带视口外扩边距，不能直接用；这里按已挂载节点的屏幕矩形判断。
 * 被剔除未挂载的节点本就在屏外。找到第一个相交的就返回，只在静止后调用。
 */
function isViewportEmptyOfNodes(): boolean {
    if (((window as CanvasWindow).__NODE_COUNT__ ?? 0) <= 0) return false;
    const bg = document.getElementById('canvas-bg');
    if (!bg) return false;
    const view = bg.getBoundingClientRect();
    const nodes = bg.querySelectorAll<HTMLElement>('[data-node-id]');
    for (let i = 0; i < nodes.length; i++) {
        const r = nodes[i].getBoundingClientRect();
        if (r.right > view.left && r.left < view.right && r.bottom > view.top && r.top < view.bottom) return false;
    }
    return true;
}

export const CanvasOffscreenHint: React.FC<{ isDark: boolean }> = ({ isDark }) => {
    useUiLanguage();
    const [show, setShow] = useState(false);

    useEffect(() => {
        // 只在交互静止后判断，平移/缩放过程中不打扰，也不进热路径。
        const sync = () => setShow(isViewportEmptyOfNodes());
        sync();
        return subscribeCanvasInteractionSettled(sync);
    }, []);

    if (!show) return null;

    const backToNodes = () => {
        const detail: WorkAxisCanvasRequest = { command: 'fit', handled: false };
        window.dispatchEvent(new CustomEvent(WORKAXIS_CANVAS_EVENT, { detail }));
        setShow(false);
    };

    return (
        <div
            className={`pointer-events-auto absolute bottom-5 left-1/2 z-20 flex -translate-x-1/2 items-center gap-3 rounded-xl border px-4 py-2 text-[13px] shadow-lg ${
                isDark
                    ? 'border-white/10 bg-[#1c1c1f]/95 text-white/80'
                    : 'border-zinc-200 bg-white/95 text-zinc-600'
            }`}
            data-canvas-offscreen-hint
        >
            <span>{tUi('当前视窗没有节点')}</span>
            <button
                type="button"
                onClick={backToNodes}
                className={`rounded-lg px-3 py-1 text-[12px] font-medium ${
                    isDark ? 'bg-white text-black hover:bg-white/90' : 'bg-zinc-900 text-white hover:bg-zinc-800'
                }`}
            >
                {tUi('回到节点')}
            </button>
        </div>
    );
};
