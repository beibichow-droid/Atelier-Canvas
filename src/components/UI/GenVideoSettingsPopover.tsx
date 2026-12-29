/**
 * 视频节点底栏：生成方式 + 比例 + 清晰度 + 时长 + 生成音频 合并选择
 * 触发条摘要：参考 · 1:1 · 720p · 5s
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { RatioLegendBar } from './RatioLegendBar';
import { GenNodePortalDropdownMenu } from './GenNodePortalDropdownMenu';
import { buildGenVideoSettingsSummaryLabel } from '../../utils/genVideoSettingsParams';
import { GenSlidingSegmentedRow } from './SlidingSegmentedRow';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


export type GenVideoSettingsPillOption = {
    value: string;
    label: string;
    /** 右侧小徽标，如「新的」 */
    badge?: string;
};

export type GenVideoSettingsPopoverProps = {
    nodeId: string;
    isDark: boolean;
    dropdownType?: string;
    activeDropdown: { nodeId: string; type: string } | null;
    setActiveDropdown: React.Dispatch<React.SetStateAction<{ nodeId: string; type: string } | null>>;
    selectedRatio: string;
    ratioOptions: string[];
    onSelectRatio: (ratio: string) => void;
    /** 生成方式：首尾帧 / 参考|全能参考 / Grok 官方工作流；空则不显示 */
    modeOptions?: GenVideoSettingsPillOption[];
    selectedMode?: string;
    onSelectMode?: (mode: string) => void;
    /** pills=横向分段；list=官网同款纵向列表（Grok 1.5 五模式） */
    modeLayout?: 'pills' | 'list';
    showRatioSection?: boolean;
    showResolutionSection?: boolean;
    showDurationSection?: boolean;
    /** 比例区辅助说明（如剪辑继承原片） */
    ratioHint?: string;
    durationHint?: string;
    resolutionOptions?: string[];
    selectedResolution?: string;
    onSelectResolution?: (resolution: string) => void;
    durationOptions?: string[];
    selectedDuration?: string;
    allowAdaptiveDuration?: boolean;
    onSelectDuration?: (duration: string) => void;
    /** 胶囊旁手输秒数；不传时，连续整数秒会自动打开 */
    customDurationSeconds?: { min: number; max: number };
    showAudio?: boolean;
    audioEnabled?: boolean;
    onSelectAudio?: (enabled: boolean) => void;
    /** 覆盖「生成音频 / 开启 / 关闭」，可灵 V4 视频编辑用「是否保留原生」 */
    audioSectionLabel?: string;
    audioOffLabel?: string;
    audioOnLabel?: string;
    /** 第三方 Wan 3.0：标准 / 快速 */
    showPrimeVersion?: boolean;
    primeEnabled?: boolean;
    onSelectPrime?: (enabled: boolean) => void;
    /** 参考音色（Grok r2v，最多 3） */
    voiceOptions?: GenVideoSettingsPillOption[];
    selectedVoices?: string[];
    onToggleVoice?: (voiceId: string) => void;
    /** 纵向工作流下的首尾帧 / 参考分段（Gemini 常规生产） */
    framesModeOptions?: GenVideoSettingsPillOption[];
    selectedFramesMode?: string;
    onSelectFramesMode?: (mode: string) => void;
    /** Gemini 等少量比例：窄面板，不套用 Grok 七列加宽 */
    compactWorkflowPanel?: boolean | 'wide';
    settingsSlot?: React.ReactNode;
    summaryExtra?: string;
    className?: string;
};
function modeLabelLength(label: string): number {
    return Array.from(label).length;
}

/** 文案过长，或一排放不下的短标签，折成网格。可灵四档短文案仍走横条。 */
export function shouldWrapLongModePills(
    modeLayout: 'pills' | 'list',
    options: GenVideoSettingsPillOption[],
): boolean {
    return (
        modeLayout === 'pills' &&
        (options.length >= 6 ||
            (options.length >= 4 && options.some((opt) => modeLabelLength(opt.label) >= 6)))
    );
}

function compactModeColumns(options: GenVideoSettingsPillOption[]): 2 | 4 {
    return options.length >= 6 && options.every((opt) => modeLabelLength(opt.label) <= 5) ? 4 : 2;
}

type ParsedResolutionTierItem = {
    value: string;
    label: string;
    baseKey: string;
    baseLabel: string;
    noteLabel?: string;
    expensive?: boolean;
};

type ResolutionTierGridModel = {
    columns: Array<{ baseKey: string; baseLabel: string }>;
    basesByKey: Map<string, ParsedResolutionTierItem>;
    variantsByBase: Map<string, ParsedResolutionTierItem>;
    hasAnyVariant: boolean;
};

function compactResolutionNote(rawNote: string): { noteLabel: string; expensive: boolean } {
    const parts = rawNote
        .split(/[，,、/]+/)
        .map((part) => part.trim())
        .filter(Boolean);
    let expensive = false;
    const tags: string[] = [];
    for (const part of parts) {
        if (part === '贵') {
            expensive = true;
            continue;
        }
        tags.push(part.replace(/通道$/, ''));
    }
    return {
        noteLabel: tags.join('·') || (expensive ? '' : rawNote.trim()),
        expensive,
    };
}

