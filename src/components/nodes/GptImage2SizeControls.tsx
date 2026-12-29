/**
 * GPT Image 2 / GPT Image 2 - Fal：比例 × 1K/2K/4K + API 范围内自定义 WxH
 * 自适应输出也展示分辨率入口；选择固定档后沿用已记住的比例。
 * 底栏 dropdown：合并为「比例图标 + 9:16 · 1K · 低」触发条 + 画质 pills / 比例网格弹层
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeftRight, Link2, Link2Off } from 'lucide-react';
import { GenRatioResolutionPopover } from '../UI/GenRatioResolutionPopover';
import { GenNodePortalDropdownMenu } from '../UI/GenNodePortalDropdownMenu';
import {
    GPT_IMAGE_2_ASPECT_RATIO_CHOICES,
    GPT_IMAGE_2_DEFAULT_MANUAL_RESOLUTION,
    GPT_IMAGE_2_RESOLUTION_CHOICES_WITH_CUSTOM,
    GPT_IMAGE_2_QUICK_CUSTOM_SIZES,
    getGptImage2OfficialSizeFromParams,
    getGptImage2ParamsFromOfficialSize,
    isGptImage2OfficialSizeUiModel,
    isGptImage2TieredChannelModel,
    isGptImageBackgroundUiModel,
    normalizeGptImage2AspectRatio,
    normalizeGptImage2Resolution,
    resolveGptImage2Background,
    computeGptImage2LinkedEdge,
    normalizeGptImage2CustomSizeString,
    parseGptImage2WxHString,
    validateGptImage2CustomSize,
    type GptImage2AspectRatio,
    type GptImage2Resolution,
} from '../../utils/gptImage2OfficialSize';
import { estimateGenImageToolbarReservedPx } from '../../utils/genImageToolbarLayout';
import { getCustomModelConfig } from '../../config/customModelTemplates';
import { getCustomMediaSizeBindings } from '../../config/customMediaProtocol';
import { getRunwareModel } from '../../config/runwareModels';
import { getRunningHubModel } from '../../config/runningHubModels';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


export type GptImage2SizeControlsVariant = 'dropdown' | 'inline';

const GPT_IMAGE_2_BACKGROUND_UI_OPTIONS = [
    { value: 'auto', label: '默认' },
    { value: 'transparent', label: '透明底' },
];

export interface GptImage2SizeControlsProps {
    variant: GptImage2SizeControlsVariant;
    nodeId: string;
    isDark: boolean;
    currentModel: string;
    settings: Record<string, unknown>;
    activeDropdown: { nodeId: string; type: string } | null;
    setActiveDropdown: React.Dispatch<React.SetStateAction<{ nodeId: string; type: string } | null>>;
    onApply: (patch: Record<string, unknown>) => void;
    onSaveModelMemory: (patch: Record<string, unknown>) => void;
    /** 高/中/低等质量档，并入合并弹层与触发条摘要 */
    qualityOptions?: { value: string; label: string }[];
    selectedQuality?: string;
    onSelectQuality?: (quality: string) => void;
    /** 智能扩图：锁定自适应比例，隐藏比例网格（仍可选画质） */
    hideAspectRatio?: boolean;
    /** 传给比例/画质触发条 */
    popoverButtonVariant?: 'default' | 'bare';
    /** 覆盖 Portal 弹层 z-index（例如全屏预览内） */
    popoverZIndex?: number;
    /** 弹层底部补充说明（如自定义接口实际发送字段预览） */
    settingsSlot?: React.ReactNode;
}

function resolutionLabel(res: GptImage2Resolution): string {
    if (res === 'auto') return 'Auto';
    if (res === 'custom') return '自定义';
    return res.toUpperCase();
}

function resolveManualResolution(current: GptImage2Resolution): GptImage2Resolution {
    if (current === 'auto') return GPT_IMAGE_2_DEFAULT_MANUAL_RESOLUTION;
    return current;
}

