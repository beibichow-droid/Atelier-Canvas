import React, { useRef } from 'react';
import { 
    Layers, Sun, Moon, Upload, Settings, 
    MousePointer2, History, Users, MessageSquare, Save, FolderOpen, Download
} from 'lucide-react';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


interface ToolbarProps {
    isDark: boolean;
    theme: 'dark' | 'light';
    isPerformanceMode: boolean;
    projectName: string;
    isEditingProjectName: boolean;
    activeTool: string;
    historyOpen: boolean;
    charactersOpen: boolean;
    isChatOpen: boolean;
    onSetTheme: (theme: 'dark' | 'light') => void;
    onSetPerformanceMode: (value: boolean) => void;
    onSetProjectName: (name: string) => void;
    onSetIsEditingProjectName: (value: boolean) => void;
    onSetActiveTool: (tool: string) => void;
    onSetHistoryOpen: (value: boolean) => void;
    onSetCharactersOpen: (value: boolean) => void;
    onSetIsChatOpen: (value: boolean) => void;
    onSetSettingsOpen: (value: boolean) => void;
    onSaveProject: () => void;
    onLoadProject: () => void;
    onImportWorkflow: () => void;
    onDownloadSelected?: () => void;
}

export const Toolbar: React.FC<ToolbarProps> = ({
    isDark,
    theme,
    isPerformanceMode,
    projectName,
    isEditingProjectName,
    activeTool,
    historyOpen,
    charactersOpen,
    isChatOpen,
    onSetTheme,
    onSetPerformanceMode,
    onSetProjectName,
    onSetIsEditingProjectName,
    onSetActiveTool,
    onSetHistoryOpen,
    onSetCharactersOpen,
    onSetIsChatOpen,
    onSetSettingsOpen,
    onSaveProject,
    onLoadProject,
    onImportWorkflow,
    onDownloadSelected,
}) => {
    useUiLanguage();
    const projectNameInputRef = useRef<HTMLInputElement>(null);

    return (
        <>
            {/* ========== 顶部导航栏 ========== */}
            <div
                className={`h-12 flex items-center justify-between px-4 z-50 shrink-0 border-b transition-colors duration-300 ${
                    isDark ? 'bg-[#09090b] border-zinc-800' : 'bg-white border-zinc-200'
                }`}
            >
                <div className="flex items-center gap-3">
                    {/* Logo */}
                    <div className="w-7 h-7 bg-gradient-to-br from-blue-600 to-indigo-600 rounded-md flex items-center justify-center">
                        <Layers size={16} className="text-white" />
                    </div>
                    <span className={`font-bold text-sm tracking-wide ${isDark ? 'text-zinc-200' : 'text-zinc-800'}`}>
                        Atelier</span>
                    <span className={`text-[10px] ${isDark ? 'text-zinc-600' : 'text-zinc-400'}`}>
                        1.0
                    </span>
                    {/* 项目名称编辑 */}
                    {isEditingProjectName ? (
                        <input
                            ref={projectNameInputRef}
                            type="text"
                            value={projectName}
                            onChange={(e) => onSetProjectName(e.target.value)}
                            onBlur={() => onSetIsEditingProjectName(false)}
                            onKeyDown={(e) => {
                                if (e.key === 'Enter') onSetIsEditingProjectName(false);
                            }}
                            className={`ml-2 px-2 py-0.5 text-xs border rounded outline-none ${
                                isDark ? 'bg-zinc-800 border-zinc-700 text-zinc-200' : 'bg-white border-zinc-300 text-zinc-800'
                            }`}
                            style={{ minWidth: '100px', maxWidth: '200px' }}
                        />
                    ) : (
                        <span
                            onClick={() => {
                                onSetIsEditingProjectName(true);
                                setTimeout(() => projectNameInputRef.current?.focus(), 0);
                            }}
                            className={`ml-2 text-xs cursor-pointer hover:underline ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}
                            title={tUi("点击编辑项目名称")}
                        >
                            {projectName}
                        </span>
                    )}
                </div>
                <div className="flex items-center gap-2">
                    {/* 性能模式开关 */}
                    <button
                        onClick={() => onSetPerformanceMode(!isPerformanceMode)}
                        className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors border ${
                            isPerformanceMode
                                ? isDark
                                    ? 'bg-blue-600 border-blue-500 text-white hover:bg-blue-500'
                                    : 'bg-blue-500 border-blue-400 text-white hover:bg-blue-600'
                                : isDark
                                    ? 'bg-zinc-900 border-zinc-700 text-zinc-200 hover:bg-zinc-800'
                                    : 'bg-zinc-100 border-zinc-300 text-zinc-700 hover:bg-zinc-200'
                        }`}
                        title={tUi("性能模式：禁用毛玻璃效果和阴影，优化渲染性能")}
                    >
                        <span>⚡</span>
                        <span>{tUi("性能模式")}</span>
                    </button>
                    {/* 下载按钮 */}
                    <button
                        onClick={() => onDownloadSelected?.()}
                        className={`flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors border ${
                            isDark
                                ? 'bg-zinc-900 border-zinc-700 text-zinc-200 hover:bg-zinc-800'
                                : 'bg-zinc-100 border-zinc-300 text-zinc-700 hover:bg-zinc-200'
                        }`}
                        title={tUi("批量下载选中的图片/视频节点")}
                    >
                        <Download size={14} />
                        <span>{tUi("下载")}</span>
                    </button>
                    {/* 主题切换 */}
                    <button
                        onClick={() => onSetTheme(theme === 'dark' ? 'light' : 'dark')}
                        className={`flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors border ${
                            isDark
                                ? 'bg-zinc-900 border-zinc-700 text-zinc-200 hover:bg-zinc-800'
                                : 'bg-zinc-100 border-zinc-300 text-zinc-700 hover:bg-zinc-200'
                        }`}
                        title={tUi("切换明暗主题")}
                    >
                        {theme === 'dark' ? (
                            <>
                                <Sun size={14} className="text-amber-400" />
                                <span>{tUi("亮色")}</span>
                            </>
                        ) : (
                            <>
                                <Moon size={14} className="text-blue-500" />
                                <span>{tUi("暗色")}</span>
                            </>
                        )}
                    </button>
                    {/* API 设置 */}
                    <button
                        onClick={() => onSetSettingsOpen(true)}
                        className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors border ${
                            isDark
                                ? 'bg-zinc-800 border-zinc-700 text-zinc-200 hover:bg-zinc-700'
                                : 'bg-white border-zinc-300 text-zinc-700 hover:bg-zinc-100'
                        }`}
                    >
                        <Settings size={14} />
                        <span>{tUi("API 设置")}</span>
                    </button>
                </div>
            </div>

            {/* ========== 左侧工具栏 ========== */}
            <div
                className={`w-14 border-r flex flex-col items-center py-3 gap-3 z-40 shrink-0 transition-colors duration-300 input-node-fast-tooltip ${
                    isDark ? 'bg-[#09090b] border-zinc-800' : 'bg-white border-zinc-200'
                } ${isDark ? 'input-node-fast-tooltip--dark' : 'input-node-fast-tooltip--light'}`}
            >
                {/* 选择工具 */}
                <button
                    onClick={() => onSetActiveTool('select')}
                    className={`w-11 h-11 flex items-center justify-center transition-colors ${
                        activeTool === 'select'
                            ? isDark ? 'text-white' : 'text-zinc-900'
                            : isDark ? 'text-zinc-500 hover:text-zinc-300' : 'text-zinc-500 hover:text-zinc-800'
                    }`}
                    data-toolbar-active={activeTool === 'select' ? 'true' : 'false'}
                    data-tip={tUi("选择工具")}
                    title={tUi("选择工具")}
                >
                    <MousePointer2 size={18} />
                </button>
                {/* 历史记录 */}
                <button
                    onClick={() => onSetHistoryOpen(!historyOpen)}
                    className={`w-11 h-11 flex items-center justify-center transition-colors ${
                        historyOpen
                            ? isDark ? 'text-white' : 'text-zinc-900'
                            : isDark ? 'text-zinc-500 hover:text-zinc-300' : 'text-zinc-500 hover:text-zinc-800'
                    }`}
                    data-toolbar-active={historyOpen ? 'true' : 'false'}
                    data-tip={tUi("生成历史")}
                    title={tUi("生成历史")}
                >
                    <History size={18} />
                </button>
                {/* 角色库 */}
                <button
                    onClick={() => onSetCharactersOpen(!charactersOpen)}
                    className={`w-11 h-11 flex items-center justify-center transition-colors ${
                        charactersOpen
                            ? isDark ? 'text-white' : 'text-zinc-900'
                            : isDark ? 'text-zinc-500 hover:text-zinc-300' : 'text-zinc-500 hover:text-zinc-800'
                    }`}
                    data-toolbar-active={charactersOpen ? 'true' : 'false'}
                    data-tip={tUi("角色库")}
                    title={tUi("角色库")}
                >
                    <Users size={18} />
                </button>
                
                <div className="flex-1"></div>
                
                {/* AI 对话 */}
                <button
                    onClick={() => onSetIsChatOpen(!isChatOpen)}
                    className={`w-11 h-11 flex items-center justify-center transition-colors mb-2 ${
                        isChatOpen
                            ? isDark ? 'text-white' : 'text-zinc-900'
                            : isDark ? 'text-zinc-500 hover:text-zinc-300' : 'text-zinc-500 hover:text-zinc-800'
                    }`}
                    data-toolbar-active={isChatOpen ? 'true' : 'false'}
                    data-tip={tUi("AI 对话")}
                    title={tUi("AI 对话")}
                >
                    <MessageSquare size={18} />
                </button>
                {/* 导出项目 */}
                <button
                    onClick={onSaveProject}
                    className={`w-11 h-11 flex items-center justify-center transition-colors ${
                        isDark
                            ? 'text-zinc-500 hover:text-zinc-300 hover:bg-zinc-800'
                            : 'text-zinc-500 hover:text-zinc-800 hover:bg-zinc-200'
                    }`}
                    data-tip={tUi("导出项目")}
                    title={tUi("导出项目")}
                >
                    <Save size={18} />
                </button>
                {/* 加载项目 - 已隐藏，功能已集成到导出/导入模态框 */}
                {/* <button
                    onClick={onLoadProject}
                    className={`p-2.5 rounded-lg transition-all mb-2 ${
                        isDark
                            ? 'text-zinc-500 hover:text-zinc-300 hover:bg-zinc-800'
                            : 'text-zinc-500 hover:text-zinc-800 hover:bg-zinc-200'
                    }`}
                    title="加载项目"
                >
                    <FolderOpen size={18} />
                </button> */}
                {/* 导入工作流 */}
                <button
                    onClick={onImportWorkflow}
                    className={`w-11 h-11 flex items-center justify-center transition-colors mb-2 ${
                        isDark
                            ? 'text-zinc-500 hover:text-zinc-300 hover:bg-zinc-800'
                            : 'text-zinc-500 hover:text-zinc-800 hover:bg-zinc-200'
                    }`}
                    data-tip={tUi("导入工作流")}
                    title={tUi("导入工作流")}
                >
                    <svg 
                        width="18" 
                        height="18" 
                        viewBox="0 0 24 24" 
                        fill="none" 
                        stroke="currentColor" 
                        strokeWidth="2"
                        strokeLinecap="round" 
                        strokeLinejoin="round"
                    >
                        {/* 文件图标 */}
                        <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                        <polyline points="14 2 14 8 20 8" />
                        {/* 箭头从左侧指向文件（导入） */}
                        <path d="M7 12h8m0 0l-3-3m3 3l-3 3" />
                    </svg>
                </button>
            </div>
        </>
    );
};

export default Toolbar;