/** 480P/720P/1080P 与对应的括号通道档位成对排列，兼容「标准版」基底与无基底的低价变体 */
function parseResolutionTierGrid(
    options: Array<{ value: string; label: string }>,
): ResolutionTierGridModel | null {
    if (options.length <= 4) return null;
    const basesByKey = new Map<string, ParsedResolutionTierItem>();
    const columnsByKey = new Map<string, { baseKey: string; baseLabel: string }>();
    const rawVariants: Array<{
        value: string;
        label: string;
        baseKey: string;
        baseLabel: string;
        rawNote: string;
    }> = [];

    for (const opt of options) {
        const label = String(opt.label || '').trim();
        const variantMatch = label.match(/^(\d+[pPkK])\s*[（(]([^）)]+)[）)]$/);
        if (variantMatch) {
            const baseKey = variantMatch[1].toLowerCase();
            const baseLabel = variantMatch[1];
            const rawNote = variantMatch[2];
            if (!columnsByKey.has(baseKey)) columnsByKey.set(baseKey, { baseKey, baseLabel });
            if (/^标准(?:版)?$/.test(rawNote.trim()) && !basesByKey.has(baseKey)) {
                basesByKey.set(baseKey, {
                    value: opt.value,
                    label: opt.label,
                    baseKey,
                    baseLabel,
                    noteLabel: rawNote.trim(),
                });
                continue;
            }
            rawVariants.push({
                value: opt.value,
                label: opt.label,
                baseKey,
                baseLabel,
                rawNote,
            });
            continue;
        }
        const baseMatch = label.match(/^(\d+[pPkK])$/);
        if (!baseMatch) return null;
        const baseKey = baseMatch[1].toLowerCase();
        const baseLabel = baseMatch[1];
        if (basesByKey.has(baseKey)) return null;
        if (!columnsByKey.has(baseKey)) columnsByKey.set(baseKey, { baseKey, baseLabel });
        basesByKey.set(baseKey, {
            value: opt.value,
            label: opt.label,
            baseKey,
            baseLabel,
        });
    }

    const columns = Array.from(columnsByKey.values());
    if (columns.length < 2 || columns.length > 4 || basesByKey.size === 0 || rawVariants.length === 0) {
        return null;
    }
    const variantsByBase = new Map<string, ParsedResolutionTierItem>();
    for (const variant of rawVariants) {
        if (variantsByBase.has(variant.baseKey)) return null;
        const { noteLabel, expensive } = compactResolutionNote(variant.rawNote);
        variantsByBase.set(variant.baseKey, {
            value: variant.value,
            label: variant.label,
            baseKey: variant.baseKey,
            baseLabel: variant.baseLabel,
            noteLabel,
            expensive,
        });
    }

    return {
        columns,
        basesByKey,
        variantsByBase,
        hasAnyVariant: variantsByBase.size > 0,
    };
}

const RESOLUTION_TIER_GRID_COLS: Record<number, string> = {
    2: 'grid-cols-2',
    3: 'grid-cols-3',
    4: 'grid-cols-4',
};

function ResolutionTierGrid({
    isDark,
    model,
    selected,
    onSelect,
    ariaLabel,
}: {
    isDark: boolean;
    model: ResolutionTierGridModel;
    selected?: string;
    onSelect: (value: string) => void;
    ariaLabel?: string;
}) {
    useUiLanguage();
    const colsClass = RESOLUTION_TIER_GRID_COLS[model.columns.length] || 'grid-cols-3';
    const baseBtnClass = (active: boolean) =>
        `qiaodoumayi-gen-workflow-mode-grid-item qiaodoumayi-gen-quality-pill flex min-w-0 items-center justify-center rounded-[9px] px-2 text-[12px] font-medium leading-none whitespace-nowrap transition-colors ${
            active
                ? isDark
                    ? 'bg-white/[0.12] text-white'
                    : 'bg-white text-zinc-900 shadow-sm'
                : isDark
                  ? 'bg-transparent text-zinc-400 hover:text-zinc-200'
                  : 'bg-transparent text-zinc-600 hover:text-zinc-900'
        }`;

    return (
        <div
            role="tablist"
            aria-label={ariaLabel}
            className={`qiaodoumayi-gen-resolution-tier-grid grid gap-1 rounded-[12px] p-1 ${colsClass} ${
                isDark ? 'bg-black/35' : 'bg-zinc-100'
            }`}
        >
            {model.columns.map((col) => {
                const opt = model.basesByKey.get(col.baseKey);
                if (!opt) {
                    return <div key={`empty-base-${col.baseKey}`} aria-hidden="true" className="min-h-[30px]" />;
                }
                const active = selected === opt.value;
                const fullLabel = tUi(opt.label);
                return (
                    <button
                        key={opt.value}
                        type="button"
                        role="tab"
                        aria-selected={active}
                        data-quality-pill-active={active ? 'true' : undefined}
                        title={fullLabel}
                        onClick={(e) => {
                            e.stopPropagation();
                            onSelect(opt.value);
                        }}
                        onMouseDown={(e) => e.stopPropagation()}
                        className={opt.noteLabel ? `${baseBtnClass(active)} gap-1` : baseBtnClass(active)}
                    >
                        {opt.noteLabel ? (
                            <>
                                <span>{opt.baseLabel}</span>
                                <span
                                    className={`text-[10px] font-normal ${
                                        active ? 'opacity-85' : 'opacity-65'
                                    }`}
                                >
                                    {tUi(opt.noteLabel)}
                                </span>
                            </>
                        ) : (
                            fullLabel
                        )}
                    </button>
                );
            })}
            {model.hasAnyVariant &&
                model.columns.map((col) => {
                    const variant = model.variantsByBase.get(col.baseKey);
                    if (!variant) {
                        return <div key={`empty-${col.baseKey}`} aria-hidden="true" className="min-h-[30px]" />;
                    }
                    const active = selected === variant.value;
                    const fullLabel = tUi(variant.label);
                    return (
                        <button
                            key={variant.value}
                            type="button"
                            role="tab"
                            aria-selected={active}
                            aria-label={fullLabel}
                            title={fullLabel}
                            data-quality-pill-active={active ? 'true' : undefined}
                            onClick={(e) => {
                                e.stopPropagation();
                                onSelect(variant.value);
                            }}
                            onMouseDown={(e) => e.stopPropagation()}
                            className={`${baseBtnClass(active)} qiaodoumayi-gen-resolution-tier-variant gap-1 text-[11.5px]`}
                        >
                            <span>{variant.baseLabel}</span>
                            {variant.noteLabel || variant.expensive ? (
                                <span
                                    className={`inline-flex items-center gap-0.5 text-[10px] font-normal ${
                                        active ? 'opacity-85' : 'opacity-65'
                                    }`}
                                >
                                    {variant.noteLabel ? <span>{tUi(variant.noteLabel)}</span> : null}
                                    {variant.noteLabel && variant.expensive ? <span>·</span> : null}
                                    {variant.expensive ? (
                                        <span
                                            className={`qiaodoumayi-gen-resolution-cost-tag font-medium ${
                                                isDark ? 'text-amber-400/90' : 'text-amber-600'
                                            }`}
                                        >
                                            {tUi('贵')}
                                        </span>
                                    ) : null}
                                </span>
                            ) : null}
                        </button>
                    );
                })}
        </div>
    );
}

