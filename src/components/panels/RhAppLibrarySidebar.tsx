/**
 * RhAppLibrarySidebar - RH AI 应用库侧边栏
 * 分为「工作流」和「AI 应用」两类，支持自定义名称、点击填充到对应节点
 * 外壳与分段控件对齐本地资料查阅侧栏
 */

import React, { memo, useState } from 'react';
import { X, Cloud, Send, Trash2, Pencil, Workflow, Layers } from 'lucide-react';
import type { RhAppLibraryItem } from '../../types';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


type TabType = 'workflow' | 'app';

interface RhAppLibrarySidebarProps {
    isOpen: boolean;
    isDark: boolean;
    rhAppLibrary: RhAppLibraryItem[];
    onClose: () => void;
    onDeleteItem: (id: string) => void;
    onUpdateItem: (id: string, updates: Partial<RhAppLibraryItem>) => void;
    onFillToNode?: (item: RhAppLibraryItem) => void;
}

function segmentClass(isDark: boolean, active: boolean) {
    return `flex-1 py-1.5 rounded-lg text-[11px] font-medium border transition-colors flex items-center justify-center gap-1 ${
        active
            ? isDark
                ? 'bg-transparent text-zinc-100 border-zinc-500 hover:bg-zinc-800/60'
                : 'bg-zinc-900 text-white border-zinc-900 hover:bg-black'
            : isDark
              ? 'bg-zinc-800 text-zinc-400 border-zinc-800 hover:text-zinc-200 hover:border-zinc-700'
              : 'bg-zinc-200 text-zinc-600 border-zinc-200 hover:text-zinc-800 hover:border-zinc-300'
    }`;
}

