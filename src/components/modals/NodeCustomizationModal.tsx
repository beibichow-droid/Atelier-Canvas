import React, { useState, useEffect, useCallback } from 'react';
import { Modal } from '../UI/Modal';
import {
    CREATE_MENU_ENTRIES,
    CREATE_MENU_TYPE_ORDER,
    DEFAULT_COMMON_NODE_TYPE_IDS,
    MIN_COMPACT_NODE_COUNT,
    normalizeCommonNodeTypes,
    saveCommonNodeTypesToStorage,
} from '../../utils/nodeCustomization';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


export interface NodeCustomizationModalProps {
    isOpen: boolean;
    onClose: () => void;
    isDark: boolean;
    /** 当前已保存的常用节点 typeId 列表 */
    commonNodeTypeIds: string[];
    onSaved: (ids: string[]) => void;
}

export const NodeCustomizationModal: React.FC<NodeCustomizationModalProps> = ({
    isOpen,
    onClose,
    isDark,
    commonNodeTypeIds,
    onSaved,
}) => {
    useUiLanguage();
    const [checked, setChecked] = useState<Record<string, boolean>>({});
    const [error, setError] = useState('');

    const resetFromProps = useCallback(() => {
        const base = normalizeCommonNodeTypes(commonNodeTypeIds);
        const next: Record<string, boolean> = {};
        for (const id of CREATE_MENU_TYPE_ORDER) {
            next[id] = base.includes(id);
        }
        setChecked(next);
        setError('');
    }, [commonNodeTypeIds]);

    useEffect(() => {
        if (isOpen) {
            resetFromProps();
        }
    }, [isOpen, resetFromProps]);

    const selectedOrdered = CREATE_MENU_TYPE_ORDER.filter((id) => checked[id]);
    const selectedCount = selectedOrdered.length;
    const maxCount = CREATE_MENU_TYPE_ORDER.length;

    const handleToggle = (id: string) => {
        setChecked((prev) => ({ ...prev, [id]: !prev[id] }));
        setError('');
    };

    const handleSelectAll = () => {
        const next: Record<string, boolean> = {};
        for (const id of CREATE_MENU_TYPE_ORDER) {
            next[id] = true;
        }
        setChecked(next);
        setError('');
    };

    const handleRestoreDefault = () => {
        const next: Record<string, boolean> = {};
        for (const id of CREATE_MENU_TYPE_ORDER) {
            next[id] = DEFAULT_COMMON_NODE_TYPE_IDS.includes(id);
        }
        setChecked(next);
        setError('');
    };

    const handleSave = async () => {
        const ids = CREATE_MENU_TYPE_ORDER.filter((id) => checked[id]);
        if (ids.length < MIN_COMPACT_NODE_COUNT) {
            setError(`请至少选择 ${MIN_COMPACT_NODE_COUNT} 个节点（当前 ${ids.length} 个）`);
            return;
        }
        if (ids.length > maxCount) {
            setError('超出可选项数量');
            return;
        }
        const saved = await saveCommonNodeTypesToStorage(ids);
        onSaved(saved);
        onClose();
    };

    if (!isOpen) return null;

    return (
        <Modal
            isOpen={isOpen}
            onClose={onClose}
            title={tUi("画布常用节点")}
            theme={isDark ? 'dark' : 'light'}
        >
            <div className={`px-5 py-4 space-y-4 ${isDark ? 'text-zinc-200' : 'text-zinc-800'}`}>
                <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span
                        className={
                            selectedCount < MIN_COMPACT_NODE_COUNT
                                ? isDark
                                    ? 'text-amber-300'
                                    : 'text-amber-700'
                                : isDark
                                  ? 'text-zinc-400'
                                  : 'text-zinc-600'
                        }
                    >
                        {tUi("已选 ")}{selectedCount}{tUi(" / 最少 ")}{MIN_COMPACT_NODE_COUNT}{tUi(" / 最多 ")}{maxCount}
                    </span>
                    <button
                        type="button"
                        onClick={handleSelectAll}
                        className={`rounded px-2 py-0.5 border text-xs ${
                            isDark
                                ? 'border-zinc-600 text-zinc-300 hover:bg-zinc-800'
                                : 'border-zinc-300 text-zinc-700 hover:bg-zinc-100'
                        }`}
                    >
                        {tUi("全选")}</button>
                    <button
                        type="button"
                        onClick={handleRestoreDefault}
                        className={`rounded px-2 py-0.5 border text-xs ${
                            isDark
                                ? 'border-zinc-600 text-zinc-300 hover:bg-zinc-800'
                                : 'border-zinc-300 text-zinc-700 hover:bg-zinc-100'
                        }`}
                    >
                        {tUi("恢复默认（6 项）")}</button>
                </div>
                {error ? (
                    <p className="text-sm text-red-500" role="alert">
                        {error}
                    </p>
                ) : null}
                <ul
                    className={`grid grid-cols-1 sm:grid-cols-2 gap-x-3 gap-y-1.5 items-start content-start text-sm max-h-[min(52vh,28rem)] overflow-y-auto custom-scrollbar p-0.5 ${
                        isDark ? 'text-zinc-200' : 'text-zinc-800'
                    }`}
                >
                    {CREATE_MENU_ENTRIES.map(({ type, label }) => (
                        <li key={type} className="min-w-0">
                            <label className="inline-flex items-center gap-2 cursor-pointer select-none w-fit max-w-full flex-wrap sm:flex-nowrap touch-manipulation">
                                <input
                                    type="checkbox"
                                    className="rounded border-zinc-500 text-blue-600 focus:ring-blue-500 shrink-0"
                                    checked={Boolean(checked[type])}
                                    onChange={() => handleToggle(type)}
                                />
                                <span className="shrink-0">{label}</span>
                            </label>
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
