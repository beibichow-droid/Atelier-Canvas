import React, { Component, Suspense, useState, type ErrorInfo, type ReactNode } from 'react';
import { isChunkLoadError, lazyWithRetry, resetFailedLazyImports } from './lazyWithRetry';
import { safeReload } from '../utils/safeReload';
import { tUi, useUiLanguage } from '../i18n/uiLanguage';


type LazyChunkErrorBoundaryProps = {
    children: ReactNode;
    onRetry: () => void;
    fallback?: ReactNode;
};

type LazyChunkErrorBoundaryState = {
    error: Error | null;
    recovered: boolean;
};

class LazyChunkErrorBoundary extends Component<LazyChunkErrorBoundaryProps, LazyChunkErrorBoundaryState> {
    state: LazyChunkErrorBoundaryState = { error: null, recovered: false };
    recoveryTimer: ReturnType<typeof setTimeout> | undefined;

    static getDerivedStateFromError(error: Error) {
        return { error };
    }

    componentDidCatch(error: Error, info: ErrorInfo) {
        console.warn('[LazyChunkErrorBoundary]', error, info.componentStack);
        if (isChunkLoadError(error) && !this.state.recovered) {
            this.recoveryTimer = setTimeout(() => {
                resetFailedLazyImports();
                this.setState({ error: null, recovered: true });
                this.props.onRetry();
            }, 300);
        }
    }

    componentWillUnmount() {
        clearTimeout(this.recoveryTimer);
    }

    render() {
        if (this.state.error) {
            if (isChunkLoadError(this.state.error) && !this.state.recovered) return this.props.fallback ?? null;
            return (
                <div
                    className="fixed inset-0 z-[300] flex items-center justify-center bg-black/55 p-6"
                    role="alert"
                >
                    <div className="max-w-md rounded-xl border border-zinc-600/80 bg-zinc-900/95 px-5 py-4 text-center shadow-xl">
                        <p className="text-sm font-medium text-zinc-100">{tUi("面板加载失败")}</p>
                        <p className="mt-2 text-xs leading-relaxed text-zinc-400">
                            {isChunkLoadError(this.state.error) ? tUi("模块暂时无法加载。请重试，或刷新页面。") : tUi("面板运行遇到错误，请重试；若仍失败，可在控制台查看详情。")}
                        </p>
                        <div className="mt-4 flex items-center justify-center gap-2">
                            <button
                                type="button"
                                className="rounded-md bg-sky-600 px-3 py-1.5 text-xs text-white hover:bg-sky-500"
                                onClick={() => {
                                    resetFailedLazyImports();
                                    this.setState({ error: null });
                                    this.props.onRetry();
                                }}
                            >
                                {tUi("重试")}</button>
                            <button
                                type="button"
                                className="rounded-md border border-zinc-600 px-3 py-1.5 text-xs text-zinc-200 hover:bg-zinc-800"
                                onClick={() => safeReload('lazy_chunk_manual_reload')}
                            >
                                {tUi("刷新页面")}</button>
                        </div>
                    </div>
                </div>
            );
        }
        return this.props.children;
    }
}

/** 打开时才挂载并加载 chunk，关闭即卸载以释放内存 */
export function MountWhen({
    show,
    children,
    fallback = null,
}: {
    show: boolean;
    children: ReactNode;
    fallback?: ReactNode;
}) {
    useUiLanguage();
    const [loadAttempt, setLoadAttempt] = useState(0);
    if (!show) return null;
    return (
        <LazyChunkErrorBoundary fallback={fallback} onRetry={() => setLoadAttempt((n) => n + 1)}>
            <Suspense fallback={fallback} key={loadAttempt}>
                {children}
            </Suspense>
        </LazyChunkErrorBoundary>
    );
}

