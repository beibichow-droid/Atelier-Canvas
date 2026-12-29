/**
 * 收纳栏：画布顶部居中
 * - 框选节点后显示「收纳」入口，将选中节点收纳进文件夹（不渲染，保留连线）
 * - 展示已有收纳文件夹列表，支持展开
 * 样式：高级简约
 */

import React, { memo, useState, useCallback } from 'react';
import { FolderDown, FolderOpen, ChevronDown } from 'lucide-react';
import type { NodeGroup } from '../../types';
import { areAllNodesInCollapsedGroups } from '../../utils/groupHelpers';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


interface CollectionBarProps {
    /** 当前选中的节点 ID 集合（框选结果） */
    selectedNodeIds: Set<string>;
    /** 收纳组列表（仅 collapsed 为 true 的用于展示） */
    collections: NodeGroup[];
    /** 全部分组（用于判断选中节点是否已全在收纳内，可选） */
    groups?: NodeGroup[];
    /** 将选中节点收纳为新文件夹 */
    onCollect: (nodeIds: string[], name?: string) => void;
    /** 展开收纳（恢复显示） */
    onExpand: (groupId: string) => void;
    /** 暗色主题 */
    isDark?: boolean;
    /** 框选进行中时不显示 */
    isSelecting?: boolean;
}