export function readGptImage2SizeState(settings: Record<string, unknown>, currentModel: string) {
    const rawSize = String(settings.ratio || '').trim().toLowerCase();
    const fromSize = rawSize && rawSize !== 'auto' ? getGptImage2ParamsFromOfficialSize(rawSize) : null;
    const customFromRatio = normalizeGptImage2CustomSizeString(rawSize);
    const isCustomWxH = Boolean(
        customFromRatio && !getGptImage2ParamsFromOfficialSize(customFromRatio),
    );
    const currentAspectRatio = normalizeGptImage2AspectRatio(
        String(settings.gptImage2AspectRatio || '') || fromSize?.aspectRatio || '1:1',
    );
    const isG2All = isGptImage2TieredChannelModel(currentModel);
    let currentResolution: GptImage2Resolution = isG2All
        ? normalizeGptImage2Resolution(
              String(settings.gptImage2Resolution || '') || fromSize?.resolution || '1k',
          )
        : normalizeGptImage2Resolution(
              String(settings.gptImage2Resolution || '') || fromSize?.resolution || 'auto',
          );
    if (isG2All && (currentResolution === 'auto' || currentResolution === 'custom')) {
        currentResolution = '1k';
    }
    if (isCustomWxH && !isG2All) {
        currentResolution = 'custom';
    }
    const isAutoOutput = !isG2All && currentResolution === 'auto';
    const customWxH =
        currentResolution === 'custom' || isCustomWxH
            ? String(settings.gptImage2CustomSize || customFromRatio || settings.ratio || '').trim()
            : '';
    return { currentAspectRatio, currentResolution, customWxH, isG2All, isAutoOutput };
}

function formatCustomSizeDisplay(raw: string): string {
    return raw.trim().replace(/\s*[x×]\s*/i, '×');
}

function formatCustomRatioTag(width: number, height: number): string {
    if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) return '';
    let a = Math.round(width);
    let b = Math.round(height);
    while (b !== 0) {
        const t = a % b;
        a = b;
        b = t;
    }
    const gcd = Math.max(1, a);
    const rw = Math.round(width / gcd);
    const rh = Math.round(height / gcd);
    if (rw <= 21 && rh <= 21) return `${rw}:${rh}`;
    if (width >= height) return `${Number((width / height).toFixed(2))}:1`;
    return `1:${Number((height / width).toFixed(2))}`;
}

function formatCustomMegapixels(width: number, height: number): string {
    if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) return '';
    return `${((width * height) / 1_000_000).toFixed(1)} MP`;
}

/** 底栏宽度估算：与 dropdown 变体可见按钮文案一致（合并为一条摘要） */
export function getGptImage2SizeToolbarButtonLabels(
    settings: Record<string, unknown>,
    currentModel: string,
    qualityShortLabel?: string,
): string[] {
    const { currentAspectRatio, currentResolution, customWxH, isG2All, isAutoOutput } =
        readGptImage2SizeState(settings, currentModel);
    const ratioPart = isAutoOutput
        ? '自适应'
        : currentResolution === 'custom'
          ? '自定义'
          : currentAspectRatio;
    const chunks: string[] = [ratioPart];
    if (!isAutoOutput) {
        chunks.push(resolutionLabel(currentResolution));
    }
    if (qualityShortLabel) chunks.push(qualityShortLabel);
    const labels: string[] = [chunks.join(' · ')];
    if (!isAutoOutput && !isG2All && currentResolution === 'custom' && customWxH) {
        labels.push(formatCustomSizeDisplay(customWxH));
    }
    return labels;
}

/** GPT Image 2 官方尺寸 UI：当前为「自定义」像素档（底栏多出一枚 WxH 按钮，需紧凑布局） */
export function isGptImage2CustomSizeToolbar(
    settings: Record<string, unknown>,
    currentModel: string,
): boolean {
    if (!isGptImage2OfficialSizeUiModel(currentModel)) return false;
    const { currentResolution, isG2All, isAutoOutput } = readGptImage2SizeState(settings, currentModel);
    return !isG2All && !isAutoOutput && currentResolution === 'custom';
}

export type GptImage2CustomToolbarReservedOptions = {
    settings: Record<string, unknown>;
    currentModel: string;
    showOss?: boolean;
    ossLabel?: string;
    showPlatform?: boolean;
    platformLabel?: string;
    qualityLabel?: string;
    formatLabel?: string;
    batchLabel?: string;
    showAsync?: boolean;
};

/** 自定义档：估算右侧参数区占用宽度，为模型区预留空间避免挤出节点 */
export function estimateGptImage2CustomToolbarReservedPx(
    opts: GptImage2CustomToolbarReservedOptions,
): number {
    if (!isGptImage2CustomSizeToolbar(opts.settings, opts.currentModel)) return 0;

    const labels: string[] = [];
    if (opts.showOss && opts.ossLabel) labels.push(opts.ossLabel);
    if (opts.showPlatform && opts.platformLabel) labels.push(opts.platformLabel);
    labels.push(...getGptImage2SizeToolbarButtonLabels(opts.settings, opts.currentModel));
    if (opts.qualityLabel) labels.push(opts.qualityLabel);
    if (opts.formatLabel) labels.push(opts.formatLabel);
    if (opts.batchLabel) labels.push(opts.batchLabel);
    if (opts.showAsync) labels.push('异步');

    return estimateGenImageToolbarReservedPx({
        paramLabels: labels,
        ossCheckboxPx: opts.showOss ? 18 : 0,
    });
}

