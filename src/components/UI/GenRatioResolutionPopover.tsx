/**
 * 绘画节点底栏：比例 + 画质（分辨率）合并选择
 * 触发条：「9:16 · 1K · 低」；弹层：画质分段 pills + 比例图标网格（对齐参考图）
 */
import React, { useMemo, useRef } from 'react';
import { RatioLegendBar } from './RatioLegendBar';
import { GenNodePortalDropdownMenu } from './GenNodePortalDropdownMenu';
import { GenSlidingSegmentedRow } from './SlidingSegmentedRow';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


export type GenRatioResolutionQualityOption = {
    value: string;
    label: string;
};

export type GenRatioResolutionPopoverProps = {
    nodeId: string;
    isDark: boolean;
    dropdownType?: string;
    activeDropdown: { nodeId: string; type: string } | null;
    setActiveDropdown: React.Dispatch<React.SetStateAction<{ nodeId: string; type: string } | null>>;
    /** 当前比例（如 Auto / 16:9 / 自定义） */
    selectedRatio: string;
    ratioOptions: string[];
    onSelectRatio: (ratio: string) => void;
    /** 分辨率档（1K/2K/4K…）；空则不显示分辨率区 */
    resolutionOptions?: string[];
    selectedResolution?: string;
    onSelectResolution?: (resolution: string) => void;
    /** 质量档（高/中/低）；空则不显示 */
    qualityOptions?: GenRatioResolutionQualityOption[];
    selectedQuality?: string;
    onSelectQuality?: (quality: string) => void;
    /** 背景模式（如默认 / 透明底）；空则不显示 */
    backgroundOptions?: GenRatioResolutionQualityOption[];
    selectedBackground?: string;
    onSelectBackground?: (background: string) => void;
    moderationOptions?: GenRatioResolutionQualityOption[];
    selectedModeration?: string;
    onSelectModeration?: (moderation: string) => void;
    /** 追加到触发条摘要（如“透明底”） */
    summaryExtra?: string;
    settingsSlot?: React.ReactNode;
    /** 选比例后是否关闭弹层（默认 true） */
    closeOnRatioSelect?: boolean;
    /** 隐藏比例网格（如智能扩图锁定自适应） */
    hideRatioSection?: boolean;
    /** default：描边按钮；bare：Chat 那种无框文字 */
    buttonVariant?: 'default' | 'bare';
    disabled?: boolean;
    /** 触发条额外内容（如自定义尺寸入口） */
    trailingSlot?: React.ReactNode;
    /** 覆盖 Portal 弹层 z-index（例如全屏预览内） */
    menuZIndex?: number;
    className?: string;
};

function parseRatioParts(ratio: string): [number, number] | null {
    const t = String(ratio || '').trim();
    if (!t || t === 'Auto' || t === '自适应' || t === '自定义' || t === 'custom') return null;
    const m = t.match(/^(\d+(?:\.\d+)?)\s*[:/x×]\s*(\d+(?:\.\d+)?)$/i);
    if (!m) return null;
    const w = Number(m[1]);
    const h = Number(m[2]);
    if (!Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) return null;
    return [w, h];
}

/** 触发条左侧比例线框图标 */
export function GenRatioShapeTriggerIcon({
    ratio,
}: {
    ratio: string;
    isDark: boolean;
}) {
    useUiLanguage();
    const parts = parseRatioParts(ratio);
    const stroke = 'currentColor';
    if (!parts) {
        return (
            <svg
                width="12"
                height="12"
                viewBox="0 0 16 14"
                fill="none"
                className="shrink-0 opacity-90"
                aria-hidden
            >
                <path
                    d="M1.5 4.2V2.4c0-.5.4-.9.9-.9H4.4M11.6 1.5h2c.5 0 .9.4.9.9v1.8M14.5 9.8v1.8c0 .5-.4.9-.9.9h-2M4.4 12.5H2.4c-.5 0-.9-.4-.9-.9V9.8"
                    stroke={stroke}
                    strokeWidth="1.55"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                />
                <rect
                    x="5"
                    y="4"
                    width="6"
                    height="6"
                    rx="0.8"
                    stroke={stroke}
                    strokeWidth="1.55"
                />
            </svg>
        );
    }
    const [rw, rh] = parts;
    const maxW = 12;
    const maxH = 12;
    let w = maxW;
    let h = (rh / rw) * maxW;
    if (h > maxH) {
        h = maxH;
        w = (rw / rh) * maxH;
    }
    return (
        <span
            className="shrink-0 inline-flex items-center justify-center"
            style={{ width: 14, height: 14 }}
            aria-hidden
        >
            <span
                className="box-border rounded-[1.5px]"
                style={{
                    width: Math.max(5, w),
                    height: Math.max(5, h),
                    border: `1.5px solid ${stroke}`,
                }}
            />
        </span>
    );
}

