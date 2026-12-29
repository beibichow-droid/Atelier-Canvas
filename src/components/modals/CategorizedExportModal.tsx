/**
 * 分类导出模态框 - 简化版
 * 用户输入项目名称，选择导出方式（传统JSON或文件夹）
 */

import React, { useState, useEffect } from 'react';
import {
    X,
    Download,
    Upload,
    Loader,
    Settings,
    Pencil,
    FolderOpen,
    LayoutDashboard,
    Image,
    Network,
    Check,
    ChevronRight,
    Box,
    Type,
    PenTool,
    Clock,
    MessageSquare,
    AlertCircle,
} from 'lucide-react';
import { useCategorizedExport } from '../../hooks/useCategorizedExport';
import { useTauriCategorizedExport } from '../../hooks/useTauriCategorizedExport';
import { useTauriCategorizedImport } from '../../hooks/useTauriCategorizedImport';
import { useTauriJsonImport } from '../../hooks/useTauriJsonImport';
import type { CanvasNode, Connection, NodeGroup } from '../../types';
import { useProjectImportFeedback } from '../../app/projectLifecycle/useProjectImportFeedback';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


interface CategorizedExportModalProps {
    importDocument: Parameters<typeof useTauriJsonImport>[0]['importDocument'];
    isOpen: boolean;
    onClose: () => void;
    isDark?: boolean;
    nodes: CanvasNode[];
    connections: Connection[];
    groups: NodeGroup[];
    canvasTextBoxes?: any[];
    canvasDoodleStrokes?: any[];
    projectName: string;
    history?: any[];
    /** 当前选中的节点 ID；有选中时可选「仅导出选中」 */
    selectedNodeIds?: Set<string>;
    chatSessions?: any[];
    characterLibrary?: any[];
    view?: any;
    viewportSize?: { width: number; height: number };
    setNodes?: React.Dispatch<React.SetStateAction<CanvasNode[]>>;
    setConnections?: React.Dispatch<React.SetStateAction<Connection[]>>;
    setHistory?: React.Dispatch<React.SetStateAction<any[]>>;
    setChatSessions?: React.Dispatch<React.SetStateAction<any[]>>;
    setCharacterLibrary?: React.Dispatch<React.SetStateAction<any[]>>;
    setGroups?: React.Dispatch<React.SetStateAction<NodeGroup[]>>;
    setView?: React.Dispatch<React.SetStateAction<any>>;
    setProjectName?: React.Dispatch<React.SetStateAction<string>>;
    setCanvasTextBoxes?: React.Dispatch<React.SetStateAction<any[]>>;
    setCanvasDoodleStrokes?: React.Dispatch<React.SetStateAction<any[]>>;
}

type ExportMode = 'json' | 'folder' | 'canvas' | 'canvas-images' | 'canvas-structure';

const EXPORT_OPTIONS: {
    id: ExportMode;
    icon: React.ElementType;
    title: string;
    desc: string;
    recommended?: boolean;
}[] = [
    { id: 'folder', icon: FolderOpen, title: '文件夹导出', desc: '画布+历史记录' },
    { id: 'canvas', icon: LayoutDashboard, title: '导出当前画布内容', desc: '工作流+图片/视频/音频，不含历史' },
    { id: 'canvas-images', icon: Image, title: '仅工作流+图片', desc: '不含视频/音频，体积更小', recommended: true },
    { id: 'canvas-structure', icon: Network, title: '仅工作流节点', desc: '仅结构，体积最小、导入最快' },
];