function WorkflowModePillsGrid({
    isDark,
    options,
    selected,
    onSelect,
    ariaLabel,
}: {
    isDark: boolean;
    options: GenVideoSettingsPillOption[];
    selected?: string;
    onSelect: (value: string) => void;
    ariaLabel?: string;
}) {
    useUiLanguage();
    return (
        <div
            role="tablist"
            aria-label={ariaLabel}
            className={`qiaodoumayi-gen-workflow-mode-grid grid gap-1.5 ${
                compactModeColumns(options) === 4 ? 'grid-cols-4' : 'grid-cols-2'
            }`}
        >
            {options.map((opt) => {
                const active = selected === opt.value;
                return (
                    <button
                        key={opt.value}
                        type="button"
                        role="tab"
                        aria-selected={active}
                        data-quality-pill-active={active ? 'true' : undefined}
                        onClick={(e) => {
                            e.stopPropagation();
                            onSelect(opt.value);
                        }}
                        onMouseDown={(e) => e.stopPropagation()}
                        className={`qiaodoumayi-gen-workflow-mode-grid-item qiaodoumayi-gen-quality-pill flex min-w-0 items-center justify-center rounded-[10px] px-2 py-2 text-[12px] font-medium leading-none whitespace-nowrap transition-colors ${
                            active
                                ? isDark
                                    ? 'bg-white/[0.12] text-white'
                                    : 'bg-white text-zinc-900 shadow-sm'
                                : isDark
                                  ? 'bg-black/35 text-zinc-400 hover:text-zinc-200'
                                  : 'bg-zinc-100 text-zinc-600 hover:text-zinc-900'
                        }`}
                    >
                        {tUi(opt.label)}
                    </button>
                );
            })}
        </div>
    );
}

/** 官网同款纵向工作流列表（常规生产 / 参考视频 / …） */
function WorkflowModeList({
    isDark,
    options,
    selected,
    onSelect,
}: {
    isDark: boolean;
    options: GenVideoSettingsPillOption[];
    selected?: string;
    onSelect: (value: string) => void;
}) {
    useUiLanguage();
    if (options.length === 0) return null;
    return (
        <div className="qiaodoumayi-gen-workflow-mode-list flex w-full flex-col">
            {options.map((opt) => {
                const active = selected === opt.value;
                return (
                    <button
                        key={opt.value}
                        type="button"
                        onClick={(e) => {
                            e.stopPropagation();
                            onSelect(opt.value);
                        }}
                        onMouseDown={(e) => e.stopPropagation()}
                        data-workflow-mode-active={active ? 'true' : undefined}
                        className={`qiaodoumayi-gen-workflow-mode-item flex w-full items-center justify-between gap-2 text-left transition-colors ${
                            active
                                ? isDark
                                    ? 'text-white'
                                    : 'text-zinc-900'
                                : isDark
                                  ? 'text-zinc-500 hover:text-zinc-200'
                                  : 'text-zinc-500 hover:text-zinc-800'
                        }`}
                    >
                        <span className="truncate">{tUi(opt.label)}</span>
                        {opt.badge ? (
                            <span className="qiaodoumayi-gen-workflow-mode-badge shrink-0">
                                {opt.badge}
                            </span>
                        ) : null}
                    </button>
                );
            })}
        </div>
    );
}

function durationValueToSeconds(value: string | undefined): number | null {
    const raw = String(value ?? '').trim();
    if (!raw || raw === '自适应' || raw === '-1' || /^auto$/i.test(raw)) return null;
    const n = parseInt(raw.replace(/s$/i, ''), 10);
    return Number.isFinite(n) ? n : null;
}

