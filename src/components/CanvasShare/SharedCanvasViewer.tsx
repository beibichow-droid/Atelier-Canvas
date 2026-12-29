import { useEffect, useMemo, useState } from 'react';
import {
    ChevronDown,
    Cloud,
    HardDrive,
    LoaderCircle,
    Maximize2,
    RotateCcw,
    X,
} from 'lucide-react';
import { closeSharedCanvasPreview } from '../../stores/canvasShareStore';
import {
    importSharedCanvasProject,
    type SharedCanvasImportMode,
    type SharedCanvasImportProgress,
    type SharedCanvasImportResult,
} from '../../utils/canvasShareImport';
import {
    buildSharedCanvasSnapshot,
    type CanvasShareSourceDocument,
    type SharedCanvasSnapshotV1,
} from '../../utils/canvasShareSnapshot';
import {
    isMediaHostingConfigured,
    loadMediaHostingOssConfig,
} from '../../utils/mediaHostingOss';
import { openSettingsPanel } from '../../utils/settingsStorageModalStore';
import { openStudioProject } from '../../app/studioShell/studioShellStore';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';
import './SharedCanvasViewer.css';

export type SharedCanvasSandboxBarProps = {
    isDark: boolean;
    snapshot: SharedCanvasSnapshotV1;
    liveNodeCount?: number;
    readLiveDocument: () => CanvasShareSourceDocument;
    onReset: () => void;
    onFit: () => void;
    onBeforeOpenSavedProject: () => void;
};

/**
 * 分享预览顶部居中苹果风中性玻璃胶囊：配色对齐 Atelier 原生画布底色与节点表面。
 * 画布本体 100% 复用 Atelier 原生节点与渲染引擎，所有操作仅发生在本地沙盒内存。
 */