function GptImage2CustomSizePanel({
    isDark,
    w,
    h,
    aspectRatioLocked,
    onToggleAspectRatioLock,
    onSwap,
    onWChange,
    onHChange,
    error,
    onQuickApply,
    onBlurApply,
    onApplyClose,
    onCloseOnly,
}: {
    isDark: boolean;
    w: string;
    h: string;
    aspectRatioLocked: boolean;
    onToggleAspectRatioLock: () => void;
    onSwap: () => void;
    onWChange: (v: string) => void;
    onHChange: (v: string) => void;
    error: string;
    onQuickApply: (width: number, height: number) => void;
    onBlurApply: (width: number, height: number) => void;
    onApplyClose: () => void;
    onCloseOnly: () => void;
}) {
    useUiLanguage();
    const parsedW = parseInt(w, 10);
    const parsedH = parseInt(h, 10);
    const hasDims = Number.isFinite(parsedW) && Number.isFinite(parsedH) && parsedW > 0 && parsedH > 0;
    const liveRatio = hasDims ? formatCustomRatioTag(parsedW, parsedH) : '';
    const liveMp = hasDims ? formatCustomMegapixels(parsedW, parsedH) : '';
    const liveValidation = hasDims ? validateGptImage2CustomSize(parsedW, parsedH) : null;
    const visibleError = error || (liveValidation && !liveValidation.valid ? liveValidation.reason || '' : '');

    const fieldShellCls = `flex min-w-0 flex-1 items-center gap-1.5 rounded-[10px] border px-2.5 h-9 transition-colors ${
        isDark
            ? 'bg-black/35 border-transparent focus-within:border-white/25'
            : 'bg-zinc-100 border-transparent focus-within:border-zinc-400/70'
    }`;
    const inputCls = `min-w-0 flex-1 bg-transparent text-[13px] font-medium tabular-nums outline-none [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none ${
        isDark ? 'text-white placeholder:text-zinc-500' : 'text-zinc-900 placeholder:text-zinc-400'
    }`;
    const iconBtnCls = (active?: boolean) =>
        `flex h-9 w-8 shrink-0 items-center justify-center rounded-[10px] transition-colors ${
            active
                ? isDark
                    ? 'bg-white/[0.14] text-white'
                    : 'bg-white text-zinc-900 shadow-sm'
                : isDark
                  ? 'bg-black/35 text-zinc-400 hover:bg-white/[0.08] hover:text-zinc-200'
                  : 'bg-zinc-100 text-zinc-500 hover:bg-zinc-200/80 hover:text-zinc-800'
        }`;

    const handleInputKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
        if (e.key === 'Escape') {
            e.stopPropagation();
            onCloseOnly();
            return;
        }
        e.stopPropagation();
        if (e.key === 'Enter') {
            e.preventDefault();
            onApplyClose();
        }
    };

    return (
        <div
            className="qiaodoumayi-gpt2-custom-panel-content w-full min-w-0 box-border space-y-2.5"
            data-gpt2-custom-panel
            onKeyDown={(e) => {
                if (e.key === 'Escape') {
                    e.stopPropagation();
                    onCloseOnly();
                }
            }}
        >
            <div className="flex items-center justify-between gap-2">
                <span className="qiaodoumayi-gen-popover-label !m-0">{tUi("自定义尺寸")}</span>
                {liveRatio ? (
                    <span
                        className={`text-[11px] font-medium tabular-nums ${
                            visibleError
                                ? 'text-red-400'
                                : isDark
                                  ? 'text-zinc-400'
                                  : 'text-zinc-500'
                        }`}
                    >
                        {liveRatio} · {liveMp}
                    </span>
                ) : null}
            </div>

            <div className="flex items-center gap-1.5">
                <label className={fieldShellCls} onMouseDown={(e) => e.stopPropagation()}>
                    <span className={`shrink-0 text-[11px] font-semibold ${isDark ? 'text-zinc-500' : 'text-zinc-400'}`}>
                        W
                    </span>
                    <input
                        type="number"
                        aria-label={tUi("宽度")}
                        min={16}
                        max={3840}
                        step={16}
                        value={w}
                        onChange={(e) => onWChange(e.target.value)}
                        onBlur={() => {
                            if (hasDims) onBlurApply(parsedW, parsedH);
                        }}
                        onKeyDown={handleInputKeyDown}
                        onMouseDown={(e) => e.stopPropagation()}
                        className={inputCls}
                    />
                </label>

                <button
                    type="button"
                    onClick={(e) => {
                        e.stopPropagation();
                        onToggleAspectRatioLock();
                    }}
                    aria-pressed={aspectRatioLocked}
                    aria-label={aspectRatioLocked ? tUi("解锁长宽比") : tUi("锁定长宽比")}
                    title={aspectRatioLocked ? tUi("解锁长宽比") : tUi("锁定长宽比")}
                    className={iconBtnCls(aspectRatioLocked)}
                    onMouseDown={(e) => e.stopPropagation()}
                >
                    {aspectRatioLocked ? <Link2 size={14} strokeWidth={1.9} /> : <Link2Off size={14} strokeWidth={1.9} />}
                </button>

                <label className={fieldShellCls} onMouseDown={(e) => e.stopPropagation()}>
                    <span className={`shrink-0 text-[11px] font-semibold ${isDark ? 'text-zinc-500' : 'text-zinc-400'}`}>
                        H
                    </span>
                    <input
                        type="number"
                        aria-label={tUi("高度")}
                        min={16}
                        max={3840}
                        step={16}
                        value={h}
                        onChange={(e) => onHChange(e.target.value)}
                        onBlur={() => {
                            if (hasDims) onBlurApply(parsedW, parsedH);
                        }}
                        onKeyDown={handleInputKeyDown}
                        onMouseDown={(e) => e.stopPropagation()}
                        className={inputCls}
                    />
                </label>

                <button
                    type="button"
                    onClick={(e) => {
                        e.stopPropagation();
                        onSwap();
                    }}
                    aria-label={tUi("互换宽高")}
                    title={tUi("互换宽高")}
                    className={iconBtnCls(false)}
                    onMouseDown={(e) => e.stopPropagation()}
                >
                    <ArrowLeftRight size={14} strokeWidth={1.85} />
                </button>
            </div>

            {visibleError ? (
                <p role="alert" className="text-[11px] leading-tight text-red-400 px-0.5">
                    {tUi(visibleError)}
                </p>
            ) : null}

            <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                    <span className="qiaodoumayi-gen-popover-label !m-0">{tUi("常用尺寸")}</span>
                    <span className={`text-[10px] tabular-nums ${isDark ? 'text-zinc-500' : 'text-zinc-400'}`}>
                        {tUi("长边≤3840 · 16 倍数 · ≤3:1")}
                    </span>
                </div>
                <div
                    className={`qiaodoumayi-gpt2-custom-presets grid grid-cols-2 gap-1 rounded-[12px] p-1 ${
                        isDark ? 'bg-black/35' : 'bg-zinc-100'
                    }`}
                >
                    {GPT_IMAGE_2_QUICK_CUSTOM_SIZES.map((sz) => {
                        const [sw, sh] = sz.split('x').map((n) => parseInt(n, 10));
                        const active = parsedW === sw && parsedH === sh;
                        const display = sz.replace('x', '×');
                        const ratioTag = formatCustomRatioTag(sw, sh);
                        return (
                            <button
                                key={sz}
                                type="button"
                                aria-pressed={active}
                                data-custom-preset-active={active ? 'true' : undefined}
                                onClick={(e) => {
                                    e.stopPropagation();
                                    onQuickApply(sw, sh);
                                }}
                                title={`${display} (${ratioTag})`}
                                onMouseDown={(e) => e.stopPropagation()}
                                className={`flex h-8 min-w-0 items-center justify-between gap-1 rounded-[8px] px-2.5 text-[11.5px] font-medium tabular-nums transition-colors ${
                                    active
                                        ? isDark
                                            ? 'bg-white/[0.12] text-white'
                                            : 'bg-white text-zinc-900 shadow-sm'
                                        : isDark
                                          ? 'bg-transparent text-zinc-300 hover:bg-white/[0.06] hover:text-white'
                                          : 'bg-transparent text-zinc-700 hover:bg-black/[0.04] hover:text-zinc-950'
                                }`}
                            >
                                <span className="truncate">{display}</span>
                                <span
                                    className={`shrink-0 text-[10px] font-normal ${
                                        active ? 'opacity-75' : isDark ? 'text-zinc-500' : 'text-zinc-400'
                                    }`}
                                >
                                    {ratioTag}
                                </span>
                            </button>
                        );
                    })}
                </div>
            </div>

            <button
                type="button"
                onClick={(e) => {
                    e.stopPropagation();
                    onApplyClose();
                }}
                disabled={Boolean(liveValidation && !liveValidation.valid)}
                onMouseDown={(e) => e.stopPropagation()}
                className={`h-8 w-full rounded-[10px] text-[12px] font-medium transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${
                    isDark
                        ? 'bg-white/[0.12] text-white hover:bg-white/[0.18]'
                        : 'bg-zinc-900 text-white hover:bg-zinc-800'
                }`}
            >
                {tUi("应用")}
            </button>
        </div>
    );
}

