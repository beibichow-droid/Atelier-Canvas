import React, { useCallback, useEffect, useState } from 'react';
import { ChevronDown, ChevronsUp, ChevronUp } from 'lucide-react';
import { Modal } from '../UI/Modal';
import {
    DEFAULT_NODE_TOOLS_ORDER,
    NODE_TOOL_ENTRIES,
    normalizeNodeToolsOrder,
    saveNodeToolsOrderToStorage,
} from '../../utils/nodeToolsOrder';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


const LABEL_BY_KEY = new Map(NODE_TOOL_ENTRIES.map((entry) => [entry.key, entry.label]));

export interface NodeToolsOrderModalProps {
    isOpen: boolean;
    onClose: () => void;
    isDark: boolean;
    itemKeys: string[];
    onSaved: (keys: string[]) => void;
}

export const NodeToolsOrderModal: React.FC<NodeToolsOrderModalProps> = ({
    isOpen,
    onClose,
    isDark,
    itemKeys,
    onSaved,
}) => {
    useUiLanguage();
    const [draftKeys, setDraftKeys] = useState<string[]>([]);

    const resetFromProps = useCallback(() => {
        setDraftKeys(normalizeNodeToolsOrder(itemKeys));
    }, [itemKeys]);

    useEffect(() => {
        if (isOpen) resetFromProps();
    }, [isOpen, resetFromProps]);

    const moveList = (list: string[], index: number, delta: -1 | 1) => {
        const next = [...list];
        const target = index + delta;
        if (target < 0 || target >= next.length) return list;
        [next[index], next[target]] = [next[target], next[index]];
        return next;
    };

    const moveToTop = (list: string[], index: number) => {
        if (index <= 0) return list;
        const next = [...list];
        const [item] = next.splice(index, 1);
        next.unshift(item);
        return next;
    };

    const handleSave = async () => {
        const saved = await saveNodeToolsOrderToStorage(draftKeys);
        onSaved(saved);
        onClose();
    };

    if (!isOpen) return null;

    const rowClass = (dark: boolean) =>
        `flex items-center gap-2 rounded-lg px-2 py-1.5 ${dark ? 'hover:bg-zinc-800/80' : 'hover:bg-zinc-100'}`;
    const iconBtnClass = (dark: boolean) =>
        `p-1 rounded disabled:opacity-30 ${dark ? 'hover:bg-zinc-700' : 'hover:bg-zinc-200'}`;

    return (
        <Modal
            isOpen={isOpen}
            onClose={onClose}
            title={tUi("工具排列顺序")}
            theme={isDark ? 'dark' : 'light'}
            panelWidthClass="w-[420px]"
        >
            <div className={`px-5 py-4 space-y-4 ${isDark ? 'text-zinc-200' : 'text-zinc-800'}`}>
                <p className={`text-xs ${isDark ? 'text-zinc-400' : 'text-zinc-600'}`}>
                    {tUi("调整节点「…工具」菜单里的排列顺序。设置会保存到本地和资源缓存目录。")}</p>
                <div className="flex flex-wrap items-center gap-2 text-xs">
                    <button
                        type="button"
                        onClick={() => setDraftKeys([...DEFAULT_NODE_TOOLS_ORDER])}
                        className={`rounded px-2 py-0.5 border text-xs ${
                            isDark
                                ? 'border-zinc-600 text-zinc-300 hover:bg-zinc-800'
                                : 'border-zinc-300 text-zinc-700 hover:bg-zinc-100'
                        }`}
                    >
                        {tUi("恢复默认")}</button>
                </div>

                <ul className={`space-y-1 max-h-[min(52vh,28rem)] overflow-y-auto custom-scrollbar p-0.5 text-sm ${isDark ? 'text-zinc-200' : 'text-zinc-800'}`}>
                    {draftKeys.map((key, index) => (
                        <li key={key} className={rowClass(isDark)}>
                            <span className="flex-1 min-w-0 truncate">{LABEL_BY_KEY.get(key) ?? key}</span>
                            <div className="flex shrink-0 items-center gap-0.5">
                                <button
                                    type="button"
                                    aria-label={tUi("置顶")}
                                    title={tUi("置顶")}
                                    disabled={index === 0}
                                    onClick={() => setDraftKeys((prev) => moveToTop(prev, index))}
                                    className={iconBtnClass(isDark)}
                                >
                                    <ChevronsUp size={16} strokeWidth={2} />
                                </button>
                                <button
                                    type="button"
                                    aria-label={tUi("上移")}
                                    disabled={index === 0}
                                    onClick={() => setDraftKeys((prev) => moveList(prev, index, -1))}
                                    className={iconBtnClass(isDark)}
                                >
                                    <ChevronUp size={16} strokeWidth={2} />
                                </button>
                                <button
                                    type="button"
                                    aria-label={tUi("下移")}
                                    disabled={index === draftKeys.length - 1}
                                    onClick={() => setDraftKeys((prev) => moveList(prev, index, 1))}
                                    className={iconBtnClass(isDark)}
                                >
                                    <ChevronDown size={16} strokeWidth={2} />
                                </button>
                            </div>
                        </li>
                    ))}
                </ul>

                <div className={`flex justify-end gap-2 pt-2 border-t ${isDark ? 'border-zinc-800' : 'border-zinc-200'}`}>
                    <button
                        type="button"
                        onClick={onClose}
                        className={`px-3 py-1.5 text-sm rounded-lg border ${
                            isDark
                                ? 'border-zinc-600 text-zinc-200 hover:bg-zinc-800'
                                : 'border-zinc-300 text-zinc-800 hover:bg-zinc-100'
                        }`}
                    >
                        {tUi("取消")}</button>
                    <button
                        type="button"
                        onClick={() => void handleSave()}
                        className="px-3 py-1.5 text-sm rounded-lg bg-blue-600 text-white hover:bg-blue-500"
                    >
                        {tUi("保存")}</button>
                </div>
            </div>
        </Modal>
    );
};
