import React from 'react';
import { Download } from 'lucide-react';
import { tUi, useUiLanguage } from '../../../i18n/uiLanguage';
import { GenSlidingSegmentedRow } from '../../UI/SlidingSegmentedRow';
import {
    NANO_BANANA_3_FAL_BACKGROUNDS,
    NANO_BANANA_3_FAL_FORMAT_LABELS,
    NANO_BANANA_3_FAL_THINKING_LEVELS,
    resolveNanoBanana3FalBackground,
    resolveNanoBanana3FalThinkingLevel,
    type NanoBanana3FalBackground,
    type NanoBanana3FalThinkingLevel,
} from '../../../utils/nanoBanana3Fal';
import {
    FAL_SAFETY_TOLERANCE_LABELS,
    FAL_SAFETY_TOLERANCE_OPTIONS,
    resolveFalEnableWebSearch,
    resolveFalSafetyTolerance,
} from '../../../utils/falNanoBananaCommon';
import { downloadNb3SvgFile } from '../../../utils/nanoBanana3SvgDownload';
import type { ModelSettings } from '../../../utils/modelSettingsMemory';

const THINKING_SHORT_LABELS: Record<NanoBanana3FalThinkingLevel, string> = {
    minimal: '快',
    medium: '中',
    high: '深',
};

const THINKING_SUMMARY_LABELS: Record<NanoBanana3FalThinkingLevel, string> = {
    minimal: '快思',
    medium: '',
    high: '深思',
};

const BACKGROUND_SHORT_LABELS: Record<NanoBanana3FalBackground, string> = {
    auto: '自动',
    transparent: '透明',
    opaque: '不透明',
};

const BACKGROUND_SUMMARY_LABELS: Record<NanoBanana3FalBackground, string> = {
    auto: '',
    transparent: '透明底',
    opaque: '不透明',
};

const FORMAT_OPTIONS = ['png', 'jpeg', 'webp'] as const;

export function buildNb3BackgroundPatch(
    nextBackground: string,
    currentFormat: string,
): { patch: Record<string, unknown>; memoryPatch?: Partial<ModelSettings> } {
    if (nextBackground === 'transparent' && currentFormat !== 'png') {
        return {
            patch: { nb3Background: nextBackground, gptImageOutputFormat: 'png' },
            memoryPatch: { gptImageOutputFormat: 'png' },
        };
    }
    return { patch: { nb3Background: nextBackground } };
}

export function buildNb3OutputFormatPatch(
    nextFormat: string,
    currentBackground: NanoBanana3FalBackground,
): { patch: Record<string, unknown>; memoryPatch: Partial<ModelSettings> } {
    if (nextFormat !== 'png' && currentBackground === 'transparent') {
        return {
            patch: { gptImageOutputFormat: nextFormat, nb3Background: 'auto' },
            memoryPatch: { gptImageOutputFormat: nextFormat },
        };
    }
    return {
        patch: { gptImageOutputFormat: nextFormat },
        memoryPatch: { gptImageOutputFormat: nextFormat },
    };
}

/** 仅展示非默认的关键参数，最多保留 2 项 + 计数，避免底栏触发条过长 */
export function formatNanoBanana3FalSummary(settings: Record<string, unknown>): string | undefined {
    const parts: string[] = [];
    if (Boolean(settings.nb3SvgLayering)) {
        parts.push('SVG');
    }
    const bg = resolveNanoBanana3FalBackground(settings.nb3Background);
    if (BACKGROUND_SUMMARY_LABELS[bg]) {
        parts.push(tUi(BACKGROUND_SUMMARY_LABELS[bg]));
    }
    const thinking = resolveNanoBanana3FalThinkingLevel(settings.nb3ThinkingLevel);
    if (THINKING_SUMMARY_LABELS[thinking]) {
        parts.push(tUi(THINKING_SUMMARY_LABELS[thinking]));
    }
    if (resolveFalEnableWebSearch(settings.falEnableWebSearch)) {
        parts.push(tUi('联网'));
    }
    const fmt = String(settings.gptImageOutputFormat || 'png').trim().toLowerCase();
    if (fmt && fmt !== 'png') {
        parts.push(NANO_BANANA_3_FAL_FORMAT_LABELS[fmt] || fmt.toUpperCase());
    }
    const safety = resolveFalSafetyTolerance(settings.falSafetyTolerance);
    if (safety !== '4') {
        parts.push(`${tUi('审')}${tUi(FAL_SAFETY_TOLERANCE_LABELS[safety])}`);
    }
    if (parts.length === 0) return undefined;
    if (parts.length <= 2) return parts.join(' · ');
    return `${parts.slice(0, 2).join(' · ')} +${parts.length - 2}`;
}