function parseCustomDurationSeconds(
    text: string,
    min: number,
    max: number,
): string | null {
    const n = parseInt(String(text).trim(), 10);
    if (!Number.isFinite(n)) return null;
    const clamped = Math.min(max, Math.max(min, Math.round(n)));
    return `${clamped}s`;
}

/** 每个整数秒都可选时，才能安全地用手输框跳到任意一秒 */
function contiguousSecondRange(values: string[]): { min: number; max: number } | undefined {
    const seconds = [...new Set(
        values.map((value) => durationValueToSeconds(value)).filter((value): value is number => value != null),
    )].sort((a, b) => a - b);
    if (seconds.length < 2) return undefined;
    const min = seconds[0];
    const max = seconds[seconds.length - 1];
    if (max - min + 1 !== seconds.length) return undefined;
    return { min, max };
}

function DurationPillsRow({
    isDark,
    options,
    selected,
    onSelect,
}: {
    isDark: boolean;
    options: Array<{ value: string; label: string }>;
    selected?: string;
    onSelect: (value: string) => void;
}) {
    useUiLanguage();
    const rowRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        const row = rowRef.current;
        if (!row) return;
        const syncFade = () => {
            row.style.setProperty('--duration-fade-left', row.scrollLeft > 1 ? '24px' : '0px');
            row.style.setProperty('--duration-fade-right', row.scrollWidth - row.clientWidth - row.scrollLeft > 1 ? '24px' : '0px');
        };
        const onWheel = (event: WheelEvent) => {
            if (row.scrollWidth <= row.clientWidth) return;
            const delta =
                Math.abs(event.deltaY) >= Math.abs(event.deltaX) ? event.deltaY : event.deltaX;
            if (delta === 0) return;
            event.preventDefault();
            event.stopPropagation();
            row.scrollLeft += delta;
        };
        syncFade();
        const resizeObserver = new ResizeObserver(syncFade);
        resizeObserver.observe(row);
        row.addEventListener('scroll', syncFade, { passive: true });
        row.addEventListener('wheel', onWheel, { passive: false });
        return () => {
            resizeObserver.disconnect();
            row.removeEventListener('scroll', syncFade);
            row.removeEventListener('wheel', onWheel);
        };
    }, [options]);

    useEffect(() => {
        const row = rowRef.current;
        if (!row || !selected) return;
        const active = row.querySelector<HTMLElement>('[data-quality-pill-active="true"]');
        if (!active) return;
        const left = active.offsetLeft - (row.clientWidth - active.offsetWidth) / 2;
        row.scrollTo({ left: Math.max(0, left), behavior: 'smooth' });
    }, [selected]);

    return (
        <div
            ref={rowRef}
            role="tablist"
            aria-label={tUi("生成时长")}
            className={`qiaodoumayi-gen-video-duration-pills qiaodoumayi-gen-quality-pills flex min-w-0 flex-1 items-center rounded-[12px] p-1 ${
                isDark ? 'bg-black/35' : 'bg-zinc-100'
            }`}
        >
            {options.map((opt) => {
                const active = selected === opt.value;
                return (
                    <button
                        key={opt.value}
                        type="button"
                        role="tab"
                        aria-selected={active}
                        data-quality-pill-active={active ? 'true' : undefined}
                        className={`qiaodoumayi-gen-quality-pill flex-none rounded-[10px] h-8 px-2.5 text-[12px] font-medium leading-none whitespace-nowrap transition-colors ${
                            active
                                ? isDark
                                    ? 'text-white'
                                    : 'text-zinc-900'
                                : isDark
                                  ? 'text-zinc-400 hover:text-zinc-200'
                                  : 'text-zinc-500 hover:text-zinc-800'
                        }`}
                        onClick={(e) => {
                            e.stopPropagation();
                            onSelect(opt.value);
                        }}
                        onMouseDown={(e) => e.stopPropagation()}
                    >
                        {tUi(opt.label)}
                    </button>
                );
            })}
        </div>
    );
}

