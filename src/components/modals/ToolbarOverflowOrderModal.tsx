import React, { useCallback, useEffect, useState } from 'react';
import { ChevronDown, ChevronsUp, ChevronUp } from 'lucide-react';
import { Modal } from '../UI/Modal';
import {
    DEFAULT_TOOLBAR_OVERFLOW_ORDER,
    TOOLBAR_OVERFLOW_ENTRIES,
    normalizeToolbarOverflowOrder,
    saveToolbarOverflowOrderToStorage,
} from '../../utils/toolbarOverflowOrder';
import {
    DEFAULT_SIDEBAR_PINNED_KEYS,
    SIDEBAR_PIN_ENTRIES,
    SIDEBAR_PIN_MAX,
    SIDEBAR_PIN_MIN,
    normalizeSidebarPinnedKeys,
    saveToolbarSidebarPinsToStorage,
    sidebarPinCountValid,
} from '../../utils/toolbarSidebarPins';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


const OVERFLOW_LABEL_BY_KEY = new Map(TOOLBAR_OVERFLOW_ENTRIES.map((entry) => [entry.key, entry.label]));
const PIN_LABEL_BY_KEY = new Map(SIDEBAR_PIN_ENTRIES.map((entry) => [entry.key, entry.label]));

export interface ToolbarOverflowOrderModalProps {
    isOpen: boolean;
    onClose: () => void;
    isDark: boolean;
    itemKeys: string[];
    pinnedKeys: string[];
    onSaved: (keys: string[]) => void;
    onSavedPins: (keys: string[]) => void;
}

