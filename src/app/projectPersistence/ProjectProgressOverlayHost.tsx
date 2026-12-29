import { memo, useEffect } from 'react';
import '../../components/UI/projectOpenToast.css';
import type { ProjectSaveReceipt } from '../projectLifecycle/projectSaveSession';
import { useProjectSaveCompletion } from './useProjectSaveCompletion';
import { useProjectProgress } from './useProjectProgress';
import type { ProjectProgressSource } from './projectProgressStore';
import { useToasts } from '../../utils/toastStore';
import { isTitlebarDownloadAvailable, titlebarDownloadFinish, titlebarProgressClear, titlebarProgressSet, useTitlebarDownload } from '../download/titlebarDownloadStore';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


type Props = {
    isDark: boolean;
    projectSaving: boolean;
    projectLoading: boolean;
    receipt: ProjectSaveReceipt | null;
    progressStore: ProjectProgressSource;
};

/** Only this presentation subtree subscribes to progress and completion timer ticks. */
export const ProjectProgressOverlayHost = memo(function ProjectProgressOverlayHost({
    isDark, projectSaving, projectLoading, receipt, progressStore,
}: Props) {
    useUiLanguage();
    const projectProgress = useProjectProgress(progressStore)!;
    const projectSaveCompleteVisible = useProjectSaveCompletion(projectSaving, receipt);
    const toasts = useToasts();
    const titlebar = useTitlebarDownload();
    const hasCompletionToast = toasts.some(toast => toast.placement === 'canvas-top' && toast.noticeKey !== 'download')
        || (titlebar.phase !== 'idle' && titlebar.phase !== 'running' && titlebar.noticeKey === 'project');
    const isProjectBusy = projectSaving || projectLoading || (projectSaveCompleteVisible && !hasCompletionToast);
    const label = projectSaveCompleteVisible
        ? '保存完成'
        : projectSaving
        ? '项目管理保存中'
        : '项目管理加载中';

    const progressPercent = projectSaveCompleteVisible ? 100 : projectProgress.percent;

    // 加载阶段根据百分比推断描述文字（message 为空时兜底）
    const stageHint = projectLoading && !projectProgress.message
        ? progressPercent < 20 ? '加载项目文件...'
        : progressPercent < 40 ? '处理资源引用...'
        : progressPercent < 65 ? '恢复画布素材...'
        : progressPercent < 80 ? '同步元数据...'
        : '应用到画布...'
        : projectProgress.message;

    // 有自绘标题栏时，保存/加载进度改在标题栏胶囊里显示，画布上方不再弹卡片
    const inTitlebar = isTitlebarDownloadAvailable();
    const running = projectSaving || projectLoading;
    const saveDoneFallback = projectSaveCompleteVisible && !hasCompletionToast;
    useEffect(() => {
        if (!inTitlebar) return;
        if (running) titlebarProgressSet('project', projectSaving ? '正在保存项目' : '正在打开项目', progressPercent, stageHint || undefined);
        else if (saveDoneFallback) titlebarDownloadFinish('done', '保存完成', 2600, 'project');
        else titlebarProgressClear('project');
    }, [inTitlebar, running, projectSaving, saveDoneFallback, progressPercent, stageHint]);
    useEffect(() => () => titlebarProgressClear('project'), []);

    return <>
        {/* 保存与加载共用画布上方的状态提示样式。 */}
        {isProjectBusy && !inTitlebar && (
            <div
                data-project-opening={isDark ? 'dark' : 'light'}
                className="flex h-fit w-[300px] max-w-full flex-col gap-2 px-4 py-3"
                style={{ pointerEvents: 'none' }}
            >
                {/* 标题行 */}
                <div className="w-full flex items-center justify-between">
                    <span
                        className={`text-[10px] font-mono tracking-wider uppercase ${
                            isDark ? 'text-zinc-400' : 'text-white/90'
                        }`}
                    >
                        {tUi(label)}
                    </span>
                    <span
                        className={`text-[10px] font-semibold tabular-nums ${
                            isDark ? 'text-zinc-300' : 'text-white'
                        }`}
                    >
                        {progressPercent}%
                    </span>
                </div>
        
                {/* 进度条 */}
                <div
                    className={`w-full h-1.5 rounded-full overflow-hidden ${
                        isDark ? 'bg-zinc-800' : 'bg-white/30'
                    }`}
                >
                    <div
                        className={`h-full rounded-full transition-all duration-300 ease-out ${
                            isDark
                                ? projectLoading
                                    ? 'bg-gradient-to-r from-violet-400 to-cyan-400'
                                    : 'bg-white/90'
                                : 'bg-white'
                        }`}
                        style={{ width: `${progressPercent}%` }}
                    />
                </div>
        
                {/* 详细消息 */}
                {!projectSaveCompleteVisible && stageHint && (
                    <span
                        className={`text-[11px] truncate w-full text-center ${
                            isDark ? 'text-zinc-500' : 'text-white/80'
                        }`}
                    >
                        {tUi(stageHint)}
                    </span>
                )}
            </div>
        )}
    </>;
});
