import React, { useEffect, useRef, useSyncExternalStore } from 'react';
import type { Dispatch, SetStateAction } from 'react';
import type { CanvasNode } from '../../types';
import { MediaAdjustPanelChrome } from '../../components/UI/mediaAdjust/MediaAdjustPanelChrome';
import { showAppToast } from '../../utils/appToastBridge';
import { describeLocalInferenceFailure } from '../../utils/originCleanImage';
import {
    cancelMattingJob,
    clearMattingJob,
    getMattingJob,
    startMattingJob,
    subscribeMattingJobs,
} from './mattingJobManager';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


export function LocalMattingProgressPanel({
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
    const nodeId = sourceNode.id;
    const job = useSyncExternalStore(
        subscribeMattingJobs,
        () => getMattingJob(nodeId),
    );
    const startedRef = useRef(false);

    // 打开时启动任务；任务挂在管理器上，关掉面板（点画布/切节点）不会中断它。
    useEffect(() => {
        if (!open || !generateId || !setNodes) return;
        // 清掉同节点上一次遗留的终态任务，避免复用到已完成/报错的状态。
        const prev = getMattingJob(nodeId);
        if (prev && prev.status !== 'running') clearMattingJob(nodeId);
        startedRef.current = true;
        startMattingJob({ sourceNode, nodes, generateId, setNodes, setSelectedNodeId });
        return () => {
            startedRef.current = false;
        };
        // 只在打开时启动一次
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [open, nodeId]);

    // 任务结束后提示并收起面板；结束时清状态，让同一节点可再次抠图。
    useEffect(() => {
        if (!open || !job || !startedRef.current) return;
        if (job.status === 'done') {
            showAppToast('success', 'Apple 抠图已添加为新节点');
            clearMattingJob(nodeId);
            onClose();
        } else if (job.status === 'error') {
            showAppToast('error', describeLocalInferenceFailure(new Error(job.error || ''), 'Apple 抠图失败'));
            clearMattingJob(nodeId);
            onClose();
        } else if (job.status === 'cancelled') {
            showAppToast('info', '已取消抠图');
            clearMattingJob(nodeId);
            onClose();
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [open, job?.status]);

    if (!open) return null;

    const percent = job?.percent ?? 2;
    const progressText = job?.text ?? '正在准备...';

    return (
        <MediaAdjustPanelChrome
            title={tUi("Apple 抠图")}
            testId="local-matting-panel"
            dataAttr="data-local-matting-panel"
            width={360}
            generatePlacement="footer"
            bodyClassName="px-4 pb-2"
            onClose={onClose}
            onGenerate={() => cancelMattingJob(nodeId)}
            generateTitle="停止抠图"
            footer={
                <div className="flex min-w-0 flex-1 items-center gap-2">
                    <div className="min-w-0 flex-1">
                        <div className="truncate text-[11px] text-white/45">{progressText || tUi("正在准备...")}</div>
                        <div className="mt-1 h-1 overflow-hidden rounded-full bg-white/10">
                            <div
                                className="h-full rounded-full bg-white/80 transition-[width] duration-300"
                                style={{ width: `${percent}%` }}
                            />
                        </div>
                    </div>
                    <span className="tabular-nums text-[11px] text-white/55">{percent}%</span>
                </div>
            }
        >
            <div className="text-[11px] text-white/40">{tUi("正在用本地模型抠出主体，首次约需下载 176MB 模型")}</div>
        </MediaAdjustPanelChrome>
    );
}