export const GptImage2SizeControls: React.FC<GptImage2SizeControlsProps> = ({
    variant,
    nodeId,
    isDark,
    currentModel,
    settings,
    activeDropdown,
    setActiveDropdown,
    onApply,
    onSaveModelMemory,
    qualityOptions,
    selectedQuality,
    onSelectQuality,
    hideAspectRatio = false,
    popoverButtonVariant = 'default',
    popoverZIndex,
    settingsSlot,
}) => {
    useUiLanguage();
    const { currentAspectRatio, currentResolution, customWxH, isG2All, isAutoOutput } = useMemo(
        () => readGptImage2SizeState(settings, currentModel),
        [settings, currentModel],
    );
    const customModelConfig = getCustomModelConfig(currentModel);
    const mappedProtocol =
        customModelConfig?.customProtocol && !customModelConfig.localComfy && !getRunwareModel(currentModel) && !getRunningHubModel(currentModel)
            ? customModelConfig.customProtocol
            : undefined;
    const mappedSizeBindings = mappedProtocol ? getCustomMediaSizeBindings(mappedProtocol) : null;
    const effectiveHideAspectRatio = hideAspectRatio || Boolean(mappedSizeBindings && !mappedSizeBindings.hasRatio && !mappedSizeBindings.hasSize);
    const hideMappedResolution = Boolean(mappedSizeBindings && !mappedSizeBindings.hasResolution && !mappedSizeBindings.hasSize);
    const supportsTransparentBackground =
        (currentModel === 'codex-image' || isGptImageBackgroundUiModel(currentModel)) &&
        (!mappedProtocol || JSON.stringify(mappedProtocol.body).includes('"$background"'));
    const isCodexImage = currentModel === 'codex-image';
    const selectedBackground = resolveGptImage2Background(
        String(settings.gptImageBackground || 'auto'),
    );

    const customPanelOpen =
        activeDropdown?.nodeId === nodeId && activeDropdown.type === 'gpt2_custom';
    const [draftW, setDraftW] = useState('1024');
    const [draftH, setDraftH] = useState('1024');
    const [customSizeError, setCustomSizeError] = useState('');
    const [aspectRatioLocked, setAspectRatioLocked] = useState(true);
    const customBtnRef = useRef<HTMLButtonElement>(null);
    const lockAspectRatioRef = useRef(1);

    const syncLockRatioFromValues = (widthStr: string, heightStr: string) => {
        const pw = parseInt(widthStr, 10);
        const ph = parseInt(heightStr, 10);
        if (Number.isFinite(pw) && pw > 0 && Number.isFinite(ph) && ph > 0) {
            lockAspectRatioRef.current = pw / ph;
        }
    };

    const handleDraftWChange = (value: string) => {
        setDraftW(value);
        setCustomSizeError('');
        if (!aspectRatioLocked) return;
        const pw = parseInt(value, 10);
        if (!Number.isFinite(pw) || pw <= 0) return;
        const linkedH = computeGptImage2LinkedEdge(pw, lockAspectRatioRef.current, 'height');
        setDraftH(String(linkedH));
    };

    const handleDraftHChange = (value: string) => {
        setDraftH(value);
        setCustomSizeError('');
        if (!aspectRatioLocked) return;
        const ph = parseInt(value, 10);
        if (!Number.isFinite(ph) || ph <= 0) return;
        const linkedW = computeGptImage2LinkedEdge(ph, lockAspectRatioRef.current, 'width');
        setDraftW(String(linkedW));
    };

    const handleSwapCustomSize = () => {
        const nextW = draftH;
        const nextH = draftW;
        setDraftW(nextW);
        setDraftH(nextH);
        setCustomSizeError('');
        syncLockRatioFromValues(nextW, nextH);
        const pw = parseInt(nextW, 10);
        const ph = parseInt(nextH, 10);
        if (Number.isFinite(pw) && Number.isFinite(ph)) {
            applyCustomDraftKeepOpen(pw, ph);
        }
    };

    const handleToggleAspectRatioLock = () => {
        if (!aspectRatioLocked) {
            syncLockRatioFromValues(draftW, draftH);
        }
        setAspectRatioLocked((locked) => !locked);
    };

    useEffect(() => {
        if (currentResolution !== 'custom' || customPanelOpen) return;
        const p = parseGptImage2WxHString(customWxH || '1024x1024');
        setDraftW(String(p?.width ?? 1024));
        setDraftH(String(p?.height ?? 1024));
        setCustomSizeError('');
    }, [currentResolution, customWxH, customPanelOpen]);

    useEffect(() => {
        if (!customPanelOpen) return;
        const p = parseGptImage2WxHString(customWxH || '1024x1024');
        const nextW = String(p?.width ?? 1024);
        const nextH = String(p?.height ?? 1024);
        setDraftW(nextW);
        setDraftH(nextH);
        syncLockRatioFromValues(nextW, nextH);
        setCustomSizeError('');
    }, [customPanelOpen, customWxH]);

    const applyParams = (ar: GptImage2AspectRatio, res: GptImage2Resolution, customSize?: string) => {
        const clearPreviewSizePatch = {
            previewActualSize: undefined,
            previewSize: undefined,
            imageSize: undefined,
        };
        if (res === 'custom') {
            const wxh =
                normalizeGptImage2CustomSizeString(customSize || String(settings.gptImage2CustomSize || settings.ratio || '')) ||
                customSize ||
                String(settings.gptImage2CustomSize || settings.ratio || '1024x1024');
            onApply({
                ...clearPreviewSizePatch,
                gptImage2AspectRatio: ar,
                gptImage2Resolution: 'custom',
                gptImage2CustomSize: wxh,
                ratio: wxh,
            });
            onSaveModelMemory({
                gptImage2AspectRatio: ar,
                gptImage2Resolution: 'custom',
                gptImage2CustomSize: wxh,
                aspectRatio: wxh,
            });
            return;
        }
        const ratioVal =
            res === 'auto'
                ? 'auto'
                : isG2All && (res === '2k' || res === '4k')
                  ? ar
                  : getGptImage2OfficialSizeFromParams(ar, res) || 'auto';
        onApply({
            ...clearPreviewSizePatch,
            gptImage2AspectRatio: ar,
            gptImage2Resolution: res,
            ratio: ratioVal,
            gptImage2CustomSize: undefined,
        });
        onSaveModelMemory({
            gptImage2AspectRatio: ar,
            gptImage2Resolution: res,
            aspectRatio: ratioVal,
        });
    };

    const applyCustomDraft = (width: number, height: number, closePanel = true) => {
        if (!Number.isFinite(width) || !Number.isFinite(height)) {
            setCustomSizeError('请输入有效宽高像素');
            return;
        }
        const v = validateGptImage2CustomSize(width, height);
        if (!v.valid || !v.normalized) {
            setCustomSizeError(v.reason || '尺寸无效');
            return;
        }
        setCustomSizeError('');
        applyParams(currentAspectRatio, 'custom', v.normalized);
        if (closePanel) setActiveDropdown(null);
    };

    const applyCustomDraftKeepOpen = (width: number, height: number) => {
        applyCustomDraft(width, height, false);
    };

    const applyAutoOutput = () => {
        applyParams(currentAspectRatio, 'auto');
    };

    useEffect(() => {
        if (!hideAspectRatio) return;
        if (currentResolution === 'auto') return;
        applyParams(currentAspectRatio, 'auto');
        // eslint-disable-next-line react-hooks/exhaustive-deps -- 仅在扩图锁定自适应时纠正到 Auto 输出
    }, [hideAspectRatio, currentModel]);

    const applyAspectRatio = (ar: GptImage2AspectRatio) => {
        applyParams(ar, resolveManualResolution(currentResolution));
    };

    const applyBackground = (background: string) => {
        const normalized = resolveGptImage2Background(background);
        const patch = {
            gptImageBackground: normalized,
            // 官方透明底仅支持 PNG / WebP；画布统一固定为 PNG。
            gptImageOutputFormat: 'png',
        };
        onApply(patch);
        onSaveModelMemory(patch);
    };

    const custom = getCustomModelConfig(currentModel);
    const mappedConfig = custom;
    const resChoicesBase = isG2All
        ? (['1k', '2k', '4k'] as const)
        : GPT_IMAGE_2_RESOLUTION_CHOICES_WITH_CUSTOM;
    const resChoices = mappedConfig?.resolutions?.length ? resChoicesBase.filter((value) => mappedConfig.resolutions!.some((option) => option.toLowerCase() === value)) : resChoicesBase;

    const btnCls = `node-dropdown-button flex items-center gap-0.5 px-1.5 sm:px-2 py-1 rounded text-[10px] border whitespace-nowrap ${
        isDark
            ? 'bg-transparent hover:bg-white/5 text-white border-white/30'
            : 'bg-transparent hover:bg-black/5 text-gray-900 border-gray-300'
    }`;
    /** 与其它绘画模型一致：RatioLegendBar 网格（含 AUTO→自适应；非 -All 含自定义） */
    const aspectRatioFilterOptions = useMemo(
        () => [
            ...(!isG2All ? (['Auto'] as const) : []),
            ...GPT_IMAGE_2_ASPECT_RATIO_CHOICES,
            ...(!isG2All ? (['自定义'] as const) : []),
          ].filter((value) => {
              if (value === 'Auto') return !mappedConfig?.resolutions?.length || mappedConfig.resolutions.some((r) => r.toLowerCase() === 'auto');
              if (value === '自定义') return !mappedConfig?.resolutions?.length || mappedConfig.resolutions.some((r) => r.toLowerCase() === 'custom');
              return !mappedConfig?.ratios?.length || mappedConfig.ratios.includes(value);
          }),
        [isG2All, mappedConfig],
    );
    const resolutionOptionKeys = useMemo(
        () => resChoices.map((r) => String(r)),
        [resChoices],
    );

    if (variant === 'inline') {
        return (
            <>
                <span className={`text-[10px] shrink-0 ${isDark ? 'text-zinc-500' : 'text-zinc-500'}`}>{tUi("比例")}</span>
                <div className="flex gap-0.5 flex-wrap">
                    {aspectRatioFilterOptions.includes('Auto') && (
                        <button
                            type="button"
                            onClick={applyAutoOutput}
                            className={`px-2 py-0.5 rounded text-[10px] border ${
                                isAutoOutput
                                    ? isDark
                                        ? 'border-zinc-500 text-zinc-300'
                                        : 'bg-blue-100 text-blue-700 border-transparent'
                                    : isDark
                                      ? 'border-transparent hover:bg-zinc-700'
                                      : 'border-transparent hover:bg-zinc-100'
                            }`}
                        >
                            Auto
                        </button>
                    )}
                    {GPT_IMAGE_2_ASPECT_RATIO_CHOICES.filter(ar => aspectRatioFilterOptions.includes(ar)).map((ar) => (
                        <button
                            key={ar}
                            type="button"
                            onClick={() => applyAspectRatio(ar)}
                            className={`px-2 py-0.5 rounded text-[10px] border ${
                                !isAutoOutput && currentAspectRatio === ar
                                    ? isDark
                                        ? 'border-zinc-500 text-zinc-300'
                                        : 'bg-blue-100 text-blue-700 border-transparent'
                                    : isDark
                                      ? 'border-transparent hover:bg-zinc-700'
                                      : 'border-transparent hover:bg-zinc-100'
                            }`}
                        >
                            {ar}
                        </button>
                    ))}
                </div>
                {!hideAspectRatio && !isCodexImage && (
                    <>
                        <span className={`text-[10px] shrink-0 ${isDark ? 'text-zinc-500' : 'text-zinc-500'}`}>{tUi("分辨率")}</span>
                        {isG2All ? (
                            <div className="flex gap-0.5 flex-wrap items-center">
                                {resChoices.map((res) => (
                                    <button
                                        key={res}
                                        type="button"
                                        onClick={() => applyParams(currentAspectRatio, res)}
                                        className={`px-2 py-0.5 rounded text-[10px] border ${
                                            currentResolution === res
                                                ? isDark
                                                    ? 'border-zinc-500 text-zinc-300'
                                                    : 'bg-blue-100 text-blue-700 border-transparent'
                                                : isDark
                                                  ? 'border-transparent hover:bg-zinc-700'
                                                  : 'border-transparent hover:bg-zinc-100'
                                        }`}
                                    >
                                        {resolutionLabel(res)}
                                    </button>
                                ))}
                            </div>
                        ) : (
                            <div className="flex gap-0.5 flex-wrap items-center">
                                {resChoices.map((res) => (
                                    <button
                                        key={res}
                                        type="button"
                                        onClick={() => {
                                            if (res === 'custom') {
                                                applyParams(currentAspectRatio, 'custom', customWxH || '1024x1024');
                                            } else {
                                                applyParams(currentAspectRatio, res);
                                            }
                                        }}
                                        className={`px-2 py-0.5 rounded text-[10px] border ${
                                            currentResolution === res
                                                ? isDark
                                                    ? 'border-zinc-500 text-zinc-300'
                                                    : 'bg-blue-100 text-blue-700 border-transparent'
                                                : isDark
                                                  ? 'border-transparent hover:bg-zinc-700'
                                                  : 'border-transparent hover:bg-zinc-100'
                                        }`}
                                    >
                                        {resolutionLabel(res)}
                                    </button>
                                ))}
                                {currentResolution === 'custom' && customWxH ? (
                                    <span className={`text-[10px] ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
                                        {customWxH.replace('x', '×')}
                                    </span>
                                ) : null}
                            </div>
                        )}
                    </>
                )}
            </>
        );
    }

    const customDisplay = customWxH ? formatCustomSizeDisplay(customWxH) : '尺寸';
    const selectedRatioForUi = hideAspectRatio
        ? 'Auto'
        : isAutoOutput
          ? 'Auto'
          : currentResolution === 'custom'
            ? '自定义'
            : currentAspectRatio;

    const customTrailing =
        !hideAspectRatio && !isAutoOutput && !isG2All && currentResolution === 'custom' ? (
            <div className="relative shrink-0 overflow-visible" data-gen-dropdown-type="gpt2_custom">
                <button
                    ref={customBtnRef}
                    type="button"
                    data-gen-dropdown-type="gpt2_custom"
                    onClick={(e) => {
                        e.stopPropagation();
                        setActiveDropdown(
                            activeDropdown?.type === 'gpt2_custom' && activeDropdown.nodeId === nodeId
                                ? null
                                : { nodeId, type: 'gpt2_custom' },
                        );
                    }}
                    onMouseDown={(e) => e.stopPropagation()}
                    className={`${btnCls} tabular-nums shrink-0`}
                    title={customWxH ? `${formatCustomSizeDisplay(customWxH)} · ${tUi("点击修改自定义尺寸")}` : tUi("自定义像素")}
                >
                    {customDisplay}
                </button>
                <GenNodePortalDropdownMenu
                    open={customPanelOpen}
                    anchorRef={customBtnRef}
                    isDark={isDark}
                    align="center"
                    minWidth={0}
                    maxHeight={420}
                    placement="above"
                    zIndex={popoverZIndex}
                    className="qiaodoumayi-gen-ratio-panel qiaodoumayi-gen-size-panel qiaodoumayi-gpt2-custom-panel"
                >
                    <GptImage2CustomSizePanel
                        isDark={isDark}
                        w={draftW}
                        h={draftH}
                        aspectRatioLocked={aspectRatioLocked}
                        onToggleAspectRatioLock={handleToggleAspectRatioLock}
                        onSwap={handleSwapCustomSize}
                        onWChange={handleDraftWChange}
                        onHChange={handleDraftHChange}
                        error={customSizeError}
                        onQuickApply={(sw, sh) => {
                            setDraftW(String(sw));
                            setDraftH(String(sh));
                            syncLockRatioFromValues(String(sw), String(sh));
                            applyCustomDraft(sw, sh);
                        }}
                        onBlurApply={applyCustomDraftKeepOpen}
                        onApplyClose={() => {
                            applyCustomDraft(parseInt(draftW, 10), parseInt(draftH, 10), true);
                        }}
                        onCloseOnly={() => {
                            setActiveDropdown(null);
                            customBtnRef.current?.focus();
                        }}
                    />
                </GenNodePortalDropdownMenu>
            </div>
        ) : null;

    return (
        <GenRatioResolutionPopover
            nodeId={nodeId}
            isDark={isDark}
            dropdownType="gpt2_ar"
            activeDropdown={activeDropdown}
            setActiveDropdown={setActiveDropdown}
            selectedRatio={selectedRatioForUi}
            ratioOptions={effectiveHideAspectRatio ? ['Auto'] : aspectRatioFilterOptions}
            onSelectRatio={(r) => {
                if (effectiveHideAspectRatio) {
                    applyAutoOutput();
                    return;
                }
                if (r === 'Auto') {
                    applyAutoOutput();
                    return;
                }
                if (r === '自定义') {
                    applyParams(currentAspectRatio, 'custom', customWxH || '1024x1024');
                    setActiveDropdown({ nodeId, type: 'gpt2_custom' });
                    return;
                }
                applyAspectRatio(normalizeGptImage2AspectRatio(r));
            }}
            resolutionOptions={effectiveHideAspectRatio && hideMappedResolution ? [] : hideAspectRatio || isCodexImage || hideMappedResolution ? [] : resolutionOptionKeys}
            selectedResolution={
                hideAspectRatio || isCodexImage || hideMappedResolution ? undefined : currentResolution
            }
            onSelectResolution={(res) => {
                if (hideAspectRatio || isCodexImage || hideMappedResolution) return;
                if (res === 'custom') {
                    applyParams(currentAspectRatio, 'custom', customWxH || '1024x1024');
                    setActiveDropdown({ nodeId, type: 'gpt2_custom' });
                    return;
                }
                applyParams(currentAspectRatio, normalizeGptImage2Resolution(res));
            }}
            qualityOptions={qualityOptions}
            selectedQuality={selectedQuality}
            onSelectQuality={onSelectQuality}
            backgroundOptions={
                supportsTransparentBackground ? GPT_IMAGE_2_BACKGROUND_UI_OPTIONS : undefined
            }
            selectedBackground={supportsTransparentBackground ? selectedBackground : undefined}
            onSelectBackground={supportsTransparentBackground ? applyBackground : undefined}
            summaryExtra={
                supportsTransparentBackground && selectedBackground === 'transparent'
                    ? '透明底'
                    : undefined
            }
            closeOnRatioSelect
            hideRatioSection={effectiveHideAspectRatio}
            buttonVariant={popoverButtonVariant}
            menuZIndex={popoverZIndex}
            trailingSlot={customTrailing}
            settingsSlot={settingsSlot}
        />
    );
};