function formatRatioTriggerLabel(ratio: string): string {
    const t = String(ratio || '').trim();
    if (!t || t === 'Auto') return '自适应';
    if (t === 'custom') return '自定义';
    return t;
}

function formatResolutionTriggerLabel(resolution: string): string {
    const r = String(resolution || '').trim();
    if (!r) return '';
    if (r === 'Auto' || r === 'auto') return '自适应';
    if (r === 'custom') return '自定义';
    if (/^\d+k$/i.test(r)) return r.toUpperCase();
    return r;
}

/** 紧凑摘要：比例 · 画质 · 质量 */
export function buildGenSizeSummaryLabel(parts: {
    ratio?: string;
    resolution?: string;
    quality?: string;
    extra?: string;
}): string {
    const chunks: string[] = [];
    if (parts.ratio) chunks.push(formatRatioTriggerLabel(parts.ratio));
    if (parts.resolution) {
        const label = formatResolutionTriggerLabel(parts.resolution);
        if (label && label !== chunks[0]) chunks.push(label);
    }
    if (parts.quality) chunks.push(parts.quality);
    if (parts.extra) chunks.push(parts.extra);
    return chunks.join(' · ');
}

export const GenRatioResolutionPopover: React.FC<GenRatioResolutionPopoverProps> = ({
    nodeId,
    isDark,
    dropdownType = 'ratio',
    activeDropdown,
    setActiveDropdown,
    selectedRatio,
    ratioOptions,
    onSelectRatio,
    resolutionOptions = [],
    selectedResolution,
    onSelectResolution,
    qualityOptions = [],
    selectedQuality,
    onSelectQuality,
    backgroundOptions = [],
    selectedBackground,
    onSelectBackground,
    moderationOptions = [],
    selectedModeration,
    onSelectModeration,
    summaryExtra,
    settingsSlot,
    closeOnRatioSelect = true,
    hideRatioSection = false,
    buttonVariant = 'default',
    disabled = false,
    trailingSlot,
    menuZIndex,
    className = '',
}) => {
    useUiLanguage();
    const buttonRef = useRef<HTMLButtonElement>(null);
    const open = activeDropdown?.nodeId === nodeId && activeDropdown?.type === dropdownType;

    const resolutionPillOptions = useMemo(
        () =>
            resolutionOptions.map((res) => ({
                value: res,
                label: formatResolutionTriggerLabel(res) || res,
            })),
        [resolutionOptions],
    );

    const summary = useMemo(() => {
        const qualityLabel =
            qualityOptions.find((q) => q.value === selectedQuality)?.label || selectedQuality;
        return buildGenSizeSummaryLabel({
            ratio: hideRatioSection && ratioOptions.length === 0 && !selectedRatio ? undefined : (selectedRatio || 'Auto'),
            resolution:
                resolutionOptions.length > 0
                    ? selectedResolution && resolutionOptions.includes(selectedResolution)
                        ? selectedResolution
                        : resolutionOptions[0]
                    : undefined,
            quality: qualityLabel || undefined,
            extra: summaryExtra || undefined,
        });
    }, [
        selectedRatio,
        selectedResolution,
        selectedQuality,
        resolutionOptions,
        qualityOptions,
        summaryExtra,
        hideRatioSection,
        ratioOptions.length,
    ]);

    const isBareButton = buttonVariant === 'bare';
    const btnCls = isBareButton
        ? `node-dropdown-button flex min-w-0 max-w-[7.5rem] items-center gap-1 px-1.5 py-1 rounded-md text-[11px] border-0 bg-transparent ${
            isDark
                ? 'text-white/78 hover:bg-white/8 hover:text-white'
                : 'text-zinc-700 hover:bg-black/5 hover:text-zinc-950'
        }`
        : `node-dropdown-button flex items-center gap-1.5 px-2 py-1 rounded text-[10px] border shrink-0 whitespace-nowrap ${
            isDark
                ? 'bg-transparent hover:bg-white/5 text-white border-white/30'
                : 'bg-transparent hover:bg-black/5 text-gray-900 border-gray-300'
        }`;

    const showQualitySection = resolutionPillOptions.length > 0 || qualityOptions.length > 0;
    const showBackgroundSection = backgroundOptions.length > 0 && Boolean(onSelectBackground);

    return (
        <div className={`relative shrink-0 overflow-visible flex items-center gap-0.5 ${className}`}>
            <button
                ref={buttonRef}
                type="button"
                data-gen-dropdown-type={dropdownType}
                disabled={disabled}
                onClick={(e) => {
                    if (disabled) return;
                    e.stopPropagation();
                    setActiveDropdown(open ? null : { nodeId, type: dropdownType });
                }}
                onMouseDown={(e) => e.stopPropagation()}
                className={btnCls}
                title={tUi("比例 / 分辨率 / 画质")}
            >
                <span className={isBareButton ? 'min-w-0 truncate' : undefined}>{summary}</span>
            </button>
            {trailingSlot}
            <GenNodePortalDropdownMenu
                open={open}
                anchorRef={buttonRef}
                isDark={isDark}
                align="center"
                minWidth={0}
                maxHeight={settingsSlot ? 820 : 560}
                placement="auto"
                zIndex={menuZIndex}
                className="qiaodoumayi-gen-ratio-panel qiaodoumayi-gen-size-panel !overflow-y-auto !overflow-x-hidden"
            >
                <div className="qiaodoumayi-gen-ratio-panel-content qiaodoumayi-gen-size-panel-content"
                    onKeyDown={(event) => { if (event.key === 'Escape') { event.stopPropagation(); setActiveDropdown(null); buttonRef.current?.focus(); } }}>
                    {showQualitySection && (
                        <div className="qiaodoumayi-gen-size-section mb-3">
                            {resolutionPillOptions.length > 0 && onSelectResolution && (
                                <>
                                    <div className="qiaodoumayi-gen-popover-label">{tUi("分辨率")}</div>
                                    <GenSlidingSegmentedRow
                                        isDark={isDark}
                                        options={resolutionPillOptions}
                                        selected={
                                            selectedResolution &&
                                            resolutionOptions.includes(selectedResolution)
                                                ? selectedResolution
                                                : resolutionOptions[0]
                                        }
                                        onSelect={onSelectResolution}
                                        ariaLabel={tUi("分辨率")}
                                    />
                                </>
                            )}
                            {qualityOptions.length > 0 && onSelectQuality && (
                                <div className={resolutionPillOptions.length > 0 ? 'mt-3' : ''}>
                                    <div className="qiaodoumayi-gen-popover-label">{tUi("画质")}</div>
                                    <GenSlidingSegmentedRow
                                        isDark={isDark}
                                        options={qualityOptions}
                                        selected={selectedQuality}
                                        onSelect={onSelectQuality}
                                        ariaLabel={tUi("质量")}
                                    />
                                </div>
                            )}
                        </div>
                    )}
                    {showBackgroundSection && (
                        <div className={`qiaodoumayi-gen-size-section ${!hideRatioSection ? 'mb-3' : ''}`}>
                            <div className="qiaodoumayi-gen-popover-label">{tUi("背景")}</div>
                            <GenSlidingSegmentedRow
                                isDark={isDark}
                                options={backgroundOptions}
                                selected={selectedBackground}
                                onSelect={onSelectBackground!}
                                ariaLabel={tUi("背景")}
                            />
                        </div>
                    )}
                    {moderationOptions.length > 0 && onSelectModeration && (
                        <div className="qiaodoumayi-gen-size-section mb-3">
                            <div className="qiaodoumayi-gen-popover-label">{tUi("审核")}</div>
                            <GenSlidingSegmentedRow isDark={isDark} options={moderationOptions}
                                selected={selectedModeration} onSelect={onSelectModeration} ariaLabel={tUi("审核")} />
                        </div>
                    )}
                    {!hideRatioSection ? (
                        <div className="qiaodoumayi-gen-size-section">
                            <div className="qiaodoumayi-gen-popover-label">{tUi("比例")}</div>
                            <div className="qiaodoumayi-gen-ratio-grid qiaodoumayi-gen-ratio-grid--compact">
                                <RatioLegendBar
                                    isDark={isDark}
                                    selectedRatio={selectedRatio || 'Auto'}
                                    filterRatios={ratioOptions}
                                    onSelect={(r) => {
                                        onSelectRatio(r);
                                        if (!closeOnRatioSelect) return;
                                        // 延迟关闭：允许 onSelectRatio 切到自定义尺寸等其它面板
                                        queueMicrotask(() => {
                                            setActiveDropdown((cur) =>
                                                cur?.nodeId === nodeId && cur?.type === dropdownType
                                                    ? null
                                                    : cur,
                                            );
                                        });
                                    }}
                                />
                            </div>
                        </div>
                    ) : null}
                    {settingsSlot}
                </div>
            </GenNodePortalDropdownMenu>
        </div>
    );
};
