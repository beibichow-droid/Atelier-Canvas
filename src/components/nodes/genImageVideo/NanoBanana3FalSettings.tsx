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
import {
    googleImageOfficialSupportsImageSearch,
    googleImageOfficialSupportsThinking,
    googleImageOfficialSupportsWebSearch,
    isNanoBanana3OfficialModel,
} from '../../../config/googleOfficialModels';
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

export type GoogleOfficialNb3TaskMode = 'generate' | 'upscale' | 'svg';

export function resolveGoogleOfficialNb3TaskMode(
    settings: Record<string, unknown>,
): GoogleOfficialNb3TaskMode {
    if (settings.nb3OfficialTask === 'upscale') return 'upscale';
    if (Boolean(settings.nb3SvgLayering)) return 'svg';
    return 'generate';
}

export function formatGoogleOfficialImageSummary(
    currentModel: string,
    settings: Record<string, unknown>,
): string | undefined {
    const parts: string[] = [];
    const isNb3 = isNanoBanana3OfficialModel(currentModel);
    if (isNb3) {
        const mode = resolveGoogleOfficialNb3TaskMode(settings);
        if (mode === 'upscale') parts.push(tUi('超分'));
        else if (mode === 'svg') parts.push('SVG');
        const bg = resolveNanoBanana3FalBackground(settings.nb3Background);
        if (mode === 'generate' && BACKGROUND_SUMMARY_LABELS[bg]) {
            parts.push(tUi(BACKGROUND_SUMMARY_LABELS[bg]));
        }
    }
    if (googleImageOfficialSupportsThinking(currentModel)) {
        const thinking = resolveNanoBanana3FalThinkingLevel(settings.nb3ThinkingLevel);
        if (THINKING_SUMMARY_LABELS[thinking]) {
            parts.push(tUi(THINKING_SUMMARY_LABELS[thinking]));
        }
    }
    if (googleImageOfficialSupportsImageSearch(currentModel) && Boolean(settings.nb3EnableImageSearch)) {
        parts.push(tUi('图搜'));
    } else if (
        googleImageOfficialSupportsWebSearch(currentModel) &&
        Boolean(settings.falEnableWebSearch || settings.googleEnableWebSearch)
    ) {
        parts.push(tUi('联网'));
    }
    if (parts.length === 0) return undefined;
    if (parts.length <= 2) return parts.join(' · ');
    return `${parts.slice(0, 2).join(' · ')} +${parts.length - 2}`;
}

export type GoogleOfficialImageSettingsProps = {
    currentModel: string;
    settings: Record<string, unknown>;
    isDark: boolean;
    onUpdateSettings: (patch: Record<string, unknown>, memoryPatch?: Partial<ModelSettings>) => void;
};