/** 懒加载等待时的纸感弹窗壳：遮罩 + 标题栏立即可见 + 骨架占位，避免点击后空白等待 */
export function SketchModalLoadingShell({
    isDark,
    title,
    onClose,
}: {
    isDark: boolean;
    title: string;
    onClose: () => void;
}) {
    useUiLanguage();
    return (
        <div
            className="sketch-modal-overlay sketch-modal-enter fixed inset-0 z-[100] flex items-center justify-center p-4"
            onClick={onClose}
        >
            {/* 面板本身不播入场动画：避免与真实面板挂载时重复播放造成「闪一下」 */}
            <div
                className={`sketch-modal w-[700px] max-h-[90vh] min-h-[320px] overflow-hidden flex flex-col ${
                    isDark ? 'sketch-modal-dark' : ''
                }`}
                onClick={(e) => e.stopPropagation()}
            >
                <div className={isDark ? 'sketch-modal-header sketch-modal-header-dark' : 'sketch-modal-header'}>
                    <h3 className={`sketch-section-title ${isDark ? 'text-zinc-200' : 'text-zinc-800'}`}>{title}</h3>
                    <button
                        type="button"
                        onClick={onClose}
                        className={isDark ? 'sketch-modal-close sketch-modal-close-dark' : 'sketch-modal-close'}
                        aria-label={tUi("关闭")}
                    >
                        ×
                    </button>
                </div>
                <div className="flex-1 min-h-[240px] px-6 py-5 space-y-3" aria-hidden>
                    <div className={`h-4 w-1/3 rounded ${isDark ? 'bg-zinc-800' : 'bg-zinc-200'} sketch-skeleton-pulse`} />
                    <div className={`h-9 w-full rounded-lg ${isDark ? 'bg-zinc-800' : 'bg-zinc-200'} sketch-skeleton-pulse`} />
                    <div className={`h-9 w-full rounded-lg ${isDark ? 'bg-zinc-800' : 'bg-zinc-200'} sketch-skeleton-pulse`} />
                    <div className={`h-9 w-2/3 rounded-lg ${isDark ? 'bg-zinc-800' : 'bg-zinc-200'} sketch-skeleton-pulse`} />
                </div>
            </div>
        </div>
    );
}

/** Chat 侧栏懒加载壳：右侧轮廓立刻出现，避免 chunk 未命中时空白 */
export function SketchChatLoadingShell({
    isDark,
    chatWidth,
    canvasBackdropColor,
    onClose,
}: {
    isDark: boolean;
    chatWidth: number;
    canvasBackdropColor?: string;
    onClose: () => void;
}) {
    useUiLanguage();
    const width = Math.max(680, Math.min(typeof window !== 'undefined' ? window.innerWidth * 0.9 : chatWidth, chatWidth));
    return (
        <div
            className={`sketch-chat-panel sketch-chat-enter flex flex-col overflow-visible sketch-chat-panel--sidebar z-[45] max-w-[90vw] ${
                isDark ? 'sketch-chat-panel-dark' : ''
            }`}
            style={
                {
                    width,
                    minWidth: 680,
                    top: 0,
                    right: 0,
                    bottom: 0,
                    left: 'auto',
                    height: '100dvh',
                    '--sketch-chat-sidebar-backdrop': canvasBackdropColor || (isDark ? '#09090b' : '#dfdfdf'),
                } as React.CSSProperties
            }
        >
            <div className="sketch-chat-panel-body">
                <div className={isDark ? 'sketch-chat-header sketch-chat-header-dark' : 'sketch-chat-header'}>
                    <div className="min-w-0 flex-1 pr-2">
                        <span className={`sketch-chat-title ${isDark ? 'sketch-chat-title-dark' : ''}`}>{tUi("对话")}</span>
                    </div>
                    <button type="button" onClick={onClose} className="sketch-chat-header-btn" aria-label={tUi("关闭")}>
                        ×
                    </button>
                </div>
                <div className="flex-1 min-h-0" aria-hidden />
            </div>
        </div>
    );
}

/** 生成历史侧栏懒加载壳：左侧轮廓立刻出现，避免 chunk 未命中时空白 */
export function SketchHistoryLoadingShell({
    isDark,
    onClose,
}: {
    isDark: boolean;
    onClose: () => void;
}) {
    useUiLanguage();
    return (
        <div
            className={`side-panel-shell sketch-history-panel sketch-history-enter absolute left-0 top-2 bottom-2 w-[240px] z-40 flex flex-col rounded-2xl overflow-hidden ${
                isDark ? 'bg-[#111113] border border-white/[0.08] shadow-none' : 'bg-zinc-50 border border-[rgba(0,0,0,0.14)] shadow-none'
            }`}
        >
            <div
                className="p-3 flex justify-end items-center select-none"
            >
                <button type="button" onClick={onClose} title={tUi("关闭")} aria-label={tUi("关闭")}>
                    <span className={isDark ? 'text-zinc-500 text-xs' : 'text-zinc-400 text-xs'}>×</span>
                </button>
            </div>
            <div className="flex-1 min-h-0" aria-hidden />
        </div>
    );
}

/** 批量素材管理懒加载壳：毛玻璃遮罩 + 标题栏立刻出现（画布保持挂载） */
export function SketchBatchManageLoadingShell({
    isDark,
    onClose,
}: {
    isDark: boolean;
    onClose: () => void;
}) {
    useUiLanguage();
    return (
        <div className="sketch-assets-overlay fixed inset-0 z-[100] flex items-center justify-center p-4" onClick={onClose}>
            <div
                className={`sketch-assets-modal${isDark ? ' sketch-assets-modal-dark' : ''}`}
                onClick={(e) => e.stopPropagation()}
            >
                <div className="sketch-assets-header">
                    <div className="sketch-assets-header-left">
                        <div className="sketch-assets-header-icon" aria-hidden />
                        <div>
                            <h3 className="sketch-assets-title">{tUi("批量素材管理")}</h3>
                            <p className="sketch-assets-subtitle">{tUi("对选中的素材进行批量操作，提升管理效率")}</p>
                        </div>
                    </div>
                    <button type="button" onClick={onClose} className="sketch-assets-btn sketch-assets-btn-icon" title={tUi("关闭")} aria-label={tUi("关闭")}>
                        ×
                    </button>
                </div>
                <div className="flex-1 min-h-[280px]" aria-hidden />
            </div>
        </div>
    );
}