export const ToolbarOverflowOrderModal: React.FC<ToolbarOverflowOrderModalProps> = ({
    isOpen,
    onClose,
    isDark,
    itemKeys,
    pinnedKeys,
    onSaved,
    onSavedPins,
}) => {
    useUiLanguage();
    const [draftKeys, setDraftKeys] = useState<string[]>([]);
    const [draftPins, setDraftPins] = useState<string[]>([]);

    const resetFromProps = useCallback(() => {
        setDraftKeys(normalizeToolbarOverflowOrder(itemKeys));
        setDraftPins(normalizeSidebarPinnedKeys(pinnedKeys));
    }, [itemKeys, pinnedKeys]);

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

    const togglePin = (key: string) => {
        setDraftPins((prev) => {
            if (prev.includes(key)) {
                if (prev.length <= SIDEBAR_PIN_MIN) return prev;
                return prev.filter((item) => item !== key);
            }
            if (prev.length >= SIDEBAR_PIN_MAX) return prev;
            return [...prev, key];
        });
    };

    const handleRestoreDefault = () => {
        setDraftKeys([...DEFAULT_TOOLBAR_OVERFLOW_ORDER]);
        setDraftPins([...DEFAULT_SIDEBAR_PINNED_KEYS]);
    };

    const pinCountOk = sidebarPinCountValid(draftPins);

    const handleSave = async () => {
        if (!pinCountOk) return;
        const savedPins = await saveToolbarSidebarPinsToStorage(draftPins);
        const savedOverflow = await saveToolbarOverflowOrderToStorage(draftKeys);
        onSavedPins(savedPins);
        onSaved(savedOverflow);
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
            title={tUi("侧栏工具")}
            theme={isDark ? 'dark' : 'light'}
            panelWidthClass="w-[420px]"
        >
            <div className={`px-5 py-4 space-y-4 ${isDark ? 'text-zinc-200' : 'text-zinc-800'}`}>
                <p className={`text-xs ${isDark ? 'text-zinc-400' : 'text-zinc-600'}`}>
                    {tUi('侧栏可显示 {0}–{1} 个工具，并可调整顺序。「+」更多工具里是其余入口。设置会保存到本地和资源缓存目录。', SIDEBAR_PIN_MIN, SIDEBAR_PIN_MAX)}</p>
                <div className="flex flex-wrap items-center gap-2 text-xs">
                    <button
                        type="button"
                        onClick={handleRestoreDefault}
                        className={`rounded px-2 py-0.5 border text-xs ${
                            isDark
                                ? 'border-zinc-600 text-zinc-300 hover:bg-zinc-800'
                                : 'border-zinc-300 text-zinc-700 hover:bg-zinc-100'
                        }`}
                    >
                        {tUi("恢复默认")}</button>
                    <span className={pinCountOk ? (isDark ? 'text-zinc-500' : 'text-zinc-500') : 'text-red-400'}>
                        {tUi('侧栏已选 {0}/{1}', draftPins.length, SIDEBAR_PIN_MAX)}
                    </span>
                </div>

                <section>
                    <h4 className={`text-xs font-medium mb-1 ${isDark ? 'text-zinc-300' : 'text-zinc-700'}`}>{tUi("侧栏显示与顺序")}</h4>
                    <ul className={`space-y-1 max-h-[min(28vh,16rem)] overflow-y-auto custom-scrollbar p-0.5 text-sm ${isDark ? 'text-zinc-200' : 'text-zinc-800'}`}>
                        {SIDEBAR_PIN_ENTRIES.map((entry) => {
                            const pinned = draftPins.includes(entry.key);
                            const pinIndex = draftPins.indexOf(entry.key);
                            return (
                                <li key={entry.key} className={rowClass(isDark)}>
                                    <label className="flex min-w-0 flex-1 items-center gap-2">
                                        <input
                                            type="checkbox"
                                            checked={pinned}
                                            onChange={() => togglePin(entry.key)}
                                            disabled={!pinned && draftPins.length >= SIDEBAR_PIN_MAX}
                                        />
                                        <span className="truncate">{tUi(entry.label)}</span>
                                    </label>
                                    {pinned ? (
                                        <div className="flex shrink-0 items-center gap-0.5">
                                            <button type="button" aria-label={tUi("移到首位")} title={tUi("移到首位")} disabled={pinIndex <= 0} onClick={() => setDraftPins((prev) => moveToTop(prev, pinIndex))} className={iconBtnClass(isDark)}>
                                                <ChevronsUp size={16} strokeWidth={2} />
                                            </button>
                                            <button type="button" aria-label={tUi("上移")} disabled={pinIndex <= 0} onClick={() => setDraftPins((prev) => moveList(prev, pinIndex, -1))} className={iconBtnClass(isDark)}>
                                                <ChevronUp size={16} strokeWidth={2} />
                                            </button>
                                            <button type="button" aria-label={tUi("下移")} disabled={pinIndex === draftPins.length - 1} onClick={() => setDraftPins((prev) => moveList(prev, pinIndex, 1))} className={iconBtnClass(isDark)}>
                                                <ChevronDown size={16} strokeWidth={2} />
                                            </button>
                                        </div>
                                    ) : null}
                                </li>
                            );
                        })}
                    </ul>
                </section>

                <section>
                    <h4 className={`text-xs font-medium mb-1 ${isDark ? 'text-zinc-300' : 'text-zinc-700'}`}>{tUi("更多工具顺序")}</h4>
                    <ul className={`space-y-1 max-h-[min(28vh,16rem)] overflow-y-auto custom-scrollbar p-0.5 text-sm ${isDark ? 'text-zinc-200' : 'text-zinc-800'}`}>
                        {draftKeys.map((key, index) => (
                            <li key={key} className={rowClass(isDark)}>
                                <span className={`flex-1 min-w-0 truncate ${draftPins.includes(key) ? 'opacity-45' : ''}`}>
                                    {tUi(OVERFLOW_LABEL_BY_KEY.get(key) ?? PIN_LABEL_BY_KEY.get(key) ?? key)}
                                    {draftPins.includes(key) ? tUi(" · 已在侧栏") : ''}
                                </span>
                                <div className="flex shrink-0 items-center gap-0.5">
                                    <button type="button" aria-label={tUi("移到首位")} title={tUi("移到首位")} disabled={index === 0} onClick={() => setDraftKeys((prev) => moveToTop(prev, index))} className={iconBtnClass(isDark)}>
                                        <ChevronsUp size={16} strokeWidth={2} />
                                    </button>
                                    <button type="button" aria-label={tUi("上移")} disabled={index === 0} onClick={() => setDraftKeys((prev) => moveList(prev, index, -1))} className={iconBtnClass(isDark)}>
                                        <ChevronUp size={16} strokeWidth={2} />
                                    </button>
                                    <button type="button" aria-label={tUi("下移")} disabled={index === draftKeys.length - 1} onClick={() => setDraftKeys((prev) => moveList(prev, index, 1))} className={iconBtnClass(isDark)}>
                                        <ChevronDown size={16} strokeWidth={2} />
                                    </button>
                                </div>
                            </li>
                        ))}
                    </ul>
                </section>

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
                        disabled={!pinCountOk}
                        onClick={() => void handleSave()}
                        className="px-3 py-1.5 text-sm rounded-lg bg-blue-600 text-white hover:bg-blue-500 disabled:opacity-50"
                    >
                        {tUi("保存")}</button>
                </div>
            </div>
        </Modal>
    );
};
