import React, { useEffect, useRef, useState } from 'react';

interface SettingsSlimRangeProps {
    min: number;
    max: number;
    step: number | 'any';
    value: number;
    ariaLabel: string;
    onChange: (value: number) => void;
    onLiveChange?: (value: number) => void;
    commitOnRelease?: boolean;
}

export const SettingsSlimRange: React.FC<SettingsSlimRangeProps> = ({
    min,
    max,
    step,
    value,
    ariaLabel,
    onChange,
    onLiveChange,
    commitOnRelease = false,
}) => {
    const [draft, setDraft] = useState(value);
    const draftRef = useRef(value);
    const draggingRef = useRef(false);

    useEffect(() => {
        if (!draggingRef.current) {
            draftRef.current = value;
            setDraft(value);
        }
    }, [value]);

    const emit = (next: number) => {
        draftRef.current = next;
        setDraft(next);
        onLiveChange?.(next);
        if (!commitOnRelease) onChange(next);
    };

    const commit = () => {
        draggingRef.current = false;
        if (commitOnRelease) onChange(draftRef.current);
    };

    const span = max - min;
    const progress = span <= 0 ? 0 : Math.max(0, Math.min(100, ((draft - min) / span) * 100));

    return (
        <div className="settings-slim-range" style={{ ['--settings-range-progress' as string]: `${progress}%` }}>
            <div className="settings-slim-range-rail" aria-hidden>
                <span className="settings-slim-range-track" />
                <span className="settings-slim-range-fill" />
                <span className="settings-slim-range-thumb" />
            </div>
            <input
                type="range"
                min={min}
                max={max}
                step={step}
                value={draft}
                onPointerDown={(e) => {
                    draggingRef.current = true;
                    e.currentTarget.setPointerCapture(e.pointerId);
                }}
                onPointerUp={commit}
                onPointerCancel={commit}
                onBlur={commit}
                onChange={(e) => emit(Number(e.target.value))}
                className="settings-slim-range-input"
                aria-label={ariaLabel}
                aria-valuenow={draft}
            />
        </div>
    );
};
