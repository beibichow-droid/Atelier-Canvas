import React, { memo, useEffect, useRef, useState } from 'react';
import type { CanvasNode } from '../../types';
import { GenerationTimerBadge } from '../UI';
import { wantsNodeGenerationTimer } from './nodeTimerPolicy';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


type Props = {
    node: CanvasNode; isDark: boolean; isGenerationTimerActive: boolean;
    showCanvasGenerationTimer: boolean; clipboardPromptReplaceTipNonce: number;
    zoomBandUiOpacity: number; useFloatScaleChrome?: boolean; children: React.ReactNode;
};

/** Timed UI owns its updates; passed children retain their element identities on local updates.
 * The fragment and content div preserve the existing tilt-host / content stacking hierarchy. */
export const CanvasNodeStatusChrome = memo(function CanvasNodeStatusChrome({
    node, isDark, isGenerationTimerActive, showCanvasGenerationTimer,
    clipboardPromptReplaceTipNonce, zoomBandUiOpacity, useFloatScaleChrome = false, children,
}: Props) {
    useUiLanguage();
    const generationTimerWanted = wantsNodeGenerationTimer(node, isGenerationTimerActive, showCanvasGenerationTimer);
    // 粘性挂载：信号闪断时不卸掉秒表壳，交给 GenerationTimer 内部继续走时
    const [generationTimerSticky, setGenerationTimerSticky] = useState(false);
    useEffect(() => {
        if (!showCanvasGenerationTimer) {
            setGenerationTimerSticky(false);
            return;
        }
        if (generationTimerWanted) {
            setGenerationTimerSticky(true);
            return;
        }
        if (!generationTimerSticky) return;
        const t = window.setTimeout(() => setGenerationTimerSticky(false), 1200);
        return () => window.clearTimeout(t);
    }, [generationTimerWanted, generationTimerSticky, showCanvasGenerationTimer]);
    const showGenerationTimer = showCanvasGenerationTimer && (generationTimerWanted || generationTimerSticky);


    const [showClipboardPromptReplacedTip, setShowClipboardPromptReplacedTip] = useState(false);
    const tipTimer = useRef<number | null>(null);
    useEffect(() => {
        if (!clipboardPromptReplaceTipNonce) return;
        if (tipTimer.current != null) window.clearTimeout(tipTimer.current);
        setShowClipboardPromptReplacedTip(true);
        tipTimer.current = window.setTimeout(() => {
            tipTimer.current = null; setShowClipboardPromptReplacedTip(false);
        }, 2800);
    }, [clipboardPromptReplaceTipNonce]);
    useEffect(() => () => {
        if (tipTimer.current != null) window.clearTimeout(tipTimer.current);
        tipTimer.current = null;
    }, []);
    return <>
            {/* 秒表挂在 tilt-host 层（与叉叉同级），勿放进下方 min-h-0 内容层，避免平移/contain 时被裁掉 */}
            {showGenerationTimer && (
                <div
                    className={`generation-timer-badge pointer-events-none absolute left-1/2 -translate-x-1/2 z-[200]${useFloatScaleChrome ? ' node-float-chrome node-float-chrome--center' : ''}`}
                    data-generation-timer="true"
                    style={{ top: useFloatScaleChrome ? 'calc(-52px - var(--float-offset, 12px))' : '-52px', opacity: useFloatScaleChrome ? undefined : zoomBandUiOpacity }}
                >
                    <GenerationTimerBadge
                        // 真实生成信号；壳层 sticky 只负责不卸挂载，走时/隐藏由 GenerationTimer 粘性处理
                        isGenerating={generationTimerWanted}
                        isDark={isDark}
                        nodeId={node.id}
                        modelId={(node.settings as any)?.modelId ?? (node.settings as any)?.model}
                    />
                </div>
            )}
            <div className="relative z-[1] flex min-h-0 w-full flex-1 flex-col">
            {/* 【多节点修复】原顶部拖拽区设为 pointer-events-none，不再拦截任何点击；折叠/常用提示词库/应用由内容区接收；节点拖拽由 outer onMouseDown 处理 */}

            {(node.type === 'gen-image' || node.type === 'gen-video') && showClipboardPromptReplacedTip && (
                <div
                    className={`pointer-events-none absolute left-1/2 z-[205] max-w-[min(100%,280px)] -translate-x-1/2 rounded-full border px-3 py-1 text-center text-[11px] font-medium shadow-sm whitespace-nowrap transition-opacity duration-200 ease-out ${
                        isDark ? 'border-zinc-600 bg-[#1f1f1f]/95 text-zinc-200' : 'border-zinc-300 bg-white/95 text-zinc-800'
                    }${useFloatScaleChrome ? ' node-float-chrome node-float-chrome--center' : ''}`}
                    style={{ top: showGenerationTimer ? '-84px' : '-58px', opacity: useFloatScaleChrome ? undefined : zoomBandUiOpacity }}
                    role="status"
                >
                    {tUi("麻衣已为你替换提示词")}</div>
            )}

        {children}
        </div>
    </>;
});
