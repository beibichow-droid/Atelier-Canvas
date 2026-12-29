import React, { useEffect, useState } from 'react';
import { ChevronRight } from 'lucide-react';
import { CanvasBackgroundColorPicker } from '../UI/CanvasBackgroundColorPicker';
import { SettingsPreferenceRow } from '../settings/SettingsPreferenceRow';
import { SettingsSlimRange } from '../settings/SettingsSlimRange';
import { SettingsToggle } from '../settings/SettingsToggle';

interface FeatureToggleRowProps {
    title: string;
    description?: string;
    checked: boolean;
    onToggle?: () => void;
}

export const FeatureToggleRow: React.FC<FeatureToggleRowProps> = ({
    title,
    description,
    checked,
    onToggle,
}) => {
    if (!onToggle) return null;
    return (
        <SettingsPreferenceRow
            title={title}
            description={description}
            action={<SettingsToggle checked={checked} onChange={() => onToggle()} label={title} />}
        />
    );
};

interface FeatureSliderRowProps {
    title: string;
    description?: string;
    min: number;
    max: number;
    step: number | 'any';
    value: number;
    valueLabel: string;
    onChange?: (value: number) => void;
    onLiveChange?: (value: number) => void;
    commitOnRelease?: boolean;
    formatValue?: (value: number) => string;
}

export const FeatureSliderRow: React.FC<FeatureSliderRowProps> = ({
    title,
    description,
    min,
    max,
    step,
    value,
    valueLabel,
    onChange,
    onLiveChange,
    commitOnRelease = false,
    formatValue,
}) => {
    const [liveLabel, setLiveLabel] = useState(valueLabel);
    useEffect(() => {
        setLiveLabel(valueLabel);
    }, [valueLabel]);
    if (!onChange) return null;
    return (
        <SettingsPreferenceRow
            title={title}
            description={description}
            action={<span className="settings-stat-value tabular-nums">{liveLabel}</span>}
        >
            <SettingsSlimRange
                min={min}
                max={max}
                step={step}
                value={value}
                ariaLabel={title}
                commitOnRelease={commitOnRelease}
                onLiveChange={(next) => {
                    if (formatValue) setLiveLabel(formatValue(next));
                    onLiveChange?.(next);
                }}
                onChange={onChange}
            />
        </SettingsPreferenceRow>
    );
};

interface FeatureModeOption {
    id: string;
    label: string;
}

interface FeatureModeRowProps {
    title: string;
    description?: string;
    value: string;
    options: readonly FeatureModeOption[];
    onChange: (id: string) => void;
}

interface FeatureColorRowProps {
    title: string;
    description?: string;
    value: string;
    defaultValue: string;
    isDark: boolean;
    onChange?: (value: string) => void;
    presets?: readonly string[];
    recentStorageKey?: string;
}

export const FeatureColorRow: React.FC<FeatureColorRowProps> = ({
    title,
    description,
    value,
    defaultValue,
    isDark,
    onChange,
    presets,
    recentStorageKey,
}) => {
    if (!onChange) return null;
    return (
        <SettingsPreferenceRow
            title={title}
            description={description}
            action={
                <CanvasBackgroundColorPicker
                    isDark={isDark}
                    title={title}
                    size="md"
                    placement="above"
                    popupAlign="right"
                    portal
                    canvasBackgroundColor={value}
                    canvasBackgroundDefaultHex={defaultValue}
                    onCanvasBackgroundColorChange={onChange}
                    presets={presets}
                    recentStorageKey={recentStorageKey}
                />
            }
        />
    );
};

export const FeatureModeRow: React.FC<FeatureModeRowProps> = ({
    title,
    description,
    value,
    options,
    onChange,
}) => {
    return (
        <SettingsPreferenceRow
            title={title}
            description={description}
            action={
                <div className="settings-mode-pills" role="radiogroup" aria-label={title}>
                    {options.map((option) => (
                        <button
                            key={option.id}
                            type="button"
                            role="radio"
                            aria-checked={value === option.id}
                            onClick={() => onChange(option.id)}
                            className={`settings-pill-btn${value === option.id ? ' is-active' : ''}`}
                        >
                            {option.label}
                        </button>
                    ))}
                </div>
            }
        />
    );
};

interface FeatureMoreSectionProps {
    title: string;
    summary?: string;
    defaultOpen?: boolean;
    children: React.ReactNode;
}

/** 将低频微调或从属开关收纳在轻量化折叠区，保留全部功能并减少首屏按钮噪音。 */
export const FeatureMoreSection: React.FC<FeatureMoreSectionProps> = ({
    title,
    summary,
    defaultOpen = false,
    children,
}) => {
    return (
        <details className="settings-feature-more" open={defaultOpen || undefined}>
            <summary className="settings-feature-more-summary">
                <span className="settings-feature-more-title">{title}</span>
                {summary ? <span className="settings-feature-more-meta">{summary}</span> : null}
                <ChevronRight size={14} strokeWidth={1.75} className="settings-feature-more-chevron" aria-hidden />
            </summary>
            <div className="settings-feature-more-body space-y-6">{children}</div>
        </details>
    );
};