export const CategorizedExportModal: React.FC<CategorizedExportModalProps> = ({
    importDocument,
    isOpen,
    onClose,
    isDark = true,
    nodes,
    connections,
    groups,
    canvasTextBoxes = [],
    canvasDoodleStrokes = [],
    projectName,
    history = [],
    selectedNodeIds,
    chatSessions = [],
    characterLibrary = [],
    view,
    viewportSize,
    setNodes,
    setConnections,
    setHistory,
    setChatSessions,
    setCharacterLibrary,
    setGroups,
    setView,
    setProjectName,
    setCanvasTextBoxes,
    setCanvasDoodleStrokes,
}) => {
    useUiLanguage();
    const [exportName, setExportName] = useState(projectName);
    /** 默认「仅工作流+图片」：体积小、与项目管理引用式保存同级的快路径 */
    const [exportMode, setExportMode] = useState<ExportMode>('canvas-images');
    const [exportSelectionOnly, setExportSelectionOnly] = useState(false);
    const [importMode, setImportMode] = useState<'folder' | 'json'>('folder');
    const [activeTab, setActiveTab] = useState<'export' | 'import'>('export');
    const [isLoading, setIsLoading] = useState(false);
    const [progress, setProgress] = useState({ percent: 0, message: '' });

    useEffect(() => {
        setExportName(projectName);
    }, [projectName]);

    useEffect(() => {
        if (!isOpen) return;
        if (!selectedNodeIds || selectedNodeIds.size === 0) {
            setExportSelectionOnly(false);
        }
    }, [isOpen, selectedNodeIds]);

    const { exportCategorizedJSON } = useCategorizedExport({
        nodes,
        connections,
        groups,
        canvasTextBoxes,
        canvasDoodleStrokes,
        history,
        chatSessions,
        characterLibrary,
        view,
        projectName,
        viewportSize,
    });

    const { exportToTauriContainer, cancelExport } = useTauriCategorizedExport({
        nodes,
        connections,
        groups,
        canvasTextBoxes,
        canvasDoodleStrokes,
        history,
        chatSessions,
        selectedNodeIds,
    });

    const { importFromTauriFolder, cancelImport } = useTauriCategorizedImport({
        importDocument,
    });

    const { importFromJsonFile, cancelJsonImport } = useTauriJsonImport({ importDocument, setCharacterLibrary });

    const handleJsonExport = async () => {
        if (!exportName.trim()) {
            alert(tUi("请输入项目名称"));
            return;
        }

        setIsLoading(true);
        try {
            setProgress({ percent: 10, message: '正在准备导出...' });
            await exportCategorizedJSON('by-type', `${exportName}.json`);
            setProgress({ percent: 100, message: '导出完成！' });
            setTimeout(() => {
                onClose();
            }, 1000);
        } catch (error) {
            console.error('JSON导出失败:', error);
            if (error instanceof Error && error.message === '操作已取消') {
                setProgress({ percent: 0, message: '导出已取消' });
            } else {
                setProgress({ percent: 0, message: `导出失败: ${error}` });
            }
        } finally {
            setIsLoading(false);
        }
    };

    const handleFolderExport = async () => {
        if (!exportName.trim()) {
            alert(tUi("请输入项目名称"));
            return;
        }

        setIsLoading(true);
        try {
            const { open } = await import('@tauri-apps/plugin-dialog');

            const folderPath = await open({
                directory: true,
                multiple: false,
                title: '选择导出位置',
            });

            if (!folderPath) {
                setIsLoading(false);
                return;
            }

            const exportPath = Array.isArray(folderPath) ? folderPath[0] : folderPath;
            if (!exportPath) {
                setIsLoading(false);
                return;
            }

            const fullExportPath = `${exportPath}/${exportName}`;

            const canvasOnly = exportMode === 'canvas' || exportMode === 'canvas-images' || exportMode === 'canvas-structure';
            const assetsFilter = exportMode === 'canvas-structure' ? 'none' : exportMode === 'canvas-images' ? 'images-only' : 'all';
            const onlySelected = !!(exportSelectionOnly && selectedNodeIds && selectedNodeIds.size > 0);
            await exportToTauriContainer(
                'by-type',
                fullExportPath,
                (percent, message) => setProgress({ percent, message }),
                { canvasOnly, assetsFilter, exportSelectionOnly: onlySelected, skipChecksum: true }
            );

            setProgress({ percent: 100, message: '导出完成！' });
            setTimeout(() => {
                onClose();
            }, 1000);
        } catch (error) {
            console.error('导出失败:', error);
            if (error instanceof Error && error.message === '操作已取消') {
                setProgress({ percent: 0, message: '导出已取消' });
            } else {
                setProgress({ percent: 0, message: `导出失败: ${error}` });
            }
        } finally {
            setIsLoading(false);
        }
    };

    const importFeedback = useProjectImportFeedback({
        loading: setIsLoading, progress: (percent, message) => setProgress({ percent, message }),
        close: onClose, cancelWork: () => { cancelImport(); cancelJsonImport(); },
    });
    const handleTauriImport = () => importFeedback.run(
        importMode === 'folder' ? importFromTauriFolder : importFromJsonFile,
    );

    const handleProgressCancel = () => {
        if (activeTab === 'export') {
            cancelExport();
            setProgress({ percent: 0, message: '导出已取消' });
            setIsLoading(false);
        } else {
            importFeedback.cancel();
        }
    };

    if (!isOpen) return null;

    const historyCount = ['canvas', 'canvas-images', 'canvas-structure'].includes(exportMode)
        ? '不导出'
        : String(history.length);

    return (
        <div className="project-io-overlay">
            <div className={`project-io-modal sketch-border-clean sketch-inset-outline ${isDark ? 'project-io-modal-dark' : ''}`}>
                {/* 左侧深色功能栏 */}
                <aside className="project-io-sidebar" aria-hidden="true">
                    <div className="project-io-sidebar-top">
                        {activeTab === 'export' ? <Download size={22} strokeWidth={1.6} /> : <Upload size={22} strokeWidth={1.6} />}
                    </div>
                    <div className="project-io-sidebar-line">
                        <span className="project-io-sidebar-line-bar" />
                        <span className="project-io-sidebar-line-dot" />
                        <span className="project-io-sidebar-line-bar" />
                    </div>
                    <div className="project-io-sidebar-bottom">
                        <Settings size={16} strokeWidth={1.6} />
                    </div>
                </aside>

                {/* 右侧主内容区 */}
                <div className="project-io-content">
                    <header className="project-io-header">
                        <div className="project-io-header-text">
                            <h2 className="project-io-title">{tUi("导出/导入项目")}</h2>
                            <p className="project-io-subtitle">
                                {activeTab === 'export'
                                    ? tUi("将项目内容导出为文件，便于备份或分享")
                                    : tUi("将导出文件导入到当前空间，继续您的创作")}
                            </p>
                        </div>
                        <button
                            type="button"
                            onClick={onClose}
                            disabled={isLoading}
                            className="project-io-close"
                            aria-label={tUi("关闭")}
                        >
                            <X size={18} strokeWidth={1.6} />
                        </button>
                    </header>

                    <div className="project-io-tabs">
                        <button
                            type="button"
                            onClick={() => { setActiveTab('export'); setProgress({ percent: 0, message: '' }); }}
                            disabled={isLoading}
                            className={`project-io-tab ${activeTab === 'export' ? 'project-io-tab-active' : ''}`}
                        >
                            {tUi("导出")}</button>
                        <button
                            type="button"
                            onClick={() => { setActiveTab('import'); setProgress({ percent: 0, message: '' }); }}
                            disabled={isLoading}
                            className={`project-io-tab ${activeTab === 'import' ? 'project-io-tab-active' : ''}`}
                        >
                            {tUi("导入")}</button>
                    </div>

                    {activeTab === 'import' && !isLoading && progress.message && (
                        <div className="project-io-progress" role="status">{progress.message}</div>
                    )}
                    {isLoading && (
                        <div className="project-io-progress">
                            <div className="project-io-progress-row">
                                <Loader size={15} className="animate-spin" style={{ color: 'rgba(185, 133, 53, 0.85)' }} />
                                <span className="project-io-progress-msg">{progress.message}</span>
                                <button
                                    type="button"
                                    onClick={handleProgressCancel}
                                    className="project-io-progress-cancel"
                                    title={tUi("取消操作")}
                                >
                                    {tUi("取消")}</button>
                            </div>
                            <div className="project-io-progress-track">
                                <div
                                    className="project-io-progress-fill"
                                    style={{ width: `${progress.percent}%` }}
                                />
                            </div>
                        </div>
                    )}

                    <div className="project-io-body minimal-scrollbar">
                        {activeTab === 'export' ? (
                            <>
                                <div className="project-io-field">
                                    <label className="project-io-field-label" htmlFor="project-io-export-name">
                                        {tUi("项目名称")}</label>
                                    <div className="project-io-field-input-wrap">
                                        <input
                                            id="project-io-export-name"
                                            type="text"
                                            value={exportName}
                                            onChange={(e) => setExportName(e.target.value)}
                                            disabled={isLoading}
                                            placeholder={tUi("输入导出项目的名称")}
                                            className="project-io-field-input"
                                        />
                                        <Pencil size={14} className="project-io-field-input-icon" strokeWidth={1.6} />
                                    </div>
                                </div>

                                <div className="project-io-field">
                                    <span className="project-io-field-label">{tUi("导出方式")}</span>
                                    <div className="project-io-option-grid">
                                        {EXPORT_OPTIONS.map((opt) => {
                                            const Icon = opt.icon;
                                            const selected = exportMode === opt.id;
                                            return (
                                                <button
                                                    key={opt.id}
                                                    type="button"
                                                    onClick={() => setExportMode(opt.id)}
                                                    disabled={isLoading}
                                                    className={`project-io-option-card ${selected ? 'project-io-option-card-selected' : ''}`}
                                                >
                                                    <span className="project-io-option-card-icon">
                                                        <Icon size={16} strokeWidth={1.6} />
                                                    </span>
                                                    <span className="project-io-option-card-body">
                                                        <span className="project-io-option-card-title">
                                                            {opt.title}
                                                            {opt.recommended && (
                                                                <span className="project-io-option-card-badge">{tUi("推荐")}</span>
                                                            )}
                                                        </span>
                                                        <span className="project-io-option-card-desc">{opt.desc}</span>
                                                    </span>
                                                    <span className="project-io-option-card-check">
                                                        <Check size={10} strokeWidth={2.5} />
                                                    </span>
                                                </button>
                                            );
                                        })}
                                    </div>
                                </div>

                                <div className="project-io-stats">
                                    <span className="project-io-stat">
                                        <Box size={13} className="project-io-stat-icon" strokeWidth={1.6} />
                                        <span className="project-io-stat-value">{nodes.length}</span>
                                        <span>{tUi("节点")}</span>
                                    </span>
                                    <span className="project-io-stat">
                                        <Type size={13} className="project-io-stat-icon" strokeWidth={1.6} />
                                        <span className="project-io-stat-value">
                                            {Array.isArray(canvasTextBoxes) ? canvasTextBoxes.length : 0}
                                        </span>
                                        <span>{tUi("文本批注")}</span>
                                    </span>
                                    <span className="project-io-stat">
                                        <PenTool size={13} className="project-io-stat-icon" strokeWidth={1.6} />
                                        <span className="project-io-stat-value">
                                            {Array.isArray(canvasDoodleStrokes) ? canvasDoodleStrokes.length : 0}
                                        </span>
                                        <span>{tUi("涂鸦笔迹")}</span>
                                    </span>
                                    <span className="project-io-stat">
                                        <Clock size={13} className="project-io-stat-icon" strokeWidth={1.6} />
                                        <span className="project-io-stat-value">{historyCount}</span>
                                        <span>{tUi("历史")}</span>
                                    </span>
                                    <span className="project-io-stat">
                                        <MessageSquare size={13} className="project-io-stat-icon" strokeWidth={1.6} />
                                        <span className="project-io-stat-value">
                                            {Array.isArray(chatSessions) ? chatSessions.length : 0}
                                        </span>
                                        <span>{tUi("聊天")}</span>
                                    </span>
                                    {selectedNodeIds && selectedNodeIds.size > 0 && (
                                        <label className="project-io-stat-selection">
                                            <input
                                                type="checkbox"
                                                checked={exportSelectionOnly}
                                                onChange={(e) => setExportSelectionOnly(e.target.checked)}
                                                disabled={isLoading}
                                            />
                                            <span>{tUi("仅导出选中的 ")}{selectedNodeIds.size}{tUi(" 个节点")}</span>
                                        </label>
                                    )}
                                </div>
                            </>
                        ) : (
                            <>
                                <div className="project-io-field">
                                    <span className="project-io-field-label">{tUi("导入方式")}</span>
                                    <button
                                        type="button"
                                        onClick={() => setImportMode('folder')}
                                        disabled={isLoading}
                                        className={`project-io-import-card ${importMode === 'folder' ? 'project-io-import-card-selected' : ''}`}
                                    >
                                        <span className="project-io-option-card-icon">
                                            <FolderOpen size={16} strokeWidth={1.6} />
                                        </span>
                                        <span className="project-io-option-card-body">
                                            <span className="project-io-option-card-title">{tUi("文件夹导入")}</span>
                                            <span className="project-io-option-card-desc">{tUi("导入导出的项目文件夹")}</span>
                                        </span>
                                        <ChevronRight size={16} className="project-io-import-card-arrow" strokeWidth={1.6} />
                                    </button>
                                </div>

                                <button
                                    type="button"
                                    onClick={handleTauriImport}
                                    disabled={isLoading}
                                    className="project-io-dropzone"
                                >
                                    <FolderOpen size={28} className="project-io-dropzone-icon" strokeWidth={1.4} />
                                    <span className="project-io-dropzone-title">{tUi("拖拽文件夹到此处，或点击选择")}</span>
                                    <span className="project-io-dropzone-hint">{tUi("支持导出的项目文件夹")}</span>
                                </button>

                                <div className="project-io-alert">
                                    <AlertCircle size={15} className="project-io-alert-icon" strokeWidth={1.6} />
                                    <span>{tUi("导入将覆盖同名内容，请确保已备份重要数据")}</span>
                                </div>
                            </>
                        )}
                    </div>

                    <footer className="project-io-footer">
                        <button
                            type="button"
                            onClick={onClose}
                            disabled={isLoading}
                            className="project-io-secondary-button"
                        >
                            {tUi("取消")}</button>
                        {activeTab === 'export' ? (
                            <button
                                type="button"
                                onClick={exportMode === 'json' ? handleJsonExport : handleFolderExport}
                                disabled={isLoading}
                                className="project-io-primary-button"
                            >
                                {isLoading ? (
                                    <>
                                        <Loader size={16} className="animate-spin" />
                                        {tUi("导出中...")}</>
                                ) : (
                                    <>
                                        <Download size={16} strokeWidth={1.6} />
                                        {tUi("导出项目")}</>
                                )}
                            </button>
                        ) : (
                            <button
                                type="button"
                                onClick={handleTauriImport}
                                disabled={isLoading}
                                className="project-io-primary-button"
                            >
                                {isLoading ? (
                                    <>
                                        <Loader size={16} className="animate-spin" />
                                        {tUi("导入中...")}</>
                                ) : (
                                    <>
                                        <Upload size={16} strokeWidth={1.6} />
                                        {tUi("导入项目")}</>
                                )}
                            </button>
                        )}
                    </footer>
                </div>
            </div>
        </div>
    );
};
