import React, { useEffect, useRef, useState } from 'react';
import type { Dispatch, SetStateAction } from 'react';
import type { CanvasNode } from '../../types';
import { MediaAdjustPanelChrome } from '../../components/UI/mediaAdjust/MediaAdjustPanelChrome';
import { showAppToast } from '../../utils/appToastBridge';
import { describeLocalInferenceFailure } from '../../utils/originCleanImage';
import { runImageDepthToNode } from './convertDepthImage';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


export function ImageDepthProgressPanel({
    open,
    sourceNode,
    nodes,
    generateId,
    setNodes,
    setSelectedNodeId,
    onClose,
}: {
    open: boolean;
    sourceNode: CanvasNode;
    nodes?: CanvasNode[];
    generateId?: () => string;
    setNodes?: Dispatch<SetStateAction<CanvasNode[]>>;
    setSelectedNodeId?: Dispatch<SetStateAction<string | null>>;
    onClose: () => void;
}) {
    useUiLanguage();
    const abortRef = useRef<AbortController | null>(null);
    const [progress, setProgress] = useState(0);
    const [progressText, setProgressText] = useState('正在准备...');

    useEffect(() => {
        if (!open || !generateId || !setNodes) return;
        const controller = new AbortController();
        abortRef.current = controller;
        setProgress(2);
        setProgressText('正在准备...');
        void runImageDepthToNode({
            sourceNode,
            nodes,
            generateId,
            setNodes,
            setSelectedNodeId,
            signal: controller.signal,
            onProgress: ({ percent, text }) => {
                setProgress(percent);
                setProgressText(text);
            },
        })
            .then(() => {
                if (controller.signal.aborted) return;
                showAppToast('success', '深度图已添加为新节点');
                onClose();
            })
            .catch((err) => {
                const cancelled = Boolean((err as { cancelled?: boolean })?.cancelled) || controller.signal.aborted;
                if (!cancelled) {
                    showAppToast('error', describeLocalInferenceFailure(err, '深度提取失败'));
                } else {
                    showAppToast('info', '已取消深度转换');
                }
                onClose();
            })
            .finally(() => {
                if (abortRef.current === controller) abortRef.current = null;
            });
        return () => {
            controller.abort();
            if (abortRef.current === controller) abortRef.current = null;
        };
        // 只在打开时启动一次，避免节点对象每帧变化导致中断
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [open]);

    if (!open) return null;

    return (
        <MediaAdjustPanelChrome
            title={tUi("深度提取")}
            testId="image-depth-panel"
            dataAttr="data-image-depth-panel"
            width={360}
            generatePlacement="footer"
            bodyClassName="px-4 pb-2"
            onClose={() => {
                abortRef.current?.abort();
                onClose();
            }}
            onGenerate={() => abortRef.current?.abort()}
            generateTitle="停止转换"
            footer={
                <div className="flex min-w-0 flex-1 items-center gap-2">
                    <div className="min-w-0 flex-1">
                        <div className="truncate text-[11px] text-white/45">{progressText || tUi("正在准备...")}</div>
                        <div className="mt-1 h-1 overflow-hidden rounded-full bg-white/10">
                            <div
                                className="h-full rounded-full bg-white/80 transition-[width] duration-300"
                                style={{ width: `${progress}%` }}
                            />
                        </div>
                    </div>
                    <span className="tabular-nums text-[11px] text-white/55">{progress}%</span>
                </div>
            }
        >
            <div className="text-[11px] text-white/40">{tUi("正在把当前图片转为深度图")}</div>
        </MediaAdjustPanelChrome>
    );
}