// —— Step 1: 3D 工作台（含 three.js）——
export const LazyPrevisStageEditor = lazyWithRetry(() =>
    import('../features/previsStage/PrevisStageEditor').then((m) => ({ default: m.PrevisStageEditor })),
);

export const LazyDirector3DWorkbench = lazyWithRetry(() =>
    import('../features/director3d/Director3DWorkbench').then((m) => ({ default: m.Director3DWorkbench })),
);

export const LazyThreeDOverlayHost = lazyWithRetry(() =>
    import('../features/threeD/ThreeDOverlayHost').then((m) => ({ default: m.ThreeDOverlayHost })),
);

// —— Step 2: 弹窗 / 全屏面板 ——
export const LazyCategorizedExportModal = lazyWithRetry(() =>
    import('../components/modals/CategorizedExportModal').then((m) => ({ default: m.CategorizedExportModal })),
);
export const LazySkillToWorkflowModal = lazyWithRetry(() =>
    import('../components/modals/SkillToWorkflowModal').then((m) => ({ default: m.SkillToWorkflowModal })),
);
export const LazyNodeCustomizationModal = lazyWithRetry(() =>
    import('../components/modals/NodeCustomizationModal').then((m) => ({ default: m.NodeCustomizationModal })),
);

const loadSettingsPanel = () =>
    import('../components/panels/SettingsPanel').then((m) => ({ default: m.SettingsPanel }));
const loadConsolePanel = () =>
    import('../components/panels/ConsolePanel').then((m) => ({ default: m.ConsolePanel }));
const loadCanvasFeatureWorkspace = () =>
    import('../components/canvasFeatures/CanvasFeatureWorkspace').then((m) => ({
        default: m.CanvasFeatureWorkspace,
    }));

export const LazySettingsPanel = lazyWithRetry(loadSettingsPanel);
export const LazyConsolePanel = lazyWithRetry(loadConsolePanel);
export const LazyCanvasFeatureWorkspace = lazyWithRetry(loadCanvasFeatureWorkspace);
export { SettingsWorkspaceLoadingShell } from '../components/settings/SettingsWorkspaceShell';
export { CanvasFeatureWorkspaceLoadingShell } from '../components/canvasFeatures/CanvasFeatureWorkspace';

/** 空闲 / 悬停预取：点击时 chunk 已在缓存，面板可立刻挂载 */
export function prefetchSettingsAndStoragePanels(): void {
    void LazySettingsPanel.preload().catch(() => {});
}

export function prefetchCanvasFeatureWorkspace(): void {
    void loadCanvasFeatureWorkspace().catch(() => {});
}

export function prefetchConsolePanel(): void {
    void loadConsolePanel().catch(() => {});
}

let prefetchScheduled = false;
export function schedulePrefetchSettingsStoragePanels(): void {
    if (prefetchScheduled || typeof window === 'undefined') return;
    prefetchScheduled = true;
    const run = () => prefetchSettingsAndStoragePanels();
    const w = window as Window & {
        requestIdleCallback?: (cb: () => void, opts?: { timeout?: number }) => number;
    };
    if (typeof w.requestIdleCallback === 'function') {
        w.requestIdleCallback(run, { timeout: 0 });
    }
    window.setTimeout(run, 0);
}

const loadBatchManageModal = () => import('../components/panels/BatchManageModal');

export const LazyBatchManageModal = lazyWithRetry(loadBatchManageModal);

/** 空闲 / 悬停预取：点击时批量素材管理 chunk 已在缓存 */
export function prefetchBatchManageModal(): void {
    void loadBatchManageModal().catch(() => {});
}

let batchManagePrefetchScheduled = false;
export function schedulePrefetchBatchManageModal(): void {
    if (batchManagePrefetchScheduled || typeof window === 'undefined') return;
    batchManagePrefetchScheduled = true;
    const run = () => prefetchBatchManageModal();
    const w = window as Window & {
        requestIdleCallback?: (cb: () => void, opts?: { timeout?: number }) => number;
    };
    if (typeof w.requestIdleCallback === 'function') {
        w.requestIdleCallback(run, { timeout: 3000 });
    } else {
        window.setTimeout(run, 1600);
    }
}