const RhAppLibrarySidebarComponent: React.FC<RhAppLibrarySidebarProps> = ({
    isOpen,
    isDark,
    rhAppLibrary,
    onClose,
    onDeleteItem,
    onUpdateItem,
    onFillToNode,
}) => {
    useUiLanguage();
    const [editingId, setEditingId] = useState<string | null>(null);
    const [editName, setEditName] = useState('');
    const [activeTab, setActiveTab] = useState<TabType>('workflow');

    const handleStartEdit = (item: RhAppLibraryItem) => {
        setEditingId(item.id);
        setEditName(item.customName || item.webappName);
    };

    const handleSaveEdit = (id: string) => {
        if (editName.trim()) {
            onUpdateItem(id, { customName: editName.trim() });
        }
        setEditingId(null);
    };

    const workflowItems = rhAppLibrary.filter((item) => (item.type || 'app') === 'workflow');
    const appItems = rhAppLibrary.filter((item) => (item.type || 'app') === 'app');
    const displayItems = activeTab === 'workflow' ? workflowItems : appItems;

    if (!isOpen) return null;

    const containerBase = `side-panel-shell z-40 flex flex-col rounded-2xl shadow-none ${
        isDark ? 'bg-[#121214] border border-zinc-800' : 'bg-zinc-50 border border-[rgba(0,0,0,0.18)]'
    }`;

    return (
        <div
            className={`rh-app-library-panel absolute left-0 top-2 bottom-2 w-[240px] ${containerBase}`}
            style={{ pointerEvents: 'auto' }}
        >
            <div
                className={`px-3 py-2 border-b flex items-center justify-between select-none ${isDark ? 'border-zinc-800' : 'border-zinc-200'}`}
            >
                <div className="flex items-center gap-2 min-w-0">
                    <div
                        className={`w-6 h-6 rounded-lg flex items-center justify-center shrink-0 ${
                            isDark ? 'bg-zinc-800 border border-zinc-700' : 'bg-zinc-200 border border-zinc-300'
                        }`}
                    >
                        <Cloud size={14} className={isDark ? 'text-zinc-300' : 'text-zinc-800'} />
                    </div>
                    <div className="flex flex-col min-w-0">
                        <span className={`text-xs font-semibold truncate ${isDark ? 'text-zinc-200' : 'text-zinc-800'}`}>
                            {tUi("RH AI 应用库")}</span>
                        <span className={`text-[10px] truncate ${isDark ? 'text-zinc-500' : 'text-zinc-400'}`}>
                            {tUi("点击填充到 RH 节点")}</span>
                    </div>
                </div>
                <button type="button" aria-label={tUi("关闭 RH 应用库")} onClick={onClose} title={tUi("关闭")}>
                    <X size={12} className={isDark ? 'text-zinc-500' : 'text-zinc-400'} />
                </button>
            </div>

            <div className={`px-3 py-2 border-b ${isDark ? 'border-zinc-800' : 'border-zinc-200'}`}>
                <div className="flex gap-1">
                    <button type="button" onClick={() => setActiveTab('workflow')} className={segmentClass(isDark, activeTab === 'workflow')}>
                        <Workflow size={12} />
                        {tUi("工作流")}{workflowItems.length > 0 ? ` ${workflowItems.length}` : ''}
                    </button>
                    <button type="button" onClick={() => setActiveTab('app')} className={segmentClass(isDark, activeTab === 'app')}>
                        <Layers size={12} />
                        {tUi("AI 应用")}{appItems.length > 0 ? ` ${appItems.length}` : ''}
                    </button>
                </div>
            </div>

            <div className="flex-1 overflow-y-auto custom-scrollbar px-3 py-2 min-h-0">
                {displayItems.length === 0 ? (
                    <div className={`mt-6 text-center text-xs ${isDark ? 'text-zinc-500' : 'text-zinc-400'}`}>
                        {activeTab === 'workflow'
                            ? tUi("暂无工作流。在 RH Comfy 节点获取工作流后，点击「保存到应用库」。")
                            : tUi("暂无应用。在 RH 节点输入 ID 并点击「获取应用信息」后会自动保存。")}
                    </div>
                ) : (
                    <div className="flex flex-col gap-2">
                        {displayItems.map((item) => (
                            <div
                                key={item.id}
                                className={`rounded-lg overflow-hidden border transition-colors ${
                                    isDark
                                        ? 'bg-zinc-900 border-zinc-700 hover:border-zinc-500'
                                        : 'bg-white border-zinc-200 hover:border-zinc-400'
                                }`}
                            >
                                <div
                                    onClick={() => onFillToNode?.(item)}
                                    className={`p-2 ${onFillToNode ? 'cursor-pointer' : ''} ${onFillToNode ? (isDark ? 'hover:bg-zinc-800/80' : 'hover:bg-zinc-100') : ''}`}
                                    title={onFillToNode ? tUi("点击填充到选中的 RH 节点") : ''}
                                >
                                    <div className="flex gap-2">
                                        <div className="w-12 h-12 rounded-lg overflow-hidden flex-shrink-0 bg-zinc-800/50">
                                            {item.covers?.[0] ? (
                                                <img
                                                    src={item.covers[0].thumbnailUri || item.covers[0].url}
                                                    alt=""
                                                    className="w-full h-full object-cover"
                                                />
                                            ) : (
                                                <div className="w-full h-full flex items-center justify-center text-zinc-500">
                                                    <Cloud size={18} />
                                                </div>
                                            )}
                                        </div>
                                        <div className="flex-1 min-w-0">
                                            {editingId === item.id ? (
                                                <input
                                                    type="text"
                                                    value={editName}
                                                    onChange={(e) => setEditName(e.target.value)}
                                                    onClick={(e) => e.stopPropagation()}
                                                    onBlur={() => handleSaveEdit(item.id)}
                                                    onKeyDown={(e) => {
                                                        if (e.key === 'Enter') handleSaveEdit(item.id);
                                                        if (e.key === 'Escape') setEditingId(null);
                                                    }}
                                                    autoFocus
                                                    className={`w-full px-1.5 py-0.5 text-xs rounded-lg border outline-none ${
                                                        isDark ? 'bg-zinc-800 border-zinc-600 text-zinc-100' : 'bg-white border-zinc-300 text-zinc-800'
                                                    }`}
                                                />
                                            ) : (
                                                <p
                                                    className={`text-xs font-medium truncate ${isDark ? 'text-zinc-200' : 'text-zinc-700'}`}
                                                    title={item.customName || item.webappName}
                                                >
                                                    {item.customName || item.webappName}
                                                </p>
                                            )}
                                            <p className={`text-[10px] truncate mt-0.5 ${isDark ? 'text-zinc-500' : 'text-zinc-400'}`}>
                                                {(item.type || 'app') === 'workflow' ? 'Workflow ID: ' : 'ID: '}
                                                {item.webappId}
                                            </p>
                                        </div>
                                    </div>
                                </div>
                                <div className={`flex gap-1 px-2 pb-2 ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
                                    <button
                                        type="button"
                                        onClick={(e) => {
                                            e.stopPropagation();
                                            handleStartEdit(item);
                                        }}
                                        className={`flex-1 flex items-center justify-center gap-1 py-1 rounded-lg text-[10px] font-medium border transition-colors ${
                                            isDark
                                                ? 'border-zinc-700 hover:bg-zinc-800 hover:text-zinc-200'
                                                : 'border-zinc-200 hover:bg-zinc-100 hover:text-zinc-800'
                                        }`}
                                        title={tUi("修改名称")}
                                    >
                                        <Pencil size={10} />
                                        {tUi("重命名")}</button>
                                    {onFillToNode && (
                                        <button
                                            type="button"
                                            onClick={(e) => {
                                                e.stopPropagation();
                                                onFillToNode(item);
                                            }}
                                            className={`flex-1 flex items-center justify-center gap-1 py-1 rounded-lg text-[10px] font-medium border transition-colors ${
                                                isDark
                                                    ? 'text-zinc-100 border-zinc-500 hover:bg-zinc-800/60'
                                                    : 'text-zinc-900 border-zinc-900 hover:bg-zinc-100'
                                            }`}
                                            title={tUi("填充到 RH 节点")}
                                        >
                                            <Send size={10} />
                                            {tUi("填充")}</button>
                                    )}
                                    <button
                                        type="button"
                                        onClick={(e) => {
                                            e.stopPropagation();
                                            if (confirm(tUi("确定删除此应用？"))) onDeleteItem(item.id);
                                        }}
                                        className={`flex items-center justify-center gap-1 px-2 py-1 rounded-lg text-[10px] font-medium border transition-colors ${
                                            isDark
                                                ? 'border-zinc-700 text-red-400 hover:bg-red-950/40'
                                                : 'border-zinc-200 text-red-600 hover:bg-red-50'
                                        }`}
                                        title={tUi("删除")}
                                    >
                                        <Trash2 size={10} />
                                    </button>
                                </div>
                            </div>
                        ))}
                    </div>
                )}
            </div>
        </div>
    );
};

export const RhAppLibrarySidebar = memo(RhAppLibrarySidebarComponent);
export default RhAppLibrarySidebar;