function DurationSecondsInput({
    isDark,
    min,
    max,
    text,
    onTextChange,
    onCommit,
}: {
    isDark: boolean;
    min: number;
    max: number;
    text: string;
    onTextChange: (next: string) => void;
    onCommit: () => void;
}) {
    useUiLanguage();
    return (
        <div
            className={`qiaodoumayi-gen-video-duration-custom flex shrink-0 items-center rounded-[12px] ${
                isDark ? 'bg-black/35 text-white' : 'bg-zinc-100 text-zinc-900'
            }`}
            title={tUi("输入 {0}–{1} 秒", min, max)}
            onMouseDown={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
        >
            <input
                type="text"
                inputMode="numeric"
                pattern="[0-9]*"
                maxLength={2}
                aria-label={tUi("自定义时长 {0} 到 {1} 秒", min, max)}
                value={text}
                placeholder=""
                onChange={(e) => {
                    onTextChange(e.target.value.replace(/\D/g, '').slice(0, 2));
                }}
                onBlur={onCommit}
                onKeyDown={(e) => {
                    e.stopPropagation();
                    if (e.key === 'Enter') {
                        e.preventDefault();
                        onCommit();
                        (e.currentTarget as HTMLInputElement).blur();
                    }
                }}
                onMouseDown={(e) => e.stopPropagation()}
                onClick={(e) => e.stopPropagation()}
                className={`w-7 bg-transparent text-center text-[12px] font-medium outline-none ${
                    isDark
                        ? 'text-white placeholder:text-zinc-500'
                        : 'text-zinc-900 placeholder:text-zinc-400'
                }`}
            />
            <span
                className={`text-[12px] font-medium ${
                    isDark ? 'text-zinc-400' : 'text-zinc-500'
                }`}
            >
                s
            </span>
        </div>
    );
}

export const GenVideoSettingsPopover: React.FC<GenVideoSettingsPopoverProps> = ({
    nodeId,
    isDark,
    dropdownType = 'video-settings',
    activeDropdown,
    setActiveDropdown,
    selectedRatio,
    ratioOptions,
    onSelectRatio,
    modeOptions = [],
    selectedMode,
    onSelectMode,
    modeLayout = 'pills',
    showRatioSection = true,
    showResolutionSection = true,
    showDurationSection = true,
    ratioHint,
    durationHint,
    resolutionOptions = [],
    selectedResolution,
    onSelectResolution,
    durationOptions = [],
    selectedDuration,
    allowAdaptiveDuration = false,
    onSelectDuration,
    customDurationSeconds,
    showAudio = false,
    audioEnabled = false,
    audioSectionLabel,
    audioOffLabel,
    audioOnLabel,
    onSelectAudio,
    showPrimeVersion = false,
    primeEnabled = false,
    onSelectPrime,
    voiceOptions = [],
    selectedVoices = [],
    onToggleVoice,
    framesModeOptions = [],
    selectedFramesMode,
    onSelectFramesMode,
    compactWorkflowPanel = false,
    settingsSlot,
    summaryExtra,
    className = '',
}) => {
    useUiLanguage();
    const buttonRef = useRef<HTMLButtonElement>(null);
    const open = activeDropdown?.nodeId === nodeId && activeDropdown?.type === dropdownType;
    const explicitDuration = allowAdaptiveDuration && selectedDuration === '自适应' ? selectedDuration
        : durationValueToSeconds(selectedDuration) === null ? durationOptions.find(value => durationValueToSeconds(value) !== null) : selectedDuration;
    /** 时长：面板内先改草稿，关闭后才写回，避免底栏摘要宽度跟着跳 */
    const [draftDuration, setDraftDuration] = useState(explicitDuration);
    const [customDurText, setCustomDurText] = useState('');
    const openPrevRef = useRef(open);
    const draftDurationRef = useRef(draftDuration);
    const customDurTextRef = useRef(customDurText);
    const selectedDurationRef = useRef(selectedDuration);
    const onSelectDurationRef = useRef(onSelectDuration);
    const customDurRangeRef = useRef(customDurationSeconds);
    draftDurationRef.current = draftDuration;
    customDurTextRef.current = customDurText;
    selectedDurationRef.current = selectedDuration;
    onSelectDurationRef.current = onSelectDuration;

    const syncCustomDurText = (dur: string | undefined) => {
        const n = durationValueToSeconds(dur);
        setCustomDurText(n == null ? '' : String(n));
    };

    const commitCustomDurText = () => {
        const range = customDurRangeRef.current;
        if (!range) return;
        const parsed = parseCustomDurationSeconds(customDurTextRef.current, range.min, range.max);
        if (parsed) {
            setDraftDuration(parsed);
            setCustomDurText(String(durationValueToSeconds(parsed) ?? ''));
            return;
        }
        syncCustomDurText(draftDurationRef.current);
    };

    useEffect(() => {
        if (open) {
            setDraftDuration(explicitDuration);
            syncCustomDurText(explicitDuration);
        }
    }, [open, explicitDuration]);

    useEffect(() => {
        const wasOpen = openPrevRef.current;
        openPrevRef.current = open;
        if (!wasOpen || open) return;
        const commit = onSelectDurationRef.current;
        let draft = draftDurationRef.current;
        const range = customDurRangeRef.current;
        if (range) {
            const parsed = parseCustomDurationSeconds(
                customDurTextRef.current,
                range.min,
                range.max,
            );
            if (parsed) draft = parsed;
        }
        const committed = selectedDurationRef.current;
        if (commit && draft && draft !== committed) commit(draft);
    }, [open]);

    const resolutionPillOptions = useMemo(
        () =>
            resolutionOptions.map((res) => {
                const lower = String(res || '').toLowerCase();
                let label = res;
                if (/^\d+k$/i.test(res)) label = res.toUpperCase();
                else if (lower === 'std') label = 'std (高性能)';
                else if (lower === 'pro') label = 'pro (高表现)';
                return { value: res, label };
            }),
        [resolutionOptions],
    );

    const durationPillOptions = useMemo(
        () => [
            ...(allowAdaptiveDuration ? [{ value: '自适应', label: '自动' }] : []),
            ...durationOptions.filter(value => durationValueToSeconds(value) !== null).map((d) => ({ value: d, label: d })),
        ],
        [durationOptions, allowAdaptiveDuration],
    );
    const durationRange = useMemo(
        () => customDurationSeconds ?? contiguousSecondRange(durationPillOptions.map((option) => option.value)),
        [customDurationSeconds, durationPillOptions],
    );
    customDurRangeRef.current = durationRange;

    const summary = useMemo(() => {
        const modeLabel =
            modeOptions.find((m) => m.value === selectedMode)?.label || selectedMode;
        const resValue =
            resolutionOptions.length > 0
                ? selectedResolution && resolutionOptions.includes(selectedResolution)
                    ? selectedResolution
                    : resolutionOptions[0]
                : undefined;
        const resLabel = resValue
            ? resolutionPillOptions.find((o) => o.value === resValue)?.label || resValue
            : undefined;
        const label = buildGenVideoSettingsSummaryLabel({
            modeLabel: modeOptions.length > 0 ? modeLabel : undefined,
            primeLabel: showPrimeVersion && primeEnabled ? '快速' : undefined,
            ratio: showRatioSection ? selectedRatio || 'Auto' : undefined,
            resolution: showResolutionSection ? resLabel : undefined,
            duration: showDurationSection ? selectedDuration : undefined,
        });
        return [label, summaryExtra].filter(Boolean).join(' · ');
    }, [
        modeOptions,
        selectedMode,
        selectedRatio,
        selectedResolution,
        resolutionOptions,
        resolutionPillOptions,
        selectedDuration,
        showRatioSection,
        showResolutionSection,
        showDurationSection,
        showPrimeVersion,
        primeEnabled,
        summaryExtra,
    ]);

    /**
     * Seedance「低价版」或四档横条工作流加宽；
     * 其余模型保持默认 380px，避免 std(高性能) 等长文案误触加宽。
     */
    const resolutionTierGrid = useMemo(
        () => parseResolutionTierGrid(resolutionPillOptions),
        [resolutionPillOptions],
    );
    const hasLowPriceResolution = resolutionPillOptions.some((o) =>
        String(o.label).includes('低价'),
    );
    const wrapLongModePills = shouldWrapLongModePills(modeLayout, modeOptions);
    /** 两个二元分段开关（生成方式 + 生成音频）并排放在首行，大幅降低弹层高度 */
    const pairModeAndAudio =
        modeOptions.length > 0 &&
        modeOptions.length <= 2 &&
        Boolean(onSelectMode) &&
        modeLayout !== 'list' &&
        !wrapLongModePills &&
        framesModeOptions.length === 0 &&
        showAudio &&
        Boolean(onSelectAudio) &&
        compactWorkflowPanel !== true;
    const oneRowRatio =
        showRatioSection &&
        ((hasLowPriceResolution || compactWorkflowPanel === 'wide')
            ? ratioOptions.length >= 6
            : compactWorkflowPanel !== true && ratioOptions.length === 7);
    const widePanel =
        compactWorkflowPanel === 'wide' ||
        hasLowPriceResolution ||
        wrapLongModePills ||
        modeOptions.length >= 4 ||
        pairModeAndAudio ||
        Boolean(resolutionTierGrid) ||
        oneRowRatio;
    const hasCustomAudioLabels = Boolean(audioOffLabel || audioOnLabel);
    const audioSegmentOptions = hasCustomAudioLabels
        ? [
            { value: 'off', label: audioOffLabel || '关闭' },
            { value: 'on', label: audioOnLabel || '开启' },
        ]
        : [
            { value: 'on', label: '开启' },
            { value: 'off', label: '关闭' },
        ];
    const selectedResolutionValue =
        selectedResolution && resolutionOptions.includes(selectedResolution)
            ? selectedResolution
            : resolutionOptions[0];
    const btnCls = `node-dropdown-button flex items-center gap-1.5 px-2 py-1 rounded text-[10px] border shrink-0 whitespace-nowrap ${
        isDark
            ? 'bg-transparent hover:bg-white/5 text-white border-white/30'
            : 'bg-transparent hover:bg-black/5 text-gray-900 border-gray-300'
    }`;

    return (
        <div className={`relative shrink-0 overflow-visible flex items-center gap-0.5 ${className}`}>
            <button
                ref={buttonRef}
                type="button"
                data-gen-dropdown-type={dropdownType}
                onClick={(e) => {
                    e.stopPropagation();
                    setActiveDropdown(open ? null : { nodeId, type: dropdownType });
                }}
                onMouseDown={(e) => e.stopPropagation()}
                className={btnCls}
                title={tUi("生成参数")}
            >
                <span className="inline-flex items-center gap-1">
                    {summary}
                </span>
            </button>
            <GenNodePortalDropdownMenu
                open={open}
                anchorRef={buttonRef}
                isDark={isDark}
                align="center"
                minWidth={0}
                maxHeight={settingsSlot ? 680 : modeLayout === 'list' ? 560 : 520}
                placement="above"
                className={`qiaodoumayi-gen-ratio-panel qiaodoumayi-gen-size-panel qiaodoumayi-gen-video-settings-panel ${
                    modeLayout === 'list' && !compactWorkflowPanel
                        ? 'qiaodoumayi-gen-video-settings-panel--workflow'
                        : ''
                } ${compactWorkflowPanel ? 'qiaodoumayi-gen-video-settings-panel--workflow-compact' : ''} ${
                    oneRowRatio ? 'qiaodoumayi-gen-video-settings-panel--one-row-ratio' : ''
                } ${widePanel ? 'qiaodoumayi-gen-video-settings-panel--wide' : ''}`}
            >
                <div className="qiaodoumayi-gen-ratio-panel-content qiaodoumayi-gen-size-panel-content"
                    onKeyDown={(event) => { if (event.key === 'Escape') { event.stopPropagation(); setActiveDropdown(null); buttonRef.current?.focus(); } }}>
                    {pairModeAndAudio ? (
                        <div
                            className={`qiaodoumayi-gen-size-section qiaodoumayi-gen-size-section--paired mb-3 grid gap-2.5 ${
                                hasCustomAudioLabels
                                    ? 'grid-cols-2'
                                    : 'grid-cols-[minmax(0,1.15fr)_minmax(0,0.85fr)]'
                            }`}
                        >
                            <div className="min-w-0">
                                <div className="qiaodoumayi-gen-popover-label">{tUi("生成方式")}</div>
                                <GenSlidingSegmentedRow
                                    isDark={isDark}
                                    options={modeOptions}
                                    selected={selectedMode}
                                    onSelect={onSelectMode!}
                                    ariaLabel={tUi("生成方式")}
                                    className="qiaodoumayi-gen-video-segmented-row"
                                />
                            </div>
                            <div className="min-w-0">
                                <div className="qiaodoumayi-gen-popover-label">{tUi(audioSectionLabel || "生成音频")}</div>
                                <GenSlidingSegmentedRow
                                    isDark={isDark}
                                    options={audioSegmentOptions}
                                    selected={audioEnabled ? 'on' : 'off'}
                                    onSelect={(v) => onSelectAudio!(v === 'on')}
                                    ariaLabel={tUi(audioSectionLabel || "生成音频")}
                                    className="qiaodoumayi-gen-video-segmented-row"
                                />
                            </div>
                        </div>
                    ) : modeOptions.length > 0 && onSelectMode && (
                        <div
                            className={`qiaodoumayi-gen-size-section ${
                                modeLayout === 'list' ? 'mb-2.5' : 'mb-3'
                            }`}
                        >
                            <div className="qiaodoumayi-gen-popover-label">{tUi("生成方式")}</div>
                            {modeLayout === 'list' ? (
                                <WorkflowModeList
                                    isDark={isDark}
                                    options={modeOptions}
                                    selected={selectedMode}
                                    onSelect={onSelectMode}
                                />
                            ) : wrapLongModePills ? (
                                <WorkflowModePillsGrid
                                    isDark={isDark}
                                    options={modeOptions}
                                    selected={selectedMode}
                                    onSelect={onSelectMode}
                                    ariaLabel={tUi("生成方式")}
                                />
                            ) : (
                                <GenSlidingSegmentedRow
                                    isDark={isDark}
                                    options={modeOptions}
                                    selected={selectedMode}
                                    onSelect={onSelectMode}
                                    ariaLabel={tUi("生成方式")}
                                    className="qiaodoumayi-gen-video-segmented-row"
                                />
                            )}
                            {framesModeOptions.length > 0 && onSelectFramesMode ? (
                                <div className="mt-2">
                                    <GenSlidingSegmentedRow
                                        isDark={isDark}
                                        options={framesModeOptions}
                                        selected={selectedFramesMode}
                                        onSelect={onSelectFramesMode}
                                        ariaLabel={tUi("首尾帧")}
                                        className="qiaodoumayi-gen-video-segmented-row"
                                    />
                                </div>
                            ) : null}
                            {compactWorkflowPanel && ratioHint ? (
                                <div
                                    className={`mt-1.5 text-[10px] leading-snug font-normal ${
                                        isDark ? 'text-zinc-500' : 'text-zinc-400'
                                    }`}
                                >
                                    {ratioHint}
                                </div>
                            ) : null}
                        </div>
                    )}

                    {showRatioSection ? (
                        <div className="qiaodoumayi-gen-size-section mb-3">
                            <div className="qiaodoumayi-gen-popover-label">
                                {tUi("比例")}{!compactWorkflowPanel && ratioHint ? (
                                    <span
                                        className={`ml-1 font-normal ${
                                            isDark ? 'text-zinc-500' : 'text-zinc-400'
                                        }`}
                                    >
                                        （{ratioHint}）
                                    </span>
                                ) : ratioOptions.length === 1 && ratioOptions[0] === 'Auto' ? (
                                    <span
                                        className={`ml-1 font-normal ${
                                            isDark ? 'text-zinc-500' : 'text-zinc-400'
                                        }`}
                                    >
                                        {tUi("（跟随首帧）")}</span>
                                ) : null}
                            </div>
                            <div className="qiaodoumayi-gen-ratio-grid qiaodoumayi-gen-ratio-grid--compact">
                                <RatioLegendBar
                                    isDark={isDark}
                                    selectedRatio={selectedRatio || 'Auto'}
                                    filterRatios={ratioOptions}
                                    onSelect={onSelectRatio}
                                />
                            </div>
                        </div>
                    ) : null}

                    {showPrimeVersion && onSelectPrime ? (
                        <div className="qiaodoumayi-gen-size-section mb-3">
                            <div className="qiaodoumayi-gen-popover-label">{tUi("模型版本")}</div>
                            <GenSlidingSegmentedRow
                                isDark={isDark}
                                options={[
                                    { value: 'standard', label: '标准' },
                                    { value: 'prime', label: '快速' },
                                ]}
                                selected={primeEnabled ? 'prime' : 'standard'}
                                onSelect={(v) => onSelectPrime(v === 'prime')}
                                ariaLabel={tUi("模型版本")}
                                className="qiaodoumayi-gen-video-segmented-row"
                            />
                        </div>
                    ) : null}

                    {showResolutionSection &&
                        resolutionPillOptions.length > 0 &&
                        onSelectResolution && (
                        <div className="qiaodoumayi-gen-size-section mb-3">
                            <div className="qiaodoumayi-gen-popover-label">{tUi("清晰度")}</div>
                            {resolutionTierGrid ? (
                                <ResolutionTierGrid
                                    isDark={isDark}
                                    model={resolutionTierGrid}
                                    selected={selectedResolutionValue}
                                    onSelect={onSelectResolution}
                                    ariaLabel={tUi("清晰度")}
                                />
                            ) : resolutionPillOptions.length > 4 ? (
                                <WorkflowModePillsGrid
                                    isDark={isDark}
                                    options={resolutionPillOptions}
                                    selected={selectedResolutionValue}
                                    onSelect={onSelectResolution}
                                    ariaLabel={tUi("清晰度")}
                                />
                            ) : (
                                <GenSlidingSegmentedRow
                                    isDark={isDark}
                                    options={resolutionPillOptions}
                                    selected={selectedResolutionValue}
                                    onSelect={onSelectResolution}
                                    ariaLabel={tUi("清晰度")}
                                    className="qiaodoumayi-gen-video-segmented-row"
                                />
                            )}
                        </div>
                    )}

                    {showDurationSection &&
                        durationPillOptions.length > 0 &&
                        onSelectDuration && (
                        <div className="qiaodoumayi-gen-size-section mb-3">
                            <div className="qiaodoumayi-gen-popover-label">
                                {tUi("生成时长")}{durationHint ? (
                                    <span
                                        className={`ml-1 font-normal ${
                                            isDark ? 'text-zinc-500' : 'text-zinc-400'
                                        }`}
                                    >
                                        （{durationHint}）
                                    </span>
                                ) : null}
                            </div>
                            <div className="qiaodoumayi-gen-video-duration-row flex w-full items-stretch gap-1.5">
                                <DurationPillsRow
                                    isDark={isDark}
                                    options={durationPillOptions}
                                    selected={draftDuration || selectedDuration}
                                    onSelect={(v) => {
                                        setDraftDuration(v);
                                        syncCustomDurText(v);
                                    }}
                                />
                                {durationRange ? (
                                    <DurationSecondsInput
                                        isDark={isDark}
                                        min={durationRange.min}
                                        max={durationRange.max}
                                        text={customDurText}
                                        onTextChange={(next) => {
                                            setCustomDurText(next);
                                            const n = parseInt(next, 10);
                                            if (
                                                Number.isFinite(n) &&
                                                n >= durationRange.min &&
                                                n <= durationRange.max
                                            ) {
                                                setDraftDuration(`${n}s`);
                                            }
                                        }}
                                        onCommit={commitCustomDurText}
                                    />
                                ) : null}
                            </div>
                        </div>
                    )}

                    {voiceOptions.length > 0 && onToggleVoice && (
                        <div className="qiaodoumayi-gen-size-section mb-1">
                            <div className="qiaodoumayi-gen-popover-label">
                                {tUi("参考音色")}<span
                                    className={`ml-1 font-normal ${
                                        isDark ? 'text-zinc-500' : 'text-zinc-400'
                                    }`}
                                >
                                    {tUi("（最多 3）")}</span>
                            </div>
                            <div className="qiaodoumayi-gen-voice-chip-row flex flex-wrap gap-1.5">
                                {voiceOptions.map((opt) => {
                                    const active = selectedVoices.includes(opt.value);
                                    const atCap = !active && selectedVoices.length >= 3;
                                    return (
                                        <button
                                            key={opt.value}
                                            type="button"
                                            disabled={atCap}
                                            title={
                                                active
                                                    ? tUi("取消 {0}；提示词可用 <AUDIO_n>", opt.label)
                                                    : tUi("选择 {0}", opt.label)
                                            }
                                            onClick={(e) => {
                                                e.stopPropagation();
                                                onToggleVoice(opt.value);
                                            }}
                                            onMouseDown={(e) => e.stopPropagation()}
                                            className={`qiaodoumayi-gen-voice-chip rounded-[10px] px-2.5 py-1.5 text-[12px] font-medium transition-colors ${
                                                active
                                                    ? isDark
                                                        ? 'bg-white/12 text-white'
                                                        : 'bg-white text-zinc-900 shadow-sm'
                                                    : isDark
                                                      ? 'bg-black/35 text-zinc-400 hover:text-zinc-200 disabled:opacity-40'
                                                      : 'bg-zinc-100 text-zinc-600 hover:text-zinc-900 disabled:opacity-40'
                                            }`}
                                        >
                                            {tUi(opt.label)}
                                        </button>
                                    );
                                })}
                            </div>
                        </div>
                    )}

                    {!pairModeAndAudio && showAudio && onSelectAudio && (
                        <div className="qiaodoumayi-gen-size-section">
                            <div className="qiaodoumayi-gen-popover-label">{tUi(audioSectionLabel || "生成音频")}</div>
                            <GenSlidingSegmentedRow
                                isDark={isDark}
                                options={audioSegmentOptions}
                                selected={audioEnabled ? 'on' : 'off'}
                                onSelect={(v) => onSelectAudio(v === 'on')}
                                ariaLabel={tUi(audioSectionLabel || "生成音频")}
                                className="qiaodoumayi-gen-video-segmented-row"
                            />
                        </div>
                    )}
                    {settingsSlot}
                </div>
            </GenNodePortalDropdownMenu>
        </div>
    );
};