export const LazyAiRoleLibraryFullscreen = lazyWithRetry(() =>
    import('../components/panels/AiRoleLibraryFullscreen').then((m) => ({ default: m.AiRoleLibraryFullscreen })),
);
export const LazySaveToMaterialLibraryModal = lazyWithRetry(() =>
    import('../components/panels/SaveToMaterialLibraryModal').then((m) => ({ default: m.SaveToMaterialLibraryModal })),
);
export const LazyCreateCharacterModal = lazyWithRetry(() =>
    import('../components/panels/CreateCharacterModal').then((m) => ({ default: m.CreateCharacterModal })),
);
export const LazyCreateKlingSubjectModal = lazyWithRetry(() =>
    import('../components/panels/CreateKlingSubjectModal').then((m) => ({ default: m.CreateKlingSubjectModal })),
);

const loadChatPanel = () =>
    import('../components/panels/ChatPanel').then((m) => ({ default: m.ChatPanel }));

export const LazyChatPanel = lazyWithRetry(loadChatPanel);

/** 空闲 / 悬停预取：点击时 Chat chunk 已在缓存 */
export function prefetchChatPanel(): void {
    void loadChatPanel().catch(() => {});
}

let chatPrefetchScheduled = false;
export function schedulePrefetchChatPanel(): void {
    if (chatPrefetchScheduled || typeof window === 'undefined') return;
    chatPrefetchScheduled = true;
    const run = () => prefetchChatPanel();
    const w = window as Window & {
        requestIdleCallback?: (cb: () => void, opts?: { timeout?: number }) => number;
    };
    if (typeof w.requestIdleCallback === 'function') {
        w.requestIdleCallback(run, { timeout: 2800 });
    } else {
        window.setTimeout(run, 1400);
    }
}

export const LazyScriptWriterPanel = lazyWithRetry(() =>
    import('../components/panels/ScriptWriterPanel').then((m) => ({ default: m.ScriptWriterPanel })),
);

// —— Step 3: 历史 / 素材侧栏（及其他按需侧栏，避免首屏拉取 panels chunk）——
const loadHistoryPanel = () =>
    import('../components/panels/HistoryPanel').then((m) => ({ default: m.HistoryPanel }));

export const LazyHistoryPanel = lazyWithRetry(loadHistoryPanel);

/** 空闲 / 悬停预取：点击时生成历史 chunk 已在缓存 */
export function prefetchHistoryPanel(): void {
    void loadHistoryPanel().catch(() => {});
}

let historyPrefetchScheduled = false;
export function schedulePrefetchHistoryPanel(): void {
    if (historyPrefetchScheduled || typeof window === 'undefined') return;
    historyPrefetchScheduled = true;
    const run = () => prefetchHistoryPanel();
    const w = window as Window & {
        requestIdleCallback?: (cb: () => void, opts?: { timeout?: number }) => number;
    };
    if (typeof w.requestIdleCallback === 'function') {
        w.requestIdleCallback(run, { timeout: 2800 });
    } else {
        window.setTimeout(run, 1400);
    }
}
export const LazyMaterialLibrarySidebar = lazyWithRetry(() =>
    import('../components/panels/MaterialLibrarySidebar').then((m) => ({ default: m.MaterialLibrarySidebar })),
);
export const LazyCharactersSidebar = lazyWithRetry(() =>
    import('../components/panels/CharactersSidebar').then((m) => ({ default: m.CharactersSidebar })),
);
export const LazyPoseReferenceSidebar = lazyWithRetry(() =>
    import('../components/panels/PoseReferenceSidebar').then((m) => ({ default: m.PoseReferenceSidebar })),
);
export const LazyProjectPanel = lazyWithRetry(() =>
    import('../components/panels/ProjectPanel').then((m) => ({ default: m.ProjectPanel })),
);
export const LazyRhAppLibrarySidebar = lazyWithRetry(() =>
    import('../components/panels/RhAppLibrarySidebar').then((m) => ({ default: m.RhAppLibrarySidebar })),
);
export const LazyKlingSubjectsSidebar = lazyWithRetry(() =>
    import('../components/panels/KlingSubjectsSidebar').then((m) => ({ default: m.KlingSubjectsSidebar })),
);
// —— Step 4: 推迟重型 hook（useScriptWriter / usePoseReferenceLibrary）——

export const LazyPoseReferenceHost = lazyWithRetry(() =>
    import('./PoseReferenceHost').then((m) => ({ default: m.PoseReferenceHost })),
);
export const LazyWorkspaceBrowserHost = lazyWithRetry(() =>
    import('./workspaceBrowser/WorkspaceBrowserHost').then((m) => ({ default: m.WorkspaceBrowserHost })),
);
