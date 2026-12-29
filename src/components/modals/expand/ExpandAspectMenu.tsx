import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
    EXPAND_ASPECT_PRESETS,
    getExpandPresetLabel,
    type ExpandAspectPreset,
} from './expandGeometry';
import {
    GenRatioShapeTriggerIcon,
    buildGenSizeSummaryLabel,
} from '../../UI/GenRatioResolutionPopover';
import { GenNodePortalDropdownMenu } from '../../UI/GenNodePortalDropdownMenu';
import { RatioLegendBar } from '../../UI/RatioLegendBar';
import { tUi, useUiLanguage } from '../../../i18n/uiLanguage';


interface ExpandAspectMenuProps {
    value: ExpandAspectPreset;
    open: boolean;
    isDark: boolean;
    /** 当前扩图画布像素宽（自定义宽高） */
    customWidth?: number;
    /** 当前扩图画布像素高（自定义宽高） */
    customHeight?: number;
    /** 自定义宽高可调范围（默认原图像素 ~ 5×） */
    customSizeBounds?: { minW: number; maxW: number; minH: number; maxH: number };
    onToggle: () => void;
    onSelect: (value: ExpandAspectPreset) => void;
    /** 应用自定义宽高（对齐 Image2 自定义 WxH） */
    onCustomSizeChange?: (width: number, height: number) => void;
}

const EXPAND_FRAME_RATIO_OPTIONS = [
    '原图比例',
    ...EXPAND_ASPECT_PRESETS.filter((item) => item.value !== 'original').map((item) => item.value),
    '自定义',
] as const;

function presetToLegendKey(preset: ExpandAspectPreset): string {
    if (preset === 'original') return '原图比例';
    if (preset === 'custom') return '自定义';
    return preset;
}

function legendKeyToPreset(key: string): ExpandAspectPreset {
    if (key === '原图比例' || key === 'Auto' || key === 'original') return 'original';
    if (key === '自定义' || key === 'custom') return 'custom';
    return key as ExpandAspectPreset;
}

function presetTriggerRatio(preset: ExpandAspectPreset): string {
    if (preset === 'original') return 'Auto';
    if (preset === 'custom') return '自定义';
    return preset;
}

