import React from 'react';
import { Check, ChevronDown, Search, X } from 'lucide-react';
import { SettingsFieldDropdown } from './SettingsFieldDropdown';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


interface SettingsModelFilterBarProps {
    isDark: boolean;
    checkboxClassName: string;
    showHiddenModelsInGenNodes?: boolean;
    onSetShowHiddenModelsInGenNodes?: (show: boolean) => void;
    uncommonModelCount?: number;
    onClearUncommonModels?: () => void;
    searchQuery: string;
    onSearchQueryChange: (value: string) => void;
    channelOptions?: { value: string; label: string }[];
    channelValue?: string;
    onChannelChange?: (value: string) => void;
}

export const SettingsModelFilterBar: React.FC<SettingsModelFilterBarProps> = ({
    isDark,
    checkboxClassName,
    showHiddenModelsInGenNodes = false,
    onSetShowHiddenModelsInGenNodes,
    uncommonModelCount = 0,
    onClearUncommonModels,
    searchQuery,
    onSearchQueryChange,
    channelOptions = [],
    channelValue = 'all',
    onChannelChange,
}) => {
    useUiLanguage();
    return (
        <div className="settings-model-filter-bar">
            <div className="flex flex-wrap items-center gap-3">
                {onSetShowHiddenModelsInGenNodes ? (
                    <label
                        className={`inline-flex items-center gap-2 w-fit shrink-0 select-none cursor-pointer ${
                            isDark ? 'text-zinc-400' : 'text-zinc-600'
                        }`}
                    >
                        <input
                            type="checkbox"
                            className={checkboxClassName}
                            checked={showHiddenModelsInGenNodes}
                            onChange={(e) => onSetShowHiddenModelsInGenNodes(e.target.checked)}
                            title={tUi("开启后，本列表与绘画/视频/3D 节点模型下拉会包含已勾选「不常用」的模型")}
                        />
                        <span className="text-xs">{tUi("显示不常用模型")}</span>
                    </label>
                ) : null}
                {showHiddenModelsInGenNodes && onClearUncommonModels ? (
                    <button
                        type="button"
                        className="settings-pill-btn shrink-0 whitespace-nowrap"
                        disabled={uncommonModelCount === 0}
                        onClick={onClearUncommonModels}
                        title={tUi("去掉全部不常用标记，这些模型会重新出现在画布的模型列表里")}
                    >
                        {tUi("取消全部不常用")}
                    </button>
                ) : null}
                {onChannelChange && channelOptions.length > 1 ? (
                    <SettingsFieldDropdown className="settings-channel-select relative shrink-0">
                        {(open, setOpen) => <>
                            <button
                                type="button"
                                aria-label={tUi("切换渠道")}
                                aria-expanded={open}
                                onClick={() => setOpen((value) => !value)}
                                className={`settings-model-search flex w-full items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg text-xs transition-colors ${
                                    isDark
                                        ? 'bg-zinc-900 border border-zinc-800 text-zinc-300'
                                        : 'bg-white border border-zinc-200 text-zinc-700'
                                }`}
                            >
                                <span className="truncate">{channelOptions.find((option) => option.value === channelValue)?.label ?? channelOptions[0].label}</span>
                                <ChevronDown size={14} className="shrink-0 opacity-60" />
                            </button>
                            {open && (
                                <div className={`${isDark ? 'sketch-dropdown sketch-dropdown-dark' : 'sketch-dropdown'} sketch-scrollbar max-h-72`}>
                                    {channelOptions.map((option) => (
                                        <button
                                            key={option.value}
                                            type="button"
                                            onClick={() => { onChannelChange(option.value); setOpen(false); }}
                                            className="sketch-dropdown-item flex items-center justify-between"
                                        >
                                            <span className="truncate">{option.label}</span>
                                            {option.value === channelValue ? <Check size={12} className="shrink-0 ml-2" /> : null}
                                        </button>
                                    ))}
                                </div>
                            )}
                        </>}
                    </SettingsFieldDropdown>
                ) : null}
                <div
                    className={`settings-model-search flex items-center gap-2 flex-1 min-w-0 px-2.5 py-1.5 rounded-lg text-xs transition-colors ${
                        isDark
                            ? 'bg-zinc-900 border border-zinc-800 text-zinc-300 focus-within:border-zinc-500'
                            : 'bg-white border border-zinc-200 text-zinc-700 focus-within:border-zinc-900'
                    }`}
                >
                    <Search size={14} className="shrink-0 opacity-50" />
                    <input
                        value={searchQuery}
                        onChange={(e) => onSearchQueryChange(e.target.value)}
                        placeholder={tUi("搜索模型名称，支持简写如 G、Gemini")}
                        className={`flex-1 min-w-0 bg-transparent outline-none text-xs ${
                            isDark ? 'placeholder:text-zinc-600' : 'placeholder:text-zinc-400'
                        }`}
                    />
                    {searchQuery ? (
                        <button
                            type="button"
                            onClick={() => onSearchQueryChange('')}
                            className={`shrink-0 p-0.5 rounded ${
                                isDark ? 'text-zinc-500 hover:text-zinc-300' : 'text-zinc-400 hover:text-zinc-600'
                            }`}
                            title={tUi("清空搜索")}
                        >
                            <X size={12} />
                        </button>
                    ) : null}
                </div>
            </div>
        </div>
    );
};