export type NanoBanana3FalSettingsProps = {
    settings: Record<string, unknown>;
    isDark: boolean;
    onUpdateSettings: (patch: Record<string, unknown>, memoryPatch?: Partial<ModelSettings>) => void;
};

export const NanoBanana3FalSettings: React.FC<NanoBanana3FalSettingsProps> = ({
    settings,
    isDark,
    onUpdateSettings,
}) => {
    useUiLanguage();
    const thinking = resolveNanoBanana3FalThinkingLevel(settings.nb3ThinkingLevel);
    const background = resolveNanoBanana3FalBackground(settings.nb3Background);
    const outputFormatRaw = String(settings.gptImageOutputFormat || 'png').trim().toLowerCase();
    const outputFormat = (FORMAT_OPTIONS as readonly string[]).includes(outputFormatRaw)
        ? outputFormatRaw
        : 'png';
    const safetyTolerance = resolveFalSafetyTolerance(settings.falSafetyTolerance);
    const webSearchEnabled = resolveFalEnableWebSearch(settings.falEnableWebSearch);
    const svgLayeringEnabled = Boolean(settings.nb3SvgLayering);
    const lastSvgUrl = typeof settings.nb3LastSvgUrl === 'string' ? settings.nb3LastSvgUrl : '';

    return (
        <div className="qiaodoumayi-gen-size-section" data-nb3-fal-settings="true">
            <div className="mt-3">
                <div className="flex items-center justify-between">
                    <div className="qiaodoumayi-gen-popover-label">{tUi('思考等级')}</div>
                    <span className={`text-[10px] mb-1.5 ${isDark ? 'text-zinc-500' : 'text-zinc-400'}`}>
                        {tUi('快更快 · 深构图更稳')}
                    </span>
                </div>
                <GenSlidingSegmentedRow
                    isDark={isDark}
                    ariaLabel={tUi('思考等级')}
                    selected={thinking}
                    options={NANO_BANANA_3_FAL_THINKING_LEVELS.map((value) => ({
                        value,
                        label: tUi(THINKING_SHORT_LABELS[value]),
                    }))}
                    onSelect={(next) => {
                        onUpdateSettings({ nb3ThinkingLevel: next });
                    }}
                />
            </div>

            <div className="mt-3">
                <div className="flex items-center justify-between">
                    <div className="qiaodoumayi-gen-popover-label">{tUi('背景')}</div>
                    <span className={`text-[10px] mb-1.5 ${isDark ? 'text-zinc-500' : 'text-zinc-400'}`}>
                        {tUi('透明底自动使用 PNG')}
                    </span>
                </div>
                <GenSlidingSegmentedRow
                    isDark={isDark}
                    ariaLabel={tUi('背景')}
                    selected={background}
                    options={NANO_BANANA_3_FAL_BACKGROUNDS.map((value) => ({
                        value,
                        label: tUi(BACKGROUND_SHORT_LABELS[value]),
                    }))}
                    onSelect={(next) => {
                        const { patch, memoryPatch } = buildNb3BackgroundPatch(next, outputFormat);
                        onUpdateSettings(patch, memoryPatch);
                    }}
                />
            </div>

            <div className="mt-3">
                <div className="qiaodoumayi-gen-popover-label">{tUi('输出格式')}</div>
                <GenSlidingSegmentedRow
                    isDark={isDark}
                    ariaLabel={tUi('输出格式')}
                    selected={outputFormat}
                    options={FORMAT_OPTIONS.map((value) => ({
                        value,
                        label: NANO_BANANA_3_FAL_FORMAT_LABELS[value] || value.toUpperCase(),
                    }))}
                    onSelect={(next) => {
                        const { patch, memoryPatch } = buildNb3OutputFormatPatch(next, background);
                        onUpdateSettings(patch, memoryPatch);
                    }}
                />
            </div>

            <div className="mt-3">
                <div className="flex items-center justify-between">
                    <div
                        className="qiaodoumayi-gen-popover-label"
                        title={tUi('safety_tolerance：1 最严 → 6 最松')}
                    >
                        {tUi('审核松紧')}
                    </div>
                    <span className={`text-[10px] mb-1.5 ${isDark ? 'text-zinc-500' : 'text-zinc-400'}`}>
                        {safetyTolerance} · {tUi(FAL_SAFETY_TOLERANCE_LABELS[safetyTolerance])}
                    </span>
                </div>
                <GenSlidingSegmentedRow
                    isDark={isDark}
                    ariaLabel={tUi('审核松紧')}
                    selected={safetyTolerance}
                    options={FAL_SAFETY_TOLERANCE_OPTIONS.map((value) => ({
                        value,
                        label: tUi(FAL_SAFETY_TOLERANCE_LABELS[value]),
                    }))}
                    onSelect={(next) => {
                        onUpdateSettings(
                            { falSafetyTolerance: next },
                            { falSafetyTolerance: next },
                        );
                    }}
                />
            </div>

            <div className="mt-3 grid grid-cols-2 gap-2">
                <div className="min-w-0">
                    <div
                        className="qiaodoumayi-gen-popover-label"
                        title={tUi('enable_web_search：允许模型联网检索最新信息辅助生图')}
                    >
                        {tUi('联网检索')}
                    </div>
                    <GenSlidingSegmentedRow
                        isDark={isDark}
                        ariaLabel={tUi('联网检索')}
                        selected={webSearchEnabled ? 'on' : 'off'}
                        options={[
                            { value: 'off', label: tUi('关') },
                            { value: 'on', label: tUi('开') },
                        ]}
                        onSelect={(next) => {
                            const enabled = next === 'on';
                            onUpdateSettings(
                                { falEnableWebSearch: enabled },
                                { falEnableWebSearch: enabled },
                            );
                        }}
                    />
                </div>
                <div className="min-w-0">
                    <div
                        className="qiaodoumayi-gen-popover-label"
                        title={tUi('开启后改用 svg-layering：画布显示 PNG 预览，另生成可下载的分层 SVG')}
                    >
                        {tUi('分层 SVG')}
                    </div>
                    <GenSlidingSegmentedRow
                        isDark={isDark}
                        ariaLabel={tUi('分层 SVG')}
                        selected={svgLayeringEnabled ? 'on' : 'off'}
                        options={[
                            { value: 'off', label: tUi('关') },
                            { value: 'on', label: tUi('开') },
                        ]}
                        onSelect={(next) => {
                            onUpdateSettings({ nb3SvgLayering: next === 'on' });
                        }}
                    />
                </div>
            </div>

            {lastSvgUrl ? (
                <button
                    type="button"
                    onClick={(e) => {
                        e.stopPropagation();
                        void downloadNb3SvgFile(lastSvgUrl);
                    }}
                    className={`mt-2.5 w-full flex items-center justify-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] font-medium transition-colors ${
                        isDark
                            ? 'border-white/15 bg-white/5 text-zinc-200 hover:bg-white/10'
                            : 'border-black/10 bg-black/5 text-zinc-800 hover:bg-black/10'
                    }`}
                    title={tUi('下载上一次生成的分层 SVG 文件')}
                >
                    <Download size={12} />
                    <span>{tUi('下载上一次分层 SVG')}</span>
                </button>
            ) : null}
        </div>
    );
};
