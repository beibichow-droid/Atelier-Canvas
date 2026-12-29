import { useState } from 'react';
import type { ApiConfig } from '../../../config/api.types';
import {
    applyCustomMediaSizeMode,
    formatCustomMediaSizePreview,
    getCustomMediaSizeBindings,
    type CustomMediaProtocol,
    type CustomMediaSizeMode,
} from '../../../config/customMediaProtocol';
import { tUi, useUiLanguage } from '../../../i18n/uiLanguage';

type Props = {
    config: ApiConfig;
    inputClass: string;
    update: (patch: Partial<ApiConfig>) => void;
};

const IMAGE_RATIO_PRESETS = ['Auto', '1:1', '16:9', '9:16', '4:3', '3:4', '3:2', '2:3', '21:9'];
const VIDEO_RATIO_PRESETS = ['Auto', '16:9', '9:16', '1:1', '4:3', '3:4'];
const IMAGE_RESOLUTION_PRESETS = ['1K', '2K', '4K'];
const VIDEO_RESOLUTION_PRESETS = ['480P', '720P', '1080P'];
const RATIO_FIELD_PRESETS = ['aspect_ratio', 'size', 'ratio'];
const SIZE_FIELD_PRESETS = ['size', 'image_size'];
const RESOLUTION_FIELD_PRESETS = ['resolution', 'image_size'];

const splitComma = (s: string) => [...new Set(s.split(/[,，]/).map((part) => part.trim()).filter(Boolean))];
const splitTokens = (s: string) => [...new Set(s.split(/[,，\s]+/).map((part) => part.trim()).filter(Boolean))];

function formatRatioChip(value: string): string {
    if (value === 'Auto' || value === 'auto') return '自适应';
    return value;
}

