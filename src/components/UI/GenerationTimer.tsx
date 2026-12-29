import React, { useEffect, useRef, memo, useState } from 'react';
import { generationUiClock } from '../../utils/generationUiClock';
import { markGenerationTimerStart } from '../../utils/canvasNodeGeneratingVisual';
import './generationTimer.css';

interface GenerationTimerProps {
    isGenerating: boolean;
    className?: string;
    nodeId?: string; // 【新增】节点ID，用于匹配下载完成事件
    modelId?: string; // 【新增】模型ID，用于判断是否是可灵 O1
}

/** 批量生成时降低主线程唤醒频率；显示仍到 0.1s 量级 */
const TIMER_TICK_MS = 200;
/** isGenerating 闪断时继续显示/走时，避免拖动画布或 settled 误清时秒表突然消失 */
const GENERATE_HOLD_MS = 1200;

/**
 * 生成计时：用 DOM 直接写文案 + interval，避免每 100ms setState 触发 React 协调。
 * 显示带粘性：父级信号短闪断时不卸表、不停表。
 */
export const GenerationTimer = memo<GenerationTimerProps>(({ isGenerating, className = '', nodeId, modelId }) => {
    const displayRef = useRef<HTMLSpanElement>(null);
    const startTimeRef = useRef<number | null>(null);
    const wasGeneratingRef = useRef(false);
    const clockUnsubscribeRef = useRef<(() => void) | null>(null);
    /** 仅可灵 O1 等「任务已终但仍短暂 isGenerating」时提前停表 */
    const [hardStop, setHardStop] = useState(false);
    /** 粘性可见：覆盖 isGenerating 短闪断 */
    const [holdVisible, setHoldVisible] = useState(false);
    const holdHideTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

    const isKlingO1 = modelId && !modelId.endsWith('-fal') && (modelId.includes('kling-o1') || modelId.includes('kling_o1') || modelId.includes('kling-v3-omni') || modelId.includes('omni-video'));

    const stopTimer = () => setHardStop(true);

    // 粘性显示：生成中立刻显示；结束后再 hold 一会，闪断不卸表
    useEffect(() => {
        if (hardStop) {
            if (holdHideTimerRef.current) {
                clearTimeout(holdHideTimerRef.current);
                holdHideTimerRef.current = null;
            }
            setHoldVisible(false);
            return;
        }
        if (isGenerating) {
            if (holdHideTimerRef.current) {
                clearTimeout(holdHideTimerRef.current);
                holdHideTimerRef.current = null;
            }
            setHoldVisible(true);
            return;
        }
        if (!holdVisible) return;
        if (holdHideTimerRef.current) clearTimeout(holdHideTimerRef.current);
        holdHideTimerRef.current = setTimeout(() => {
            holdHideTimerRef.current = null;
            setHoldVisible(false);
            wasGeneratingRef.current = false;
            startTimeRef.current = null;
            setHardStop(false);
        }, GENERATE_HOLD_MS);
        return () => {
            if (holdHideTimerRef.current) {
                clearTimeout(holdHideTimerRef.current);
                holdHideTimerRef.current = null;
            }
        };
    }, [isGenerating, hardStop, holdVisible]);

    useEffect(() => {
        if (!isKlingO1 || !nodeId) return;
        const handleKlingO1VideoComplete = () => stopTimer();
        window.addEventListener('klingO1VideoComplete', handleKlingO1VideoComplete as EventListener);
        return () => {
            window.removeEventListener('klingO1VideoComplete', handleKlingO1VideoComplete as EventListener);
        };
    }, [isKlingO1, nodeId]);

    useEffect(() => {
        if (!isKlingO1 || !nodeId) return;
        const handleAssetDownloadComplete = (e: CustomEvent) => {
            const { assetId } = e.detail;
            if (assetId && assetId.includes(nodeId)) stopTimer();
        };
        window.addEventListener('assetDownloadComplete', handleAssetDownloadComplete as EventListener);
        return () => {
            window.removeEventListener('assetDownloadComplete', handleAssetDownloadComplete as EventListener);
        };
    }, [isKlingO1, nodeId]);

    // 走时：holdVisible 期间持续 tick（含 isGenerating 短闪断）
    useEffect(() => {
        if (!holdVisible || hardStop) {
            if (clockUnsubscribeRef.current) {
                clockUnsubscribeRef.current();
                clockUnsubscribeRef.current = null;
            }
            return;
        }

        if (!wasGeneratingRef.current || startTimeRef.current == null) {
            startTimeRef.current = nodeId ? markGenerationTimerStart(nodeId) : Date.now();
        }
        wasGeneratingRef.current = true;

        const tick = (now = Date.now()) => {
            const el = displayRef.current;
            if (!el || !startTimeRef.current) return;
            const sec = (now - startTimeRef.current) / 1000;
            const [whole, frac] = sec.toFixed(1).split('.');
            el.textContent = whole;
            const fracEl = el.nextElementSibling;
            if (fracEl) fracEl.textContent = `.${frac}s`;
        };

        tick();
        if (!clockUnsubscribeRef.current) {
            clockUnsubscribeRef.current = generationUiClock.subscribe(TIMER_TICK_MS, tick);
        }

        return () => {
            if (clockUnsubscribeRef.current) {
                clockUnsubscribeRef.current();
                clockUnsubscribeRef.current = null;
            }
        };
    }, [holdVisible, hardStop, nodeId]);

    useEffect(() => {
        return () => {
            if (holdHideTimerRef.current) clearTimeout(holdHideTimerRef.current);
            clockUnsubscribeRef.current?.();
            clockUnsubscribeRef.current = null;
        };
    }, []);

    if (!holdVisible || hardStop) return null;

    return (
        <span className={`gen-timer-pill ${className}`}>
            <span className="gen-timer-text"><span ref={displayRef} className="gen-timer-int" /><span className="gen-timer-frac" /></span>
        </span>
    );
});

GenerationTimer.displayName = 'GenerationTimer';

export default GenerationTimer;