export const ExpandAspectMenu: React.FC<ExpandAspectMenuProps> = ({
    value,
    open,
    isDark,
    customWidth,
    customHeight,
    customSizeBounds,
    onToggle,
    onSelect,
    onCustomSizeChange,
}) => {
    useUiLanguage();
    const buttonRef = useRef<HTMLButtonElement>(null);
    const [draftW, setDraftW] = useState('');
    const [draftH, setDraftH] = useState('');

    useEffect(() => {
        if (!open) return;
        if (typeof customWidth === 'number' && customWidth > 0) setDraftW(String(Math.round(customWidth)));
        if (typeof customHeight === 'number' && customHeight > 0) setDraftH(String(Math.round(customHeight)));
    }, [open, customWidth, customHeight]);

    const applyDraftSize = () => {
        const w = parseInt(draftW, 10);
        const h = parseInt(draftH, 10);
        if (!Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) return;
        const minW = customSizeBounds?.minW ?? 1;
        const maxW = customSizeBounds?.maxW ?? Number.MAX_SAFE_INTEGER;
        const minH = customSizeBounds?.minH ?? 1;
        const maxH = customSizeBounds?.maxH ?? Number.MAX_SAFE_INTEGER;
        const nextW = Math.max(minW, Math.min(maxW, Math.round(w)));
        const nextH = Math.max(minH, Math.min(maxH, Math.round(h)));
        setDraftW(String(nextW));
        setDraftH(String(nextH));
        onCustomSizeChange?.(nextW, nextH);
    };

    const triggerSummary = useMemo(() => {
        if (value === 'custom' && customWidth && customHeight) {
            return buildGenSizeSummaryLabel({
                ratio: '自定义',
                resolution: `${Math.round(customWidth)}×${Math.round(customHeight)}`,
            });
        }
        if (value === 'original') return '原图比例';
        if (value === 'custom') return '自定义';
        return getExpandPresetLabel(value);
    }, [value, customWidth, customHeight]);

    const inputCls = `w-[3.4rem] shrink-0 rounded-md border px-1 py-1 text-center text-[10px] tabular-nums outline-none [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none ${
        isDark ? 'border-zinc-600 bg-[#1f1f1f] text-zinc-200' : 'border-zinc-300 bg-white text-zinc-800'
    }`;

    /** 对齐绘画底栏 / 图二：描边胶囊触发条 */
    const btnCls = `node-dropdown-button flex items-center gap-1.5 h-7 px-2.5 rounded-[9px] text-[11px] font-medium border shrink-0 whitespace-nowrap transition-colors ${
        open
            ? isDark
                ? 'bg-white/12 text-white border-white/45'
                : 'bg-black/10 text-zinc-950 border-zinc-400'
            : isDark
              ? 'bg-transparent text-white border-white/30 hover:bg-white/5 hover:border-white/45'
              : 'bg-transparent text-gray-900 border-gray-300 hover:bg-black/5'
    }`;

    return (
        <div className="relative shrink-0 overflow-visible" data-expand-aspect-menu>
            <button
                ref={buttonRef}
                type="button"
                aria-label={tUi("宽高比")}
                aria-expanded={open}
                data-gen-dropdown-type="expand_frame"
                onClick={(event) => {
                    event.stopPropagation();
                    onToggle();
                }}
                onMouseDown={(event) => event.stopPropagation()}
                className={btnCls}
                title={tUi("扩图外框比例")}
            >
                <GenRatioShapeTriggerIcon ratio={presetTriggerRatio(value)} isDark={isDark} />
                <span className="tabular-nums">{triggerSummary}</span>
            </button>

            <GenNodePortalDropdownMenu
                open={open}
                anchorRef={buttonRef}
                isDark={isDark}
                align="center"
                minWidth={342}
                menuWidth={342}
                maxHeight={420}
                placement="auto"
                className="qiaodoumayi-gen-ratio-panel qiaodoumayi-gen-size-panel !overflow-visible"
            >
                <div
                    className="qiaodoumayi-gen-ratio-panel-content qiaodoumayi-gen-size-panel-content"
                    onMouseDown={(event) => event.stopPropagation()}
                >
                    <div className="qiaodoumayi-gen-size-section">
                        <div className="qiaodoumayi-gen-popover-label">{tUi("比例")}</div>
                        <div className="qiaodoumayi-gen-ratio-grid">
                            <RatioLegendBar
                                isDark={isDark}
                                selectedRatio={presetToLegendKey(value)}
                                filterRatios={[...EXPAND_FRAME_RATIO_OPTIONS]}
                                onSelect={(key) => onSelect(legendKeyToPreset(key))}
                            />
                        </div>
                    </div>

                    {value === 'custom' && onCustomSizeChange ? (
                        <div className="qiaodoumayi-gen-size-section mt-3">
                            <div className="qiaodoumayi-gen-popover-label">{tUi("自定义宽高")}</div>
                            <div className="flex items-center justify-center gap-1 px-1 py-0.5">
                                <input
                                    type="number"
                                    value={draftW}
                                    min={customSizeBounds?.minW}
                                    max={customSizeBounds?.maxW}
                                    onChange={(e) => setDraftW(e.target.value)}
                                    onBlur={applyDraftSize}
                                    onKeyDown={(e) => {
                                        if (e.key === 'Enter') {
                                            e.preventDefault();
                                            applyDraftSize();
                                        }
                                    }}
                                    className={inputCls}
                                    aria-label={tUi("自定义宽度")}
                                    onMouseDown={(e) => e.stopPropagation()}
                                />
                                <span className={`text-[10px] ${isDark ? 'text-zinc-500' : 'text-zinc-400'}`}>×</span>
                                <input
                                    type="number"
                                    value={draftH}
                                    min={customSizeBounds?.minH}
                                    max={customSizeBounds?.maxH}
                                    onChange={(e) => setDraftH(e.target.value)}
                                    onBlur={applyDraftSize}
                                    onKeyDown={(e) => {
                                        if (e.key === 'Enter') {
                                            e.preventDefault();
                                            applyDraftSize();
                                        }
                                    }}
                                    className={inputCls}
                                    aria-label={tUi("自定义高度")}
                                    onMouseDown={(e) => e.stopPropagation()}
                                />
                            </div>
                        </div>
                    ) : null}
                </div>
            </GenNodePortalDropdownMenu>
        </div>
    );
};