export function CustomSizeMappingCard({ config, inputClass, update }: Props) {
    useUiLanguage();
    const protocol = config.customProtocol!;
    const isVideo = config.type === 'Video';
    const bindings = getCustomMediaSizeBindings(protocol);
    const mode: CustomMediaSizeMode = bindings.hasSize ? 'size' : bindings.hasRatio ? 'ratio' : 'none';
    const activeField = mode === 'size'
        ? bindings.sizePaths[0] || 'size'
        : mode === 'ratio'
            ? bindings.ratioPaths[0] || 'aspect_ratio'
            : '';
    const resField = bindings.resolutionPaths[0] || '';
    const ratioPresets = isVideo ? VIDEO_RATIO_PRESETS : IMAGE_RATIO_PRESETS;
    const resolutionPresets = isVideo ? VIDEO_RESOLUTION_PRESETS : IMAGE_RESOLUTION_PRESETS;
    const fieldPresets = mode === 'size' ? SIZE_FIELD_PRESETS : RATIO_FIELD_PRESETS;

    const currentRatios = config.ratios || [];
    const currentResolutions = config.resolutions || [];
    const extraRatios = currentRatios.filter((r) => !ratioPresets.includes(r));
    const extraResolutions = currentResolutions.filter(
        (r) => !resolutionPresets.some((preset) => preset.toLowerCase() === r.toLowerCase()),
    );
    const [showCustomRatios, setShowCustomRatios] = useState(extraRatios.length > 0);
    const [showCustomRes, setShowCustomRes] = useState(extraResolutions.length > 0);

    const previewRatio = currentRatios.find((r) => r !== 'Auto' && r !== 'auto') || currentRatios[0] || '16:9';
    const previewResolution = currentResolutions[0] || (isVideo ? '720P' : '1K');
    const preview = formatCustomMediaSizePreview(protocol, previewRatio, previewResolution);

    const patchProtocol = (next: CustomMediaProtocol, extra?: Partial<ApiConfig>) => {
        update({ customProtocol: next, ...extra });
    };

    const handleModeChange = (nextMode: CustomMediaSizeMode) => {
        if (nextMode === mode) return;
        const defaultField = nextMode === 'size' ? 'size' : 'aspect_ratio';
        const keepCurrentField = nextMode === 'ratio'
            ? (RATIO_FIELD_PRESETS.includes(activeField) ? activeField : defaultField)
            : (SIZE_FIELD_PRESETS.includes(activeField) ? activeField : defaultField);
        const nextProtocol = applyCustomMediaSizeMode(
            protocol,
            nextMode,
            nextMode === 'none' ? undefined : keepCurrentField,
            nextMode === 'none' ? { resolutionField: null } : undefined,
        );
        const extra: Partial<ApiConfig> = {};
        if (nextMode !== 'none' && !currentRatios.length) {
            extra.ratios = isVideo ? ['16:9', '9:16'] : ['1:1', '16:9', '9:16', '4:3', '3:4'];
        }
        if (nextMode === 'size' && !isVideo && !currentResolutions.length) {
            extra.resolutions = ['1K', '2K', '4K'];
        }
        patchProtocol(nextProtocol, extra);
    };

    const handleFieldChange = (fieldName: string) => {
        const trimmed = fieldName.trim();
        if (!trimmed || mode === 'none') return;
        patchProtocol(applyCustomMediaSizeMode(protocol, mode, trimmed));
    };

    const toggleRatio = (ratio: string) => {
        const exists = currentRatios.includes(ratio);
        if (exists && currentRatios.length === 1) return;
        const next = exists ? currentRatios.filter((item) => item !== ratio) : [...currentRatios, ratio];
        update({ ratios: next });
    };

    const toggleResolution = (res: string) => {
        const match = currentResolutions.find((item) => item.toLowerCase() === res.toLowerCase());
        if (match && currentResolutions.length === 1) return;
        const next = match
            ? currentResolutions.filter((item) => item.toLowerCase() !== res.toLowerCase())
            : [...currentResolutions, res];
        update({ resolutions: next });
    };

    const handleToggleResolutionField = (enabled: boolean) => {
        const nextField = enabled ? (resField || 'resolution') : null;
        const nextProtocol = applyCustomMediaSizeMode(
            protocol,
            mode,
            mode === 'none' ? undefined : activeField,
            { resolutionField: nextField },
        );
        const extra: Partial<ApiConfig> = {};
        if (enabled && !currentResolutions.length) {
            extra.resolutions = isVideo ? ['720P', '1080P'] : ['1K', '2K', '4K'];
        }
        patchProtocol(nextProtocol, extra);
    };

    const handleResolutionFieldChange = (fieldName: string) => {
        const trimmed = fieldName.trim();
        if (!trimmed) return;
        patchProtocol(
            applyCustomMediaSizeMode(
                protocol,
                mode,
                mode === 'none' ? undefined : activeField,
                { resolutionField: trimmed },
            ),
        );
    };

    const showResolutionChips = bindings.hasResolution || (mode === 'size' && !isVideo);
    const chipOptions = [...new Set([...ratioPresets, ...extraRatios])];
    const resChipOptions = [...new Set([...resolutionPresets, ...extraResolutions])];

    return (
        <div className="custom-size-card" aria-label={tUi('比例与尺寸')}>
            <div className="custom-size-card-head">
                <span className="custom-size-card-title">{tUi('比例与尺寸')}</span>
                <span className={`custom-size-preview${preview.mapped ? '' : ' is-muted'}`} title={tUi('按当前示例参数实际发出的请求字段')}>
                    {preview.mapped ? tUi('发送 {0}', preview.summary) : tUi(preview.summary)}
                </span>
            </div>

            <div className="custom-size-segmented" role="radiogroup" aria-label={tUi('比例发送方式')}>
                {([
                    { id: 'ratio', label: '按比例' },
                    { id: 'size', label: '按像素' },
                    { id: 'none', label: '不传' },
                ] as const).map((option) => (
                    <button
                        key={option.id}
                        type="button"
                        role="radio"
                        aria-checked={mode === option.id}
                        className={mode === option.id ? 'is-active' : undefined}
                        onClick={() => handleModeChange(option.id)}
                    >
                        {tUi(option.label)}
                    </button>
                ))}
            </div>

            {mode === 'none' ? (
                <p className="text-xs opacity-65">
                    {tUi('请求体不携带比例或尺寸字段，画布底栏不会显示无效的比例选项；如需控制，切换为「按比例」或「按像素」。')}
                </p>
            ) : (
                <div className="custom-size-body">
                    <div className="custom-size-row">
                        <span className="custom-size-label">{tUi('字段')}</span>
                        <div className="custom-size-field-group">
                            <input
                                key={`${mode}:${activeField}`}
                                aria-label={tUi('比例或尺寸字段名')}
                                className={`${inputClass} custom-size-field-input font-mono text-xs`}
                                defaultValue={activeField}
                                placeholder={mode === 'size' ? 'size' : 'aspect_ratio'}
                                onKeyDown={(e) => {
                                    if (e.key === 'Enter') {
                                        e.preventDefault();
                                        handleFieldChange(e.currentTarget.value);
                                    }
                                }}
                                onBlur={(e) => handleFieldChange(e.target.value)}
                            />
                            <div className="custom-size-chips">
                                {fieldPresets.map((preset) => (
                                    <button
                                        key={preset}
                                        type="button"
                                        className={`custom-size-chip is-mono${activeField === preset ? ' is-selected' : ''}`}
                                        onClick={() => handleFieldChange(preset)}
                                    >
                                        {preset}
                                    </button>
                                ))}
                            </div>
                        </div>
                    </div>

                    <div className="custom-size-row">
                        <span className="custom-size-label">{tUi('比例')}</span>
                        <div className="custom-size-chips">
                            {chipOptions.map((ratio) => {
                                const selected = currentRatios.includes(ratio);
                                return (
                                    <button
                                        key={ratio}
                                        type="button"
                                        aria-pressed={selected}
                                        className={`custom-size-chip${selected ? ' is-selected' : ''}`}
                                        onClick={() => toggleRatio(ratio)}
                                    >
                                        {tUi(formatRatioChip(ratio))}
                                    </button>
                                );
                            })}
                            <button
                                type="button"
                                className="custom-size-chip is-ghost"
                                onClick={() => setShowCustomRatios((v) => !v)}
                            >
                                {tUi(showCustomRatios ? '收起' : '自定义')}
                            </button>
                        </div>
                    </div>

                    {showCustomRatios && (
                        <div className="custom-size-row">
                            <span className="custom-size-label" />
                            <input
                                key={currentRatios.join(',')}
                                aria-label={tUi('画布比例选项')}
                                className={`${inputClass} text-xs`}
                                defaultValue={currentRatios.join(', ')}
                                placeholder="1:1, 16:9, portrait, landscape"
                                onBlur={(e) => {
                                    const next = splitComma(e.target.value);
                                    if (next.length) update({ ratios: next });
                                }}
                            />
                        </div>
                    )}

                    <div className="custom-size-divider" />

                    <label className="custom-size-toggle">
                        <input
                            type="checkbox"
                            checked={bindings.hasResolution}
                            onChange={(e) => handleToggleResolutionField(e.target.checked)}
                        />
                        <span>{tUi('同时传递独立分辨率字段')}</span>
                    </label>

                    {bindings.hasResolution && (
                        <div className="custom-size-row">
                            <span className="custom-size-label">{tUi('字段')}</span>
                            <div className="custom-size-field-group">
                                <input
                                    key={`res:${resField}`}
                                    aria-label={tUi('分辨率字段名')}
                                    className={`${inputClass} custom-size-field-input font-mono text-xs`}
                                    defaultValue={resField}
                                    placeholder="resolution"
                                    onKeyDown={(e) => {
                                        if (e.key === 'Enter') {
                                            e.preventDefault();
                                            handleResolutionFieldChange(e.currentTarget.value);
                                        }
                                    }}
                                    onBlur={(e) => handleResolutionFieldChange(e.target.value)}
                                />
                                <div className="custom-size-chips">
                                    {RESOLUTION_FIELD_PRESETS.map((preset) => (
                                        <button
                                            key={preset}
                                            type="button"
                                            className={`custom-size-chip is-mono${resField === preset ? ' is-selected' : ''}`}
                                            onClick={() => handleResolutionFieldChange(preset)}
                                        >
                                            {preset}
                                        </button>
                                    ))}
                                </div>
                            </div>
                        </div>
                    )}

                    {showResolutionChips && (
                        <>
                            <div className="custom-size-row">
                                <span className="custom-size-label">{tUi(bindings.hasResolution ? '档位' : '像素档')}</span>
                                <div className="custom-size-chips">
                                    {resChipOptions.map((res) => {
                                        const selected = currentResolutions.some((item) => item.toLowerCase() === res.toLowerCase());
                                        return (
                                            <button
                                                key={res}
                                                type="button"
                                                aria-pressed={selected}
                                                className={`custom-size-chip${selected ? ' is-selected' : ''}`}
                                                onClick={() => toggleResolution(res)}
                                            >
                                                {res}
                                            </button>
                                        );
                                    })}
                                    <button
                                        type="button"
                                        className="custom-size-chip is-ghost"
                                        onClick={() => setShowCustomRes((v) => !v)}
                                    >
                                        {tUi(showCustomRes ? '收起' : '自定义')}
                                    </button>
                                </div>
                            </div>
                            {showCustomRes && (
                                <div className="custom-size-row">
                                    <span className="custom-size-label" />
                                    <input
                                        key={currentResolutions.join(',')}
                                        aria-label={tUi('画布分辨率选项')}
                                        className={`${inputClass} text-xs`}
                                        defaultValue={currentResolutions.join(', ')}
                                        placeholder={isVideo ? '720p, 1080p' : '1K, 2K, 4K'}
                                        onBlur={(e) => {
                                            const next = splitTokens(e.target.value);
                                            if (next.length) update({ resolutions: next });
                                        }}
                                    />
                                </div>
                            )}
                        </>
                    )}
                </div>
            )}
        </div>
    );
}