export function SharedCanvasSandboxBar({
    isDark,
    snapshot,
    liveNodeCount,
    readLiveDocument,
    onReset,
    onFit,
    onBeforeOpenSavedProject,
}: SharedCanvasSandboxBarProps) {
    useUiLanguage();
    const [saveMenuOpen, setSaveMenuOpen] = useState(false);
    const [importing, setImporting] = useState<SharedCanvasImportProgress | null>(null);
    const [importResult, setImportResult] = useState<SharedCanvasImportResult | null>(null);
    const [importError, setImportError] = useState<string | null>(null);

    const hasViewerOss = useMemo(() => {
        try {
            return isMediaHostingConfigured(loadMediaHostingOssConfig());
        } catch {
            return false;
        }
    }, [saveMenuOpen]);

    const totalMedia = useMemo(
        () => snapshot.nodes.reduce((acc, n) => acc + n.media.length, 0),
        [snapshot.nodes],
    );

    useEffect(() => {
        const onPointerDown = () => setSaveMenuOpen(false);
        if (!saveMenuOpen) return;
        window.addEventListener('pointerdown', onPointerDown);
        return () => window.removeEventListener('pointerdown', onPointerDown);
    }, [saveMenuOpen]);

    const handleImport = async (mode: SharedCanvasImportMode) => {
        setSaveMenuOpen(false);
        setImportError(null);
        setImportResult(null);
        setImporting({ current: 0, total: totalMedia, message: tUi('正在准备副本…') });
        try {
            // 基于当前沙盒实时状态构建白名单快照，保留查看者已调整的布局与参数
            const liveDoc = readLiveDocument();
            let effectiveSnapshot: SharedCanvasSnapshotV1 = snapshot;
            try {
                effectiveSnapshot = buildSharedCanvasSnapshot(liveDoc, undefined, {
                    createdAt: snapshot.createdAt,
                    updatedAt: Date.now(),
                }).snapshot;
            } catch {
                // 若查看者在本地粘贴了敏感字段特征文本，退回原始安全快照
                effectiveSnapshot = snapshot;
            }
            const res = await importSharedCanvasProject(effectiveSnapshot, mode, (p) => setImporting(p));
            setImportResult(res);
        } catch (err) {
            setImportError(err instanceof Error ? err.message : String(err));
        } finally {
            setImporting(null);
        }
    };

    const handleOpenSavedProject = () => {
        if (!importResult) return;
        const { projectId, projectName } = importResult;
        onBeforeOpenSavedProject();
        closeSharedCanvasPreview();
        openStudioProject(projectId, projectName);
    };

    const displayNodeCount = liveNodeCount ?? snapshot.nodes.length;
    const isLocallyModified = liveNodeCount !== undefined && liveNodeCount !== snapshot.nodes.length;

    return (
        <div
            className={`scv-sandbox-shell ${isDark ? 'is-dark' : 'is-light'}`}
            onPointerDown={(e) => e.stopPropagation()}
        >
            <div className="scv-sandbox-pill" role="region" aria-label={tUi('分享预览控制栏')}>
                <span
                    className={`scv-dot ${isLocallyModified ? 'is-modified' : ''}`}
                    aria-hidden="true"
                />
                <div className="scv-title-group">
                    <span className="scv-bar-title" title={snapshot.projectName}>
                        {snapshot.projectName}
                    </span>
                    <span
                        className={`scv-bar-tag ${isLocallyModified ? 'is-modified' : ''}`}
                        title={tUi('仅在本地操作，不影响原分享链接')}
                    >
                        {isLocallyModified ? tUi('已本地调整') : tUi('分享预览')}
                    </span>
                </div>
                <span className="scv-bar-meta">
                    {`${displayNodeCount} ${tUi('节点')} · ${totalMedia} ${tUi('媒体')}`}
                </span>

                <span className="scv-divider" aria-hidden="true" />

                <button
                    type="button"
                    className={`scv-btn ${isLocallyModified ? 'is-ghost-highlight' : ''}`}
                    title={tUi('还原为分享人原始状态')}
                    onClick={onReset}
                >
                    <RotateCcw size={12.5} strokeWidth={1.85} />
                    <span>{tUi('重置')}</span>
                </button>

                <button
                    type="button"
                    className="scv-btn is-icon"
                    title={tUi('适应画布')}
                    aria-label={tUi('适应画布')}
                    onClick={onFit}
                >
                    <Maximize2 size={13} strokeWidth={1.85} />
                </button>

                <div className="scv-menu-wrap">
                    <button
                        type="button"
                        className="scv-btn is-primary"
                        disabled={Boolean(importing)}
                        onClick={() => setSaveMenuOpen((v) => !v)}
                    >
                        {importing ? (
                            <>
                                <LoaderCircle size={13} className="cs-spin" />
                                <span>{importing.message}</span>
                            </>
                        ) : (
                            <>
                                <span>{tUi('保存副本')}</span>
                                <ChevronDown size={13} strokeWidth={2.1} />
                            </>
                        )}
                    </button>
                    {saveMenuOpen && (
                        <div className="scv-menu" role="menu">
                            <button
                                type="button"
                                role="menuitem"
                                className="scv-menu-item"
                                onClick={() => void handleImport('local')}
                            >
                                <span className="scv-menu-icon" aria-hidden="true">
                                    <HardDrive size={14} strokeWidth={1.75} />
                                </span>
                                <span className="scv-menu-copy">
                                    <strong>{tUi('保存为本地项目')}</strong>
                                    <span>{tUi('保留当前改动到本机，用自己的密钥继续生成')}</span>
                                </span>
                            </button>
                            <button
                                type="button"
                                role="menuitem"
                                className="scv-menu-item"
                                disabled={!hasViewerOss}
                                onClick={() => void handleImport('oss')}
                            >
                                <span className="scv-menu-icon" aria-hidden="true">
                                    <Cloud size={14} strokeWidth={1.75} />
                                </span>
                                <span className="scv-menu-copy">
                                    <strong>{tUi('保存并转存到我的 OSS')}</strong>
                                    <span>
                                        {hasViewerOss
                                            ? tUi('直传至你的图床，与分享人完全隔离')
                                            : tUi('需先在「设置 → 画布功能 → 图床」配置 OSS')}
                                    </span>
                                </span>
                            </button>
                            {!hasViewerOss && (
                                <>
                                    <div className="scv-menu-sep" aria-hidden="true" />
                                    <button
                                        type="button"
                                        className="scv-menu-link"
                                        onClick={() => {
                                            setSaveMenuOpen(false);
                                            openSettingsPanel('Canvas');
                                        }}
                                    >
                                        {tUi('去配置我的图床 →')}
                                    </button>
                                </>
                            )}
                        </div>
                    )}
                </div>

                <button
                    type="button"
                    className="scv-btn is-close"
                    title={tUi('退出预览')}
                    aria-label={tUi('退出预览')}
                    onClick={closeSharedCanvasPreview}
                >
                    <X size={13.5} strokeWidth={2} />
                </button>
            </div>

            {importResult && (
                <div className="scv-toast">
                    <span>
                        {importResult.mode === 'oss'
                            ? `${tUi('已转存到你的 OSS 并创建副本')}（${importResult.transferredCount}${importResult.failedCount > 0 ? `，${tUi('失败')} ${importResult.failedCount}` : ''}）`
                            : `${tUi('已保存为本地副本')}（${importResult.transferredCount}${importResult.failedCount > 0 ? `，${tUi('失败')} ${importResult.failedCount}` : ''}）`}
                    </span>
                    <button type="button" className="scv-btn is-primary" onClick={handleOpenSavedProject}>
                        {tUi('打开项目')}
                    </button>
                </div>
            )}

            {importError && (
                <div className="scv-toast is-err" role="alert">
                    <span>{importError}</span>
                    <button type="button" className="scv-btn" onClick={() => setImportError(null)}>
                        {tUi('知道了')}
                    </button>
                </div>
            )}
        </div>
    );
}

export default SharedCanvasSandboxBar;