export const GoogleOfficialImageSettings: React.FC<GoogleOfficialImageSettingsProps> = ({
    currentModel,
    settings,
    isDark,
    onUpdateSettings,
}) => {
    useUiLanguage();
    const isNb3 = isNanoBanana3OfficialModel(currentModel);
    const supportsThinking = googleImageOfficialSupportsThinking(currentModel);
    const supportsWebSearch = googleImageOfficialSupportsWebSearch(currentModel);
    const supportsImageSearch = googleImageOfficialSupportsImageSearch(currentModel);

    if (!isNb3 && !supportsThinking && !supportsWebSearch && !supportsImageSearch) {
        return null;
    }

    const thinking = resolveNanoBanana3FalThinkingLevel(settings.nb3ThinkingLevel);
    const background = resolveNanoBanana3FalBackground(settings.nb3Background);
    const taskMode = resolveGoogleOfficialNb3TaskMode(settings);
    const webSearchEnabled = Boolean(settings.falEnableWebSearch || settings.googleEnableWebSearch);
    const imageSearchEnabled = Boolean(settings.nb3EnableImageSearch);
    const lastSvgUrl = typeof settings.nb3LastSvgUrl === 'string' ? settings.nb3LastSvgUrl : '';

    const showThinking = supportsThinking && taskMode !== 'upscale';
    const showBackground = isNb3 && taskMode === 'generate';

    return (
        <div className="qiaodoumayi-gen-size-section" data-google-official-image-settings="true">
            {isNb3 ? (
                <div className="mt-2.5">
                    <div
                        className="qiaodoumayi-gen-popover-label"
                        title={
                            taskMode === 'upscale'
                                ? tUi('连接参考图直超 2K / 4K / 8K')
                                : taskMode === 'svg'
                                  ? tUi('输出 PNG 预览并生成可下载分层 SVG')
                                  : tUi('支持文生图、图生图与视频生图')
                        }
                    >
                        {tUi('任务模式')}
                    </div>
                    <GenSlidingSegmentedRow
                        isDark={isDark}
                        ariaLabel={tUi('任务模式')}
                        selected={taskMode}
                        options={[
                            { value: 'generate', label: tUi('常规') },
                            { value: 'upscale', label: tUi('直接超分') },
                            { value: 'svg', label: tUi('分层 SVG') },
                        ]}
                        onSelect={(next) => {
                            if (next === 'upscale') {
                                onUpdateSettings({ nb3OfficialTask: 'upscale', nb3SvgLayering: false });
                            } else if (next === 'svg') {
                                onUpdateSettings({ nb3OfficialTask: 'generate', nb3SvgLayering: true });
                            } else {
                                onUpdateSettings({ nb3OfficialTask: 'generate', nb3SvgLayering: false });
                            }
                        }}
                    />
                </div>
            ) : null}

            {showThinking || showBackground ? (
                <div
                    className={`mt-2.5 grid gap-2 ${
                        showThinking && showBackground
                            ? 'grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)]'
                            : 'grid-cols-1'
                    }`}
                >
                    {showThinking ? (
                        <div className="min-w-0">
                            <div
                                className="qiaodoumayi-gen-popover-label"
                                title={tUi('快更快 · 深构图更稳')}
                            >
                                {tUi('思考等级')}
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
                    ) : null}
                    {showBackground ? (
                        <div className="min-w-0">
                            <div
                                className="qiaodoumayi-gen-popover-label"
                                title={tUi('支持原生 Alpha 透明通道')}
                            >
                                {tUi('背景')}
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
                                    onUpdateSettings({ nb3Background: next });
                                }}
                            />
                        </div>
                    ) : null}
                </div>
            ) : null}

            {(supportsWebSearch || supportsImageSearch) && taskMode === 'generate' ? (
                <div className={`mt-2.5 grid gap-2 ${supportsWebSearch && supportsImageSearch ? 'grid-cols-2' : 'grid-cols-1'}`}>
                    {supportsWebSearch ? (
                        <div className="min-w-0">
                            <div
                                className="qiaodoumayi-gen-popover-label"
                                title={tUi('Google Web Search 联网检索实时信息辅助生图')}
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
                                        { falEnableWebSearch: enabled, googleEnableWebSearch: enabled },
                                        { falEnableWebSearch: enabled },
                                    );
                                }}
                            />
                        </div>
                    ) : null}
                    {supportsImageSearch ? (
                        <div className="min-w-0">
                            <div
                                className="qiaodoumayi-gen-popover-label"
                                title={tUi('Google Image Search 检索真实视觉参考图辅助接地生成')}
                            >
                                {tUi('图片检索')}
                            </div>
                            <GenSlidingSegmentedRow
                                isDark={isDark}
                                ariaLabel={tUi('图片检索')}
                                selected={imageSearchEnabled ? 'on' : 'off'}
                                options={[
                                    { value: 'off', label: tUi('关') },
                                    { value: 'on', label: tUi('开') },
                                ]}
                                onSelect={(next) => {
                                    onUpdateSettings({ nb3EnableImageSearch: next === 'on' });
                                }}
                            />
                        </div>
                    ) : null}
                </div>
            ) : null}

            {isNb3 && lastSvgUrl ? (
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
