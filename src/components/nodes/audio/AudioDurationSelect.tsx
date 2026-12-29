import React, { useEffect, useRef, useState } from 'react';
import { Clock } from 'lucide-react';
import {
    MUSIC_LENGTH_MAX_SEC,
    MUSIC_LENGTH_PRESETS_SEC,
    formatMusicLengthLabel,
} from '../../../utils/audioNodeScene';
import { AudioNodePortalMenu } from './AudioNodePortalMenu';
import { tUi, useUiLanguage } from '../../../i18n/uiLanguage';


type DropdownActive = { nodeId: string; type: string } | null;

export const AudioDurationSelect: React.FC<{
    nodeId: string;
    valueSec: number | undefined;
    isDark: boolean;
    disabled?: boolean;
    dropdownBtnClass: string;
    activeDropdown: DropdownActive;
    setActiveDropdown: React.Dispatch<React.SetStateAction<DropdownActive>>;
    onChange: (sec: number | undefined) => void;
    minSec?: number;
    maxSec?: number;
}> = ({
    nodeId,
    valueSec,
    isDark,
    disabled = false,
    dropdownBtnClass,
    activeDropdown,
    setActiveDropdown,
    onChange,
    minSec = 1,
    maxSec = MUSIC_LENGTH_MAX_SEC,
}) => {
    useUiLanguage();
    const btnRef = useRef<HTMLButtonElement>(null);
    const inputRef = useRef<HTMLInputElement>(null);
    const open = activeDropdown?.nodeId === nodeId && activeDropdown.type === 'music-duration';
    const presetMatch = MUSIC_LENGTH_PRESETS_SEC.some((sec) => sec === valueSec);
    const isCustom = typeof valueSec === 'number' && !presetMatch;
    const [customDraft, setCustomDraft] = useState(isCustom ? String(valueSec) : '');
    const [customFocused, setCustomFocused] = useState(false);

    useEffect(() => {
        if (!customFocused) {
            setCustomDraft(isCustom && valueSec ? String(valueSec) : '');
        }
    }, [customFocused, isCustom, valueSec]);

    const commitCustom = (raw: string) => {
        const n = Number.parseInt(raw, 10);
        if (!Number.isFinite(n) || n <= 0) {
            setCustomDraft('');
            onChange(undefined);
            return;
        }
        const clamped = Math.min(maxSec, Math.max(minSec, n));
        setCustomDraft(String(clamped));
        onChange(clamped);
    };

    const options = [
        { value: undefined as number | undefined, label: '自动' },
        ...MUSIC_LENGTH_PRESETS_SEC.map((sec) => ({ value: sec as number | undefined, label: `${sec}s` })),
    ];
    const highlightIndex = customFocused || isCustom ? options.length : options.findIndex((opt) => opt.value === valueSec);
    const cellCount = options.length + 1;

    return (
        <div className="relative shrink-0" data-model-select-area>
            <button
                ref={btnRef}
                type="button"
                title={tUi("时长")}
                disabled={disabled}
                onClick={(e) => {
                    e.stopPropagation();
                    if (disabled) return;
                    setActiveDropdown(open ? null : { nodeId, type: 'music-duration' });
                }}
                onMouseDown={(e) => e.stopPropagation()}
                className={`${dropdownBtnClass} flex h-8 items-center gap-1.5 rounded border px-2 text-[10px]`}
            >
                <Clock size={14} className="shrink-0" />
                <span>{formatMusicLengthLabel(valueSec)}</span>
            </button>
            <AudioNodePortalMenu open={open} anchorRef={btnRef} isDark={isDark} menuWidth={360} maxHeight={220}>
                <div className="flex flex-col gap-1.5 p-2">
                    <div className={`px-1 text-xs font-medium ${isDark ? 'text-white/55' : 'text-zinc-500'}`}>
                        {tUi("时长")}</div>
                    <div
                        className={`relative grid rounded-lg p-0.5 ${isDark ? 'bg-white/10' : 'bg-zinc-200/80'} ${
                            disabled ? 'pointer-events-none opacity-50' : ''
                        }`}
                        style={{ gridTemplateColumns: `repeat(${cellCount}, minmax(0, 1fr))` }}
                    >
                        {highlightIndex >= 0 ? (
                            <div
                                className={`pointer-events-none absolute top-0.5 bottom-0.5 rounded-md transition-all duration-200 ${
                                    isDark ? 'bg-white/10' : 'bg-white'
                                }`}
                                style={{
                                    left: `calc(${(highlightIndex / cellCount) * 100}% + 2px)`,
                                    width: `calc(${100 / cellCount}% - 4px)`,
                                }}
                            />
                        ) : null}
                        {options.map((opt) => {
                            const selected = !isCustom && !customFocused && opt.value === valueSec;
                            return (
                                <button
                                    key={tUi(opt.label)}
                                    type="button"
                                    disabled={disabled}
                                    onClick={(e) => {
                                        e.stopPropagation();
                                        setCustomDraft('');
                                        onChange(opt.value);
                                        setActiveDropdown(null);
                                    }}
                                    className={`relative z-10 whitespace-nowrap rounded-md px-2 py-1.5 text-center text-sm transition-colors ${
                                        selected
                                            ? isDark ? 'text-white' : 'text-zinc-900'
                                            : isDark ? 'text-white/50 hover:text-white' : 'text-zinc-500 hover:text-zinc-800'
                                    }`}
                                >
                                    {tUi(opt.label)}
                                </button>
                            );
                        })}
                        <input
                            ref={inputRef}
                            type="number"
                            min={minSec}
                            max={maxSec}
                            value={customDraft}
                            placeholder={tUi("自定义")}
                            disabled={disabled}
                            onChange={(e) => setCustomDraft(e.target.value)}
                            onFocus={() => setCustomFocused(true)}
                            onBlur={(e) => {
                                setCustomFocused(false);
                                commitCustom(e.target.value);
                            }}
                            onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                    commitCustom((e.target as HTMLInputElement).value);
                                    (e.target as HTMLInputElement).blur();
                                    setActiveDropdown(null);
                                }
                            }}
                            onMouseDown={(e) => e.stopPropagation()}
                            className={`relative z-10 w-full bg-transparent px-1 py-1.5 text-center text-sm outline-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none ${
                                isCustom || customFocused
                                    ? isDark ? 'text-white' : 'text-zinc-900'
                                    : isDark ? 'text-white/50' : 'text-zinc-500'
                            }`}
                        />
                    </div>
                </div>
            </AudioNodePortalMenu>
        </div>
    );
};
