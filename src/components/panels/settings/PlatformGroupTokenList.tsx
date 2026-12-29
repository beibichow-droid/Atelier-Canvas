import React, { useMemo, useState } from 'react';
import { Check, ClipboardPaste, Eye, EyeOff, Plus, Search, Sparkles, Trash2 } from 'lucide-react';
import {
    isValidStoredTokenKey,
    normalizePlatformTokenKey,
    removeManualPlatformGroupToken,
    saveManualPlatformGroupToken,
    type PlatformGroupTokenItem,
} from '../../../utils/platformGroupTokens';
import { parseBulkPlatformGroupKeys } from '../../../utils/parseBulkPlatformGroupKeys';
import { maskApiKey } from '../../../utils/savedApiKeys';
import { tUi } from '../../../i18n/uiLanguage';
import { SettingsPreferenceRow } from '../../settings/SettingsPreferenceRow';

export type PlatformGroupTokenListProps = {
    isDark: boolean;
    isSoonPlatform: boolean;
    baseUrl: string;
    groups: string[];
    tokens: PlatformGroupTokenItem[];
    onTokenSaved: (item: PlatformGroupTokenItem) => void;
    onTokenRemoved: (group: string) => void;
};

type FilterTab = 'all' | 'missing' | 'ready';

export const PlatformGroupTokenList: React.FC<PlatformGroupTokenListProps> = ({
    isDark,
    isSoonPlatform,
    baseUrl,
    groups,
    tokens,
    onTokenSaved,
    onTokenRemoved,
}) => {
    const [filter, setFilter] = useState<FilterTab>('all');
    const [search, setSearch] = useState('');
    const [drafts, setDrafts] = useState<Record<string, string>>({});
    const [focusedGroup, setFocusedGroup] = useState<string>('');
    const [revealedGroups, setRevealedGroups] = useState<Record<string, boolean>>({});
    const [savedFlashGroup, setSavedFlashGroup] = useState<string>('');
    const [rowErrors, setRowErrors] = useState<Record<string, string>>({});

    // 批量自动识别填充
    const [bulkOpen, setBulkOpen] = useState(false);
    const [bulkText, setBulkText] = useState('');
    const [bulkNotice, setBulkNotice] = useState('');
    const [bulkError, setBulkError] = useState('');

    // 手动添加自定义分组
    const [addingCustom, setAddingCustom] = useState(false);
    const [customGroupName, setCustomGroupName] = useState('');
    const [customGroupKey, setCustomGroupKey] = useState('');
    const [customAddError, setCustomAddError] = useState('');

    const tokenByGroup = useMemo(() => {
        const map = new Map<string, PlatformGroupTokenItem>();
        for (const item of tokens) {
            map.set(item.group, item);
        }
        return map;
    }, [tokens]);

    const readyCount = useMemo(
        () => groups.filter((g) => Boolean(tokenByGroup.get(g)?.key)).length,
        [groups, tokenByGroup],
    );
    const missingCount = groups.length - readyCount;

    const visibleGroups = useMemo(() => {
        const q = search.trim().toLowerCase();
        return groups.filter((group) => {
            const hasKey = Boolean(tokenByGroup.get(group)?.key);
            if (filter === 'missing' && hasKey) return false;
            if (filter === 'ready' && !hasKey) return false;
            if (q && !group.toLowerCase().includes(q)) return false;
            return true;
        });
    }, [groups, tokenByGroup, filter, search]);

    const bulkParsed = useMemo(
        () => (bulkText.trim() ? parseBulkPlatformGroupKeys(bulkText, groups) : null),
        [bulkText, groups],
    );

    const flashSaved = (group: string) => {
        setSavedFlashGroup(group);
        window.setTimeout(() => {
            setSavedFlashGroup((cur) => (cur === group ? '' : cur));
        }, 1600);
    };

    const commitGroupKey = (group: string, rawValue: string) => {
        const trimmed = rawValue.trim();
        if (!trimmed) return;
        try {
            const saved = saveManualPlatformGroupToken(group, trimmed, baseUrl);
            setDrafts((prev) => {
                const next = { ...prev };
                delete next[group];
                return next;
            });
            setRowErrors((prev) => {
                if (!prev[group]) return prev;
                const next = { ...prev };
                delete next[group];
                return next;
            });
            onTokenSaved(saved);
            flashSaved(group);
        } catch (err) {
            setRowErrors((prev) => ({
                ...prev,
                [group]: err instanceof Error ? err.message : String(err),
            }));
        }
    };

    const openBulkWithText = (text: string) => {
        setBulkOpen(true);
        setAddingCustom(false);
        setBulkText(text);
        setBulkError('');
        setBulkNotice('');
    };

    const handleBulkReadClipboard = async () => {
        try {
            const text = (await navigator.clipboard.readText()).trim();
            if (!text) {
                setBulkError(tUi('剪贴板为空'));
                return;
            }
            setBulkText(text);
            setBulkError('');
            setBulkNotice('');
        } catch {
            setBulkError(tUi('无法读取剪贴板，请直接按 Ctrl+V 粘贴'));
        }
    };

    const handleApplyBulk = () => {
        if (!bulkParsed || bulkParsed.items.length === 0) return;
        const errors: string[] = [];
        let savedCount = 0;
        for (const entry of bulkParsed.items) {
            try {
                const saved = saveManualPlatformGroupToken(entry.group, entry.key, baseUrl);
                onTokenSaved(saved);
                savedCount += 1;
            } catch (err) {
                errors.push(`${entry.group}: ${err instanceof Error ? err.message : String(err)}`);
            }
        }
        if (savedCount > 0) {
            setBulkText('');
            setBulkOpen(false);
            setBulkNotice(tUi('已自动填入并保存 {0} 个分组密钥', savedCount));
            setBulkError(errors.join('；'));
            window.setTimeout(() => {
                setBulkNotice('');
            }, 2800);
        } else if (errors.length > 0) {
            setBulkError(errors.join('；'));
        }
    };

    const handlePasteFromClipboard = async (group: string) => {
        try {
            const text = (await navigator.clipboard.readText()).trim();
            if (!text) return;
            // 若剪贴板里包含多组信息，直接打开批量自动识别预览
            if (text.includes('\n') || text.startsWith('{') || text.startsWith('[')) {
                const parsed = parseBulkPlatformGroupKeys(text, groups);
                if (parsed.items.length > 1 || (parsed.items.length === 1 && parsed.items[0].group !== group)) {
                    openBulkWithText(text);
                    return;
                }
            }
            const normalized = normalizePlatformTokenKey(text);
            if (
                isValidStoredTokenKey(normalized) &&
                !normalized.startsWith('sk-soon-integration_') &&
                !normalized.startsWith('sk-soon-query_')
            ) {
                commitGroupKey(group, text);
            } else {
                setDrafts((prev) => ({ ...prev, [group]: text }));
                commitGroupKey(group, text);
            }
        } catch {
            setRowErrors((prev) => ({
                ...prev,
                [group]: tUi('无法读取剪贴板，请直接按 Ctrl+V 粘贴'),
            }));
        }
    };

    const handleRemoveGroup = (group: string) => {
        removeManualPlatformGroupToken(group, baseUrl);
        setDrafts((prev) => {
            const next = { ...prev };
            delete next[group];
            return next;
        });
        setRowErrors((prev) => {
            if (!prev[group]) return prev;
            const next = { ...prev };
            delete next[group];
            return next;
        });
        onTokenRemoved(group);
    };

    const handleAddCustomGroup = () => {
        const name = customGroupName.trim();
        const key = customGroupKey.trim();
        if (!name) {
            setCustomAddError(tUi('请输入分组名称'));
            return;
        }
        if (!key) {
            setCustomAddError(tUi('请输入该分组的完整 API Key'));
            return;
        }
        try {
            const saved = saveManualPlatformGroupToken(name, key, baseUrl);
            setCustomGroupName('');
            setCustomGroupKey('');
            setCustomAddError('');
            setAddingCustom(false);
            onTokenSaved(saved);
            flashSaved(name);
        } catch (err) {
            setCustomAddError(err instanceof Error ? err.message : String(err));
        }
    };

    const keyPlaceholder = isSoonPlatform
        ? tUi('粘贴 sk-soon_ 密钥')
        : tUi('粘贴完整 Key (sk-…)');

    const lineBorder = isDark ? 'border-white/[0.05]' : 'border-zinc-900/[0.06]';
    const iconActionCls = isDark
        ? 'p-1 rounded-md text-zinc-500 hover:text-zinc-200 hover:bg-white/[0.07] transition-colors'
        : 'p-1 rounded-md text-zinc-400 hover:text-zinc-800 hover:bg-zinc-900/[0.06] transition-colors';
    const subtleBtnCls = isDark
        ? 'inline-flex items-center gap-1 text-[11px] px-2 py-1 rounded-md border border-white/[0.09] bg-white/[0.04] text-zinc-300 hover:bg-white/[0.1] hover:text-zinc-100 transition-colors whitespace-nowrap'
        : 'inline-flex items-center gap-1 text-[11px] px-2 py-1 rounded-md border border-zinc-900/[0.1] bg-zinc-900/[0.03] text-zinc-600 hover:bg-zinc-900/[0.08] hover:text-zinc-900 transition-colors whitespace-nowrap';
    const ghostBtnCls = isDark
        ? 'inline-flex items-center gap-1 text-[11px] px-2 py-1 rounded-md text-zinc-500 hover:text-zinc-200 hover:bg-white/[0.06] transition-colors whitespace-nowrap'
        : 'inline-flex items-center gap-1 text-[11px] px-2 py-1 rounded-md text-zinc-500 hover:text-zinc-900 hover:bg-zinc-900/[0.05] transition-colors whitespace-nowrap';
    const primaryBtnCls = isDark
        ? 'inline-flex items-center gap-1 text-[11px] px-2.5 py-1 rounded-md bg-zinc-100 text-zinc-900 font-medium hover:bg-white transition-colors whitespace-nowrap disabled:opacity-40 disabled:cursor-not-allowed'
        : 'inline-flex items-center gap-1 text-[11px] px-2.5 py-1 rounded-md bg-zinc-900 text-white font-medium hover:bg-zinc-800 transition-colors whitespace-nowrap disabled:opacity-40 disabled:cursor-not-allowed';

    return (
        <SettingsPreferenceRow
            title={tUi('分组 API Key')}
            description={tUi('支持单行粘贴，或整段批量识别自动填充。')}
            action={
                groups.length > 0 ? (
                    <div className="settings-mode-pills" role="radiogroup" aria-label={tUi('分组筛选')}>
                        {(
                            [
                                { id: 'all' as FilterTab, label: tUi('全部'), count: groups.length },
                                { id: 'missing' as FilterTab, label: tUi('待填'), count: missingCount },
                                { id: 'ready' as FilterTab, label: tUi('已存'), count: readyCount },
                            ] as const
                        ).map((tab) => {
                            const active = filter === tab.id;
                            return (
                                <button
                                    key={tab.id}
                                    type="button"
                                    role="radio"
                                    aria-checked={active}
                                    onClick={() => setFilter(tab.id)}
                                    className={`settings-pill-btn tabular-nums${active ? ' is-active' : ''}`}
                                >
                                    {tab.label} {tab.count}
                                </button>
                            );
                        })}
                    </div>
                ) : undefined
            }
        >
            <div className="mt-3 space-y-2">
                {/* 精简单行工具栏：搜索 + 批量识别 + 添加分组 */}
                <div className={`flex items-center justify-between gap-2 border-b ${lineBorder} pb-2`}>
                    {groups.length > 6 ? (
                        <div className="flex items-center flex-1 min-w-0">
                            <Search
                                size={13}
                                className={`shrink-0 mr-2 ${isDark ? 'text-zinc-500' : 'text-zinc-400'}`}
                            />
                            <input
                                type="text"
                                value={search}
                                onChange={(e) => setSearch(e.target.value)}
                                placeholder={tUi('搜索分组…')}
                                className={`w-full bg-transparent border-0 outline-none text-[12px] ${
                                    isDark
                                        ? 'text-zinc-200 placeholder:text-zinc-600'
                                        : 'text-zinc-800 placeholder:text-zinc-400'
                                }`}
                            />
                        </div>
                    ) : (
                        <span className={`text-[11px] ${isDark ? 'text-zinc-600' : 'text-zinc-400'}`}>
                            {tUi('共 {0} 组', groups.length)}
                        </span>
                    )}
                    <div className="flex items-center gap-1 shrink-0">
                        <button
                            type="button"
                            onClick={() => {
                                setBulkOpen((open) => !open);
                                setAddingCustom(false);
                                setBulkError('');
                            }}
                            className={bulkOpen ? primaryBtnCls : subtleBtnCls}
                        >
                            <Sparkles size={11} />
                            {tUi('批量识别')}
                        </button>
                        <button
                            type="button"
                            onClick={() => {
                                setAddingCustom((open) => !open);
                                setBulkOpen(false);
                                setCustomAddError('');
                            }}
                            className={ghostBtnCls}
                            title={tUi('手动添加分组')}
                        >
                            <Plus size={12} />
                            {tUi('分组')}
                        </button>
                    </div>
                </div>

                {/* 批量识别成功后的一次性轻提示 */}
                {bulkNotice && !bulkOpen ? (
                    <p className={`text-[11px] inline-flex items-center gap-1 ${isDark ? 'text-emerald-400' : 'text-emerald-600'}`} role="status">
                        <Check size={12} />
                        {bulkNotice}
                    </p>
                ) : null}

                {/* 批量自动识别面板 */}
                {bulkOpen ? (
                    <div
                        className={`rounded-xl border p-3 space-y-2.5 ${
                            isDark ? 'border-white/[0.08] bg-white/[0.025]' : 'border-zinc-900/[0.08] bg-zinc-900/[0.02]'
                        }`}
                    >
                        <textarea
                            rows={4}
                            value={bulkText}
                            onChange={(e) => {
                                setBulkText(e.target.value);
                                setBulkError('');
                                setBulkNotice('');
                            }}
                            placeholder={tUi('粘贴多行文本、后台表格或 JSON，自动匹配「分组名 + Key」并预览…')}
                            className={`w-full rounded-lg border px-2.5 py-2 text-[11.5px] font-mono outline-none resize-y min-h-[76px] max-h-[200px] ${
                                isDark
                                    ? 'border-white/[0.08] bg-black/25 text-zinc-200 placeholder:text-zinc-600 focus:border-white/25'
                                    : 'border-zinc-900/[0.1] bg-white text-zinc-800 placeholder:text-zinc-400 focus:border-zinc-900/25'
                            }`}
                        />

                        {bulkParsed ? (
                            <div className="space-y-1.5">
                                <div className={`flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] ${isDark ? 'text-zinc-400' : 'text-zinc-600'}`}>
                                    <span>
                                        {bulkParsed.items.length > 0
                                            ? tUi('已识别 {0} 组', bulkParsed.items.length)
                                            : tUi('未识别到可填充的分组密钥')}
                                    </span>
                                    {bulkParsed.skippedInvalid > 0 ? (
                                        <span className={isDark ? 'text-amber-400/90' : 'text-amber-600'}>
                                            {tUi('跳过 {0} 个打码/无效项', bulkParsed.skippedInvalid)}
                                        </span>
                                    ) : null}
                                    {bulkParsed.unmatchedKeys.length > 0 ? (
                                        <span className={isDark ? 'text-zinc-500' : 'text-zinc-500'}>
                                            {tUi('{0} 个密钥未对应分组名', bulkParsed.unmatchedKeys.length)}
                                        </span>
                                    ) : null}
                                </div>

                                {bulkParsed.items.length > 0 ? (
                                    <div
                                        className={`max-h-[150px] overflow-y-auto rounded-lg border divide-y ${
                                            isDark
                                                ? 'border-white/[0.06] divide-white/[0.05] bg-black/15'
                                                : 'border-zinc-900/[0.06] divide-zinc-900/[0.05] bg-white/70'
                                        }`}
                                    >
                                        {bulkParsed.items.map((entry) => {
                                            const existingKey = tokenByGroup.get(entry.group)?.key;
                                            const statusLabel = entry.isNewGroup
                                                ? tUi('新分组')
                                                : existingKey
                                                  ? tUi('更新')
                                                  : tUi('填入');
                                            return (
                                                <div
                                                    key={entry.group}
                                                    className="flex items-center gap-2.5 px-2.5 py-1.5 text-[11.5px]"
                                                >
                                                    <span className={`w-[110px] shrink-0 truncate font-medium ${isDark ? 'text-zinc-200' : 'text-zinc-800'}`}>
                                                        {entry.group}
                                                    </span>
                                                    <span className={`flex-1 min-w-0 truncate font-mono ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
                                                        {maskApiKey(entry.key)}
                                                    </span>
                                                    <span
                                                        className={`shrink-0 text-[10px] px-1.5 py-0.5 rounded ${
                                                            entry.isNewGroup
                                                                ? isDark ? 'bg-sky-500/15 text-sky-300' : 'bg-sky-500/10 text-sky-700'
                                                                : existingKey
                                                                  ? isDark ? 'bg-amber-500/15 text-amber-300' : 'bg-amber-500/10 text-amber-700'
                                                                  : isDark ? 'bg-emerald-500/15 text-emerald-300' : 'bg-emerald-500/10 text-emerald-700'
                                                        }`}
                                                    >
                                                        {statusLabel}
                                                    </span>
                                                </div>
                                            );
                                        })}
                                    </div>
                                ) : null}
                            </div>
                        ) : null}

                        {bulkError ? (
                            <p className={`text-[11px] ${isDark ? 'text-red-400' : 'text-red-600'}`} role="alert">
                                {bulkError}
                            </p>
                        ) : null}

                        <div className="flex items-center justify-between gap-2 pt-0.5">
                            <button
                                type="button"
                                onClick={() => void handleBulkReadClipboard()}
                                className={subtleBtnCls}
                            >
                                <ClipboardPaste size={11} />
                                {tUi('读取剪贴板')}
                            </button>
                            <div className="flex items-center gap-1.5">
                                <button
                                    type="button"
                                    onClick={() => {
                                        setBulkOpen(false);
                                        setBulkText('');
                                        setBulkError('');
                                    }}
                                    className={ghostBtnCls}
                                >
                                    {tUi('取消')}
                                </button>
                                <button
                                    type="button"
                                    disabled={!bulkParsed || bulkParsed.items.length === 0}
                                    onClick={handleApplyBulk}
                                    className={primaryBtnCls}
                                >
                                    {bulkParsed && bulkParsed.items.length > 0
                                        ? tUi('填入 {0} 组', bulkParsed.items.length)
                                        : tUi('全部填入')}
                                </button>
                            </div>
                        </div>
                    </div>
                ) : null}

                {/* 手动添加单个分组 */}
                {addingCustom ? (
                    <div className="flex flex-col gap-1.5 py-1">
                        <div className={`flex items-center gap-3 border-b pb-2 ${lineBorder}`}>
                            <input
                                type="text"
                                value={customGroupName}
                                onChange={(e) => {
                                    setCustomGroupName(e.target.value);
                                    if (customAddError) setCustomAddError('');
                                }}
                                placeholder={tUi('分组名（如 svip）')}
                                className={`w-[128px] shrink-0 bg-transparent border-0 outline-none text-[12.5px] ${
                                    isDark
                                        ? 'text-zinc-200 placeholder:text-zinc-600'
                                        : 'text-zinc-800 placeholder:text-zinc-400'
                                }`}
                            />
                            <input
                                type="text"
                                autoComplete="off"
                                spellCheck={false}
                                value={customGroupKey}
                                onChange={(e) => {
                                    setCustomGroupKey(e.target.value);
                                    if (customAddError) setCustomAddError('');
                                }}
                                onKeyDown={(e) => {
                                    if (e.key === 'Enter') {
                                        e.preventDefault();
                                        handleAddCustomGroup();
                                    }
                                }}
                                placeholder={keyPlaceholder}
                                className={`flex-1 min-w-0 bg-transparent border-0 outline-none text-[12px] font-mono ${
                                    isDark
                                        ? 'text-zinc-200 placeholder:text-zinc-600'
                                        : 'text-zinc-800 placeholder:text-zinc-400'
                                }`}
                            />
                            <div className="flex items-center gap-1 shrink-0">
                                <button type="button" onClick={handleAddCustomGroup} className={primaryBtnCls}>
                                    {tUi('添加')}
                                </button>
                                <button
                                    type="button"
                                    onClick={() => {
                                        setAddingCustom(false);
                                        setCustomGroupName('');
                                        setCustomGroupKey('');
                                        setCustomAddError('');
                                    }}
                                    className={ghostBtnCls}
                                >
                                    {tUi('取消')}
                                </button>
                            </div>
                        </div>
                        {customAddError ? (
                            <p className={`text-[11px] ${isDark ? 'text-red-400' : 'text-red-600'}`}>
                                {customAddError}
                            </p>
                        ) : null}
                    </div>
                ) : null}

                {/* 分组列表本体（极简细底线行，已配置项弱化次要按钮） */}
                {groups.length === 0 ? (
                    <div
                        className={`py-5 text-[12px] ${
                            isDark ? 'text-zinc-500' : 'text-zinc-400'
                        }`}
                    >
                        {tUi('暂无分组，可点击上方「批量识别」或「+ 分组」添加。')}
                    </div>
                ) : visibleGroups.length === 0 ? (
                    <div
                        className={`py-5 text-[12px] ${
                            isDark ? 'text-zinc-500' : 'text-zinc-400'
                        }`}
                    >
                        {filter === 'missing'
                            ? tUi('所有分组均已配置')
                            : tUi('没有匹配的分组')}
                    </div>
                ) : (
                    <div className="max-h-[340px] overflow-y-auto sketch-scrollbar pr-1">
                        {visibleGroups.map((group) => {
                            const existing = tokenByGroup.get(group);
                            const hasKey = Boolean(existing?.key);
                            const hasDraft = Object.prototype.hasOwnProperty.call(drafts, group);
                            const draftValue = hasDraft ? drafts[group] : '';
                            const isRevealed = Boolean(revealedGroups[group]);
                            const isFocused = focusedGroup === group;
                            const justSaved = savedFlashGroup === group;
                            const rowError = rowErrors[group] || '';

                            const inputValue = hasDraft
                                ? draftValue
                                : hasKey
                                  ? isRevealed
                                      ? existing!.key
                                      : maskApiKey(existing!.key)
                                  : '';

                            return (
                                <div
                                    key={group}
                                    className={`group rounded-lg px-2 transition-colors py-1.5 ${
                                        isFocused
                                            ? isDark ? 'bg-white/[0.06]' : 'bg-zinc-900/[0.05]'
                                            : isDark ? 'hover:bg-white/[0.035]' : 'hover:bg-zinc-900/[0.03]'
                                    }`}
                                >
                                    <div className="flex items-center gap-3 min-w-0">
                                        <div
                                            className="flex items-center gap-2 w-[128px] shrink-0 min-w-0"
                                            title={group}
                                        >
                                            <span
                                                className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                                                    hasKey
                                                        ? 'bg-emerald-400/90'
                                                        : 'bg-amber-400/90'
                                                }`}
                                            />
                                            <span
                                                className={`text-[12.5px] truncate ${
                                                    hasKey
                                                        ? isDark ? 'text-zinc-200' : 'text-zinc-800'
                                                        : isDark ? 'text-zinc-400' : 'text-zinc-600'
                                                }`}
                                            >
                                                {group}
                                            </span>
                                        </div>

                                        <input
                                            type="text"
                                            autoComplete="off"
                                            spellCheck={false}
                                            value={inputValue}
                                            placeholder={keyPlaceholder}
                                            onFocus={() => {
                                                setFocusedGroup(group);
                                                if (!hasDraft && hasKey) {
                                                    setDrafts((prev) => ({ ...prev, [group]: '' }));
                                                }
                                            }}
                                            onBlur={() => {
                                                setFocusedGroup((cur) => (cur === group ? '' : cur));
                                                if (hasDraft && !draftValue.trim()) {
                                                    setDrafts((prev) => {
                                                        const next = { ...prev };
                                                        delete next[group];
                                                        return next;
                                                    });
                                                }
                                            }}
                                            onChange={(e) => {
                                                const val = e.target.value;
                                                setDrafts((prev) => ({ ...prev, [group]: val }));
                                                if (rowError) {
                                                    setRowErrors((prev) => {
                                                        const next = { ...prev };
                                                        delete next[group];
                                                        return next;
                                                    });
                                                }
                                            }}
                                            onPaste={(e) => {
                                                const pasted = e.clipboardData.getData('text').trim();
                                                if (!pasted) return;
                                                // 粘贴整段文本 / 表格 / JSON 时自动切换至批量识别预览
                                                if (pasted.includes('\n') || pasted.startsWith('{') || pasted.startsWith('[')) {
                                                    const parsed = parseBulkPlatformGroupKeys(pasted, groups);
                                                    if (parsed.items.length > 1 || (parsed.items.length === 1 && parsed.items[0].group !== group)) {
                                                        e.preventDefault();
                                                        openBulkWithText(pasted);
                                                        return;
                                                    }
                                                }
                                                const normalized = normalizePlatformTokenKey(pasted);
                                                if (
                                                    isValidStoredTokenKey(normalized) &&
                                                    !normalized.startsWith('sk-soon-integration_') &&
                                                    !normalized.startsWith('sk-soon-query_')
                                                ) {
                                                    e.preventDefault();
                                                    commitGroupKey(group, pasted);
                                                }
                                            }}
                                            onKeyDown={(e) => {
                                                if (e.key === 'Enter' && draftValue.trim()) {
                                                    e.preventDefault();
                                                    commitGroupKey(group, draftValue);
                                                } else if (e.key === 'Escape') {
                                                    setDrafts((prev) => {
                                                        const next = { ...prev };
                                                        delete next[group];
                                                        return next;
                                                    });
                                                }
                                            }}
                                            className={`flex-1 min-w-0 bg-transparent border-0 outline-none text-[12px] font-mono py-0.5 ${
                                                isDark
                                                    ? 'text-zinc-300 placeholder:text-zinc-600'
                                                    : 'text-zinc-700 placeholder:text-zinc-400'
                                            }`}
                                        />

                                        {/* 右侧低噪操作区：已填项平时弱化，悬停显现 */}
                                        <div className="flex items-center gap-0.5 shrink-0">
                                            {hasKey && !hasDraft ? (
                                                <button
                                                    type="button"
                                                    onClick={() =>
                                                        setRevealedGroups((prev) => ({
                                                            ...prev,
                                                            [group]: !prev[group],
                                                        }))
                                                    }
                                                    className={`${iconActionCls} opacity-35 group-hover:opacity-100 focus-visible:opacity-100 transition-opacity`}
                                                    title={isRevealed ? tUi('隐藏密钥') : tUi('显示完整密钥')}
                                                >
                                                    {isRevealed ? <EyeOff size={13} /> : <Eye size={13} />}
                                                </button>
                                            ) : null}

                                            {justSaved ? (
                                                <span className="inline-flex items-center gap-1 text-[11px] text-emerald-400 px-2 py-0.5">
                                                    <Check size={12} />
                                                    {tUi('已存')}
                                                </span>
                                            ) : hasDraft && draftValue.trim() ? (
                                                <button
                                                    type="button"
                                                    onClick={() => commitGroupKey(group, draftValue)}
                                                    className={primaryBtnCls}
                                                >
                                                    {tUi('保存')}
                                                </button>
                                            ) : (
                                                <button
                                                    type="button"
                                                    onClick={() => void handlePasteFromClipboard(group)}
                                                    className={hasKey ? `${ghostBtnCls} opacity-45 group-hover:opacity-100 focus-visible:opacity-100` : subtleBtnCls}
                                                    title={tUi('从剪贴板粘贴并保存')}
                                                >
                                                    <ClipboardPaste size={11} />
                                                    {tUi('粘贴')}
                                                </button>
                                            )}

                                            {hasKey ? (
                                                <button
                                                    type="button"
                                                    onClick={() => handleRemoveGroup(group)}
                                                    className={`p-1 rounded-md opacity-35 group-hover:opacity-100 focus-visible:opacity-100 transition-all ${
                                                        isDark
                                                            ? 'text-zinc-500 hover:text-red-400 hover:bg-red-500/10'
                                                            : 'text-zinc-400 hover:text-red-600 hover:bg-red-500/10'
                                                    }`}
                                                    title={tUi('清除该分组密钥')}
                                                >
                                                    <Trash2 size={12.5} />
                                                </button>
                                            ) : null}
                                        </div>
                                    </div>

                                    {rowError ? (
                                        <p
                                            className={`text-[11px] mt-1 pl-[140px] ${
                                                isDark ? 'text-red-400' : 'text-red-600'
                                            }`}
                                        >
                                            {rowError}
                                        </p>
                                    ) : null}
                                </div>
                            );
                        })}
                    </div>
                )}
            </div>
        </SettingsPreferenceRow>
    );
};