const CollectionBarComponent: React.FC<CollectionBarProps> = ({
    selectedNodeIds,
    collections,
    groups = [],
    onCollect,
    onExpand,
    isDark = false,
    isSelecting = false,
}) => {
    useUiLanguage();
    const [nameInput, setNameInput] = useState('');
    const [showNameInput, setShowNameInput] = useState(false);
    const [expandedList, setExpandedList] = useState(false);

    const selectedCount = selectedNodeIds.size;
    const hasSelection = selectedCount > 0 && !isSelecting;
    /** 选中节点是否全部已在收纳组内：是则不显示「收纳」入口 */
    const allSelectedInCollapsed = hasSelection && groups.length > 0
        ? areAllNodesInCollapsedGroups(Array.from(selectedNodeIds), groups)
        : false;
    const showCollectEntry = hasSelection && !allSelectedInCollapsed;

    const handleCollect = useCallback(() => {
        const ids = Array.from(selectedNodeIds);
        if (ids.length === 0) return;
        onCollect(ids, nameInput.trim() || undefined);
        setNameInput('');
        setShowNameInput(false);
    }, [selectedNodeIds, nameInput, onCollect]);

    const toggleList = useCallback(() => {
        setExpandedList(prev => !prev);
    }, []);

    if (!hasSelection && collections.length === 0) return null;

    return (
        <div
            className="absolute top-3 left-1/2 -translate-x-1/2 z-20 flex flex-col items-center gap-2 pointer-events-auto"
            style={{ maxWidth: 'min(420px, calc(100vw - 24px))' }}
        >
            {/* 有选区且非「已收纳节点」：收纳入口 */}
            {showCollectEntry && (
                <div
                    className={`
                        flex flex-nowrap items-center gap-2 rounded-xl border shadow-lg w-fit pr-2
                        ${isDark 
                            ? 'bg-zinc-900/95 border-zinc-700/80 backdrop-blur-sm' 
                            : 'bg-white/95 border-zinc-200 backdrop-blur-sm'
                        }
                    `}
                >
                    <div className={`flex flex-nowrap items-center gap-2 pl-3 py-2 pr-2 shrink-0 ${isDark ? 'text-zinc-300' : 'text-zinc-700'}`}>
                        <FolderDown size={16} className={isDark ? 'text-zinc-400' : 'text-zinc-500'} />
                        <span className="text-xs font-medium whitespace-nowrap">
                            {tUi("已选 ")}<span className="font-semibold text-inherit">{selectedCount}</span>{tUi(" 个节点")}</span>
                    </div>
                    {showNameInput ? (
                        <div className="flex flex-nowrap items-center gap-1.5 py-1.5 pr-2 shrink-0">
                            <input
                                type="text"
                                value={nameInput}
                                onChange={e => setNameInput(e.target.value)}
                                onKeyDown={e => {
                                    if (e.key === 'Enter') handleCollect();
                                    if (e.key === 'Escape') setShowNameInput(false);
                                }}
                                placeholder={tUi("收纳夹名称")}
                                className={`
                                    w-24 px-2 py-1 text-xs rounded-md border outline-none
                                    ${isDark 
                                        ? 'bg-zinc-800 border-zinc-600 text-zinc-200 placeholder-zinc-500' 
                                        : 'bg-zinc-50 border-zinc-300 text-zinc-800 placeholder-zinc-400'
                                    }
                                `}
                                autoFocus
                            />
                            <button
                                onClick={handleCollect}
                                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors ${
                                    isDark ? 'bg-emerald-600 hover:bg-emerald-500 text-white' : 'bg-emerald-500 hover:bg-emerald-600 text-white'
                                }`}
                            >
                                {tUi("确定")}</button>
                        </div>
                    ) : (
                        <div className="flex flex-nowrap items-center shrink-0">
                            <button
                                onClick={() => setShowNameInput(true)}
                                className={`px-2 py-1 text-[10px] rounded-lg transition-colors whitespace-nowrap ${
                                    isDark ? 'text-zinc-400 hover:bg-zinc-800 hover:text-zinc-300' : 'text-zinc-500 hover:bg-zinc-100 hover:text-zinc-700'
                                }`}
                                title={tUi("自定义名称")}
                            >
                                {tUi("命名")}</button>
                            <button
                                onClick={handleCollect}
                                className={`
                                    flex flex-nowrap items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium transition-colors whitespace-nowrap
                                    ${isDark 
                                        ? 'bg-zinc-700 hover:bg-zinc-600 text-zinc-100' 
                                        : 'bg-zinc-800 hover:bg-zinc-700 text-white'
                                    }
                                `}
                                title={tUi("将选中节点收纳，不显示以节约性能，连线保留")}
                            >
                                <FolderDown size={14} />
                                {tUi("收纳")}</button>
                        </div>
                    )}
                </div>
            )}

            {/* 已有收纳夹列表 */}
            {collections.length > 0 && (
                <div className="flex flex-col items-center">
                    <button
                        onClick={toggleList}
                        className={`
                            flex items-center gap-2 px-3 py-1.5 rounded-lg border text-xs font-medium transition-colors
                            ${isDark 
                                ? 'bg-zinc-900/90 border-zinc-700/80 text-zinc-400 hover:text-zinc-300 hover:bg-zinc-800/90' 
                                : 'bg-white/90 border-zinc-200 text-zinc-500 hover:text-zinc-700 hover:bg-zinc-50'
                            }
                        `}
                    >
                        <FolderOpen size={12} />
                        {tUi("收纳夹 (")}{collections.length})
                        <ChevronDown size={12} className={`transition-transform ${expandedList ? 'rotate-180' : ''}`} />
                    </button>
                    {expandedList && (
                        <div
                            className={`
                                mt-1.5 rounded-xl border shadow-lg overflow-hidden
                                ${isDark ? 'bg-zinc-900/95 border-zinc-700/80' : 'bg-white/95 border-zinc-200'}
                            `}
                        >
                            {collections.map(g => (
                                <div
                                    key={g.id}
                                    className={`
                                        flex items-center justify-between gap-3 px-3 py-2 border-b last:border-b-0
                                        ${isDark ? 'border-zinc-800' : 'border-zinc-100'}
                                    `}
                                >
                                    <span className={`text-xs truncate max-w-[180px] ${isDark ? 'text-zinc-300' : 'text-zinc-700'}`} title={g.name}>
                                        {g.name}
                                    </span>
                                    <span className={`text-[10px] shrink-0 ${isDark ? 'text-zinc-500' : 'text-zinc-400'}`}>
                                        {g.nodeIds.length}{tUi(" 个节点")}</span>
                                    <button
                                        onClick={() => onExpand(g.id)}
                                        className={`
                                            flex items-center gap-1 px-2 py-1 rounded text-[10px] font-medium transition-colors
                                            ${isDark ? 'text-emerald-400 hover:bg-zinc-800' : 'text-emerald-600 hover:bg-zinc-100'}
                                        `}
                                        title={tUi("展开后节点重新显示在画布")}
                                    >
                                        <FolderOpen size={10} />
                                        {tUi("展开")}</button>
                                </div>
                            ))}
                        </div>
                    )}
                </div>
            )}
        </div>
    );
};

export const CollectionBar = memo(CollectionBarComponent);
export default CollectionBar;
