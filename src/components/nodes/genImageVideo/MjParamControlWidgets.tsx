import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown, HelpCircle } from 'lucide-react';
import { tUi } from '../../../i18n/uiLanguage';

export function MjHelpTip({ text, isDark }: { text?: string; isDark: boolean }) {
    if (!text) return null;
    return (
        <span
            className={`inline-flex ml-1 align-middle opacity-35 hover:opacity-85 transition-opacity ${
                isDark ? 'text-white' : 'text-zinc-600'
            }`}
            title={text}
        >
            <HelpCircle size={10} strokeWidth={1.75} />
        </span>
    );
}

/** 紧凑/标准滑杆：支持默认值高亮与双击复位 */
export function MjParamSlider({
    label,
    help,
    value,
    defaultValue,
    min,
    max,
    step = 1,
    isDark,
    compact = false,
    onChange,
}: {
    label: string;
    help?: string;
    value: number;
    defaultValue?: number;
    min: number;
    max: number;
    step?: number;
    isDark: boolean;
    compact?: boolean;
    onChange: (n: number) => void;
}) {
    const pct = max <= min ? 0 : Math.min(100, Math.max(0, ((value - min) / (max - min)) * 100));
    const isModified = defaultValue !== undefined && Math.abs(value - defaultValue) > 1e-6;
    const canReset = defaultValue !== undefined && isModified;

    const handleReset = (e: React.MouseEvent) => {
        if (!canReset || defaultValue === undefined) return;
        e.stopPropagation();
        onChange(defaultValue);
    };

    const headerTitle = canReset
        ? [help, tUi('双击恢复默认 ({0})', defaultValue)].filter(Boolean).join(' · ')
        : help;

    return (
        <div
            className={`flex flex-col ${compact ? 'gap-1 py-0.5' : 'gap-1.5 py-1'} min-w-0`}
        >
            <div
                className={`flex items-center justify-between gap-2 ${canReset ? 'cursor-pointer' : ''}`}
                title={headerTitle}
                onDoubleClick={handleReset}
            >
                <span
                    className={`truncate ${
                        compact ? 'text-[11px] leading-4' : 'text-[12px]'
                    } ${
                        isModified
                            ? isDark
                                ? 'text-white'
                                : 'text-zinc-900'
                            : isDark
                              ? 'text-white/70'
                              : 'text-zinc-600'
                    }`}
                >
                    {label}
                    {!compact ? <MjHelpTip text={help} isDark={isDark} /> : null}
                </span>
                <span
                    className={`shrink-0 tabular-nums ${
                        compact ? 'text-[11px] leading-4' : 'text-[12px]'
                    } ${
                        isModified
                            ? isDark
                                ? 'text-white font-medium'
                                : 'text-zinc-900 font-medium'
                            : isDark
                              ? 'text-white/45'
                              : 'text-zinc-400'
                    }`}
                >
                    {isModified ? (
                        <span
                            className={`inline-block w-1 h-1 rounded-full mr-1 align-middle ${
                                isDark ? 'bg-white' : 'bg-zinc-900'
                            }`}
                            aria-hidden
                        />
                    ) : null}
                    {value}
                </span>
            </div>
            <div className={`relative ${compact ? 'h-3.5' : 'h-4'} flex items-center`}>
                <div
                    className={`absolute inset-x-0 h-[2px] rounded-full ${
                        isDark ? 'bg-white/[0.12]' : 'bg-zinc-900/[0.12]'
                    }`}
                />
                <div
                    className={`absolute left-0 h-[2px] rounded-full ${
                        isModified
                            ? isDark
                                ? 'bg-white/90'
                                : 'bg-zinc-900'
                            : isDark
                              ? 'bg-white/40'
                              : 'bg-zinc-500/70'
                    }`}
                    style={{ width: `${pct}%` }}
                />
                <input
                    type="range"
                    min={min}
                    max={max}
                    step={step}
                    value={value}
                    aria-label={label}
                    onChange={(e) => onChange(Number(e.target.value))}
                    onPointerDown={(e) => e.stopPropagation()}
                    onMouseDown={(e) => e.stopPropagation()}
                    className={`mj-param-slider ${compact ? 'mj-param-slider--compact' : ''} relative z-[1] w-full appearance-none bg-transparent cursor-pointer`}
                />
            </div>
        </div>
    );
}

/** 胶囊开关按钮：用于紧凑单行模式区 */
export function MjTogglePill({
    label,
    help,
    checked,
    disabled = false,
    isDark,
    onChange,
}: {
    label: string;
    help?: string;
    checked: boolean;
    disabled?: boolean;
    isDark: boolean;
    onChange: (v: boolean) => void;
}) {
    return (
        <button
            type="button"
            role="switch"
            aria-checked={checked}
            disabled={disabled}
            title={help}
            onPointerDown={(e) => e.stopPropagation()}
            onMouseDown={(e) => e.stopPropagation()}
            onClick={(e) => {
                e.stopPropagation();
                if (disabled) return;
                onChange(!checked);
            }}
            className={`inline-flex items-center gap-1.5 h-7 px-2.5 rounded-lg border text-[11px] leading-none whitespace-nowrap transition-colors ${
                disabled
                    ? isDark
                        ? 'bg-white/[0.02] text-white/30 border-white/[0.06] cursor-not-allowed'
                        : 'bg-black/[0.02] text-zinc-400 border-black/[0.06] cursor-not-allowed'
                    : checked
                    ? isDark
                        ? 'bg-white text-zinc-900 border-white font-medium'
                        : 'bg-zinc-900 text-white border-zinc-900 font-medium'
                    : isDark
                      ? 'bg-white/[0.04] hover:bg-white/[0.08] text-white/70 border-white/[0.08]'
                      : 'bg-black/[0.03] hover:bg-black/[0.06] text-zinc-600 border-black/[0.08]'
            }`}
        >
            <span
                className={`h-1.5 w-1.5 rounded-full transition-colors ${
                    disabled
                        ? isDark
                            ? 'bg-white/15'
                            : 'bg-zinc-300'
                        : checked
                        ? isDark
                            ? 'bg-zinc-900'
                            : 'bg-white'
                        : isDark
                          ? 'bg-white/25'
                          : 'bg-zinc-400/70'
                }`}
                aria-hidden
            />
            <span>{label}</span>
        </button>
    );
}

/** 紧凑分段选择（如 Fast / Relax）：一步直选无需展开下拉 */
export function MjSegmentedControl({
    label,
    help,
    value,
    options,
    isDark,
    onChange,
}: {
    label: string;
    help?: string;
    value: string;
    options: Array<{ value: string; label: string }>;
    isDark: boolean;
    onChange: (v: string) => void;
}) {
    return (
        <div
            className="inline-flex items-center gap-1.5 shrink-0"
            title={help}
            onPointerDown={(e) => e.stopPropagation()}
            onMouseDown={(e) => e.stopPropagation()}
        >
            <span className={`text-[11px] whitespace-nowrap ${isDark ? 'text-white/50' : 'text-zinc-500'}`}>
                {label}
            </span>
            <div
                className={`inline-flex items-center h-7 p-0.5 rounded-lg border ${
                    isDark
                        ? 'bg-white/[0.03] border-white/[0.08]'
                        : 'bg-black/[0.03] border-black/[0.08]'
                }`}
                role="radiogroup"
                aria-label={label}
            >
                {options.map((opt) => {
                    const active = opt.value === value;
                    return (
                        <button
                            key={opt.value}
                            type="button"
                            role="radio"
                            aria-checked={active}
                            onClick={(e) => {
                                e.stopPropagation();
                                onChange(opt.value);
                            }}
                            className={`h-full px-2 rounded-md text-[11px] leading-none whitespace-nowrap transition-colors ${
                                active
                                    ? isDark
                                        ? 'bg-white text-zinc-900 font-medium'
                                        : 'bg-zinc-900 text-white font-medium'
                                    : isDark
                                      ? 'text-white/60 hover:text-white/90'
                                      : 'text-zinc-500 hover:text-zinc-900'
                            }`}
                        >
                            {opt.label}
                        </button>
                    );
                })}
            </div>
        </div>
    );
}

export function MjEnumDropdown({
    label,
    help,
    value,
    options,
    isDark,
    compact = false,
    modified = false,
    onChange,
}: {
    label: string;
    help?: string;
    value: string | number;
    options: Array<string | number>;
    isDark: boolean;
    compact?: boolean;
    modified?: boolean;
    onChange: (v: string | number) => void;
}) {
    const [open, setOpen] = useState(false);
    const rootRef = useRef<HTMLDivElement>(null);
    const buttonRef = useRef<HTMLButtonElement>(null);
    const menuRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        if (!open) return;
        const onDoc = (e: MouseEvent) => {
            const target = e.target as Node;
            if (rootRef.current?.contains(target) || menuRef.current?.contains(target)) return;
            setOpen(false);
        };
        const onKey = (e: KeyboardEvent) => {
            if (e.key !== 'Escape') return;
            e.stopPropagation();
            setOpen(false);
        };
        document.addEventListener('mousedown', onDoc);
        document.addEventListener('keydown', onKey, true);
        return () => {
            document.removeEventListener('mousedown', onDoc);
            document.removeEventListener('keydown', onKey, true);
        };
    }, [open]);

    // 统一通过 body portal + fixed 定位，避免被可滚动参数区、画布节点或视口边缘裁切。
    useLayoutEffect(() => {
        if (!open) return;
        const button = buttonRef.current;
        const menu = menuRef.current;
        if (!button || !menu) return;
        const place = () => {
            const rect = button.getBoundingClientRect();
            const gap = 4;
            const width = Math.max(menu.offsetWidth, Math.min(rect.width, 160));
            const height = menu.offsetHeight;
            const spaceAbove = rect.top - gap - 8;
            const spaceBelow = window.innerHeight - rect.bottom - gap - 8;
            let top =
                spaceAbove >= height || spaceAbove >= spaceBelow
                    ? rect.top - height - gap
                    : rect.bottom + gap;
            if (top < 8) top = 8;
            if (top + height > window.innerHeight - 8) {
                top = Math.max(8, window.innerHeight - height - 8);
            }
            let left = rect.right - width;
            left = Math.max(8, Math.min(left, window.innerWidth - width - 8));
            menu.style.minWidth = `${Math.max(76, Math.round(rect.width))}px`;
            menu.style.top = `${Math.round(top)}px`;
            menu.style.left = `${Math.round(left)}px`;
        };
        place();
        let rafId = 0;
        const tick = () => {
            place();
            rafId = requestAnimationFrame(tick);
        };
        rafId = requestAnimationFrame(tick);
        window.addEventListener('resize', place);
        window.addEventListener('scroll', place, true);
        return () => {
            cancelAnimationFrame(rafId);
            window.removeEventListener('resize', place);
            window.removeEventListener('scroll', place, true);
        };
    }, [open, options.length]);

    const menu = open ? (
        <div
            ref={menuRef}
            className={`node-dropdown-menu fixed z-[10200] min-w-[4.75rem] rounded-xl border p-1 shadow-xl max-h-48 overflow-y-auto overscroll-contain rh-scroll-minimal custom-scrollbar ${
                isDark ? 'bg-[#1f1f1f] border-white/[0.12]' : 'bg-white border-zinc-200'
            }`}
            onPointerDown={(e) => e.stopPropagation()}
            onMouseDown={(e) => e.stopPropagation()}
            onWheel={(e) => e.stopPropagation()}
        >
            {options.map((opt) => {
                const active = String(opt) === String(value);
                return (
                    <button
                        key={String(opt)}
                        type="button"
                        onClick={(e) => {
                            e.stopPropagation();
                            onChange(opt);
                            setOpen(false);
                        }}
                        className={`w-full flex items-center justify-between gap-2 px-2 py-1.5 rounded-lg text-left text-xs transition-colors ${
                            isDark
                                ? 'hover:bg-white/[0.08] text-white/80'
                                : 'hover:bg-zinc-100 text-zinc-700'
                        } ${active ? (isDark ? 'bg-white/[0.1] text-white font-medium' : 'bg-zinc-100 text-zinc-900 font-medium') : ''}`}
                    >
                        <span>{String(opt)}</span>
                        {active ? <Check size={12} className="text-emerald-500 shrink-0" /> : null}
                    </button>
                );
            })}
        </div>
    ) : null;

    const portalTarget =
        typeof document !== 'undefined'
            ? buttonRef.current?.closest('dialog') || document.body
            : null;

    if (compact) {
        return (
            <div className="inline-flex items-center gap-1.5 shrink-0" ref={rootRef} title={help}>
                <span className={`text-[11px] whitespace-nowrap ${isDark ? 'text-white/50' : 'text-zinc-500'}`}>
                    {label}
                </span>
                <div className="relative shrink-0">
                    <button
                        ref={buttonRef}
                        type="button"
                        aria-expanded={open}
                        aria-label={`${label}: ${String(value)}`}
                        onPointerDown={(e) => e.stopPropagation()}
                        onMouseDown={(e) => e.stopPropagation()}
                        onClick={(e) => {
                            e.stopPropagation();
                            setOpen((v) => !v);
                        }}
                        className={`node-dropdown-button inline-flex items-center gap-1 h-7 px-2 rounded-lg text-[11px] border whitespace-nowrap transition-colors ${
                            modified
                                ? isDark
                                    ? 'bg-white/[0.12] hover:bg-white/[0.16] text-white border-white/30 font-medium'
                                    : 'bg-zinc-900/[0.08] hover:bg-zinc-900/[0.12] text-zinc-900 border-zinc-900/30 font-medium'
                                : isDark
                                  ? 'bg-white/[0.04] hover:bg-white/[0.08] text-white/85 border-white/[0.08]'
                                  : 'bg-black/[0.03] hover:bg-black/[0.06] text-zinc-700 border-black/[0.08]'
                        }`}
                    >
                        <span className="tabular-nums">{String(value)}</span>
                        <ChevronDown size={11} className="opacity-55" />
                    </button>
                    {menu && portalTarget ? createPortal(menu, portalTarget) : null}
                </div>
            </div>
        );
    }

    return (
        <div className="flex items-center justify-between gap-3 py-1.5" ref={rootRef}>
            <span className={`text-[12px] shrink-0 ${isDark ? 'text-white' : 'text-gray-900'}`}>
                {label}
                <MjHelpTip text={help} isDark={isDark} />
            </span>
            <div className="relative shrink-0">
                <button
                    ref={buttonRef}
                    type="button"
                    aria-expanded={open}
                    onPointerDown={(e) => e.stopPropagation()}
                    onMouseDown={(e) => e.stopPropagation()}
                    onClick={(e) => {
                        e.stopPropagation();
                        setOpen((v) => !v);
                    }}
                    className={`node-dropdown-button flex items-center gap-1 px-2 py-1 rounded-md text-[11px] border whitespace-nowrap transition-colors ${
                        isDark
                            ? 'bg-white/[0.04] hover:bg-white/[0.08] text-white border-white/20'
                            : 'bg-black/[0.03] hover:bg-black/[0.06] text-gray-900 border-gray-300'
                    }`}
                >
                    <span>{String(value)}</span>
                    <ChevronDown size={11} className="opacity-60" />
                </button>
                {menu && portalTarget ? createPortal(menu, portalTarget) : null}
            </div>
        </div>
    );
}

export function MjToggleRow({
    label,
    help,
    checked,
    disabled = false,
    isDark,
    onChange,
}: {
    label: string;
    help?: string;
    checked: boolean;
    disabled?: boolean;
    isDark: boolean;
    onChange: (v: boolean) => void;
}) {
    return (
        <div className={`flex items-center justify-between gap-3 py-1.5 ${disabled ? 'opacity-45' : ''}`}>
            <span className={`text-[12px] ${isDark ? 'text-white' : 'text-gray-900'}`}>
                {label}
                <MjHelpTip text={help} isDark={isDark} />
            </span>
            <button
                type="button"
                role="switch"
                aria-checked={checked}
                disabled={disabled}
                onPointerDown={(e) => e.stopPropagation()}
                onMouseDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                    e.stopPropagation();
                    if (disabled) return;
                    onChange(!checked);
                }}
                className={`relative h-5 w-9 rounded-full transition-colors ${
                    disabled ? 'cursor-not-allowed' : ''
                } ${
                    checked ? (isDark ? 'bg-white' : 'bg-zinc-800') : isDark ? 'bg-zinc-600' : 'bg-zinc-300'
                }`}
            >
                <span
                    className={`absolute top-0.5 h-4 w-4 rounded-full shadow transition-transform ${
                        checked
                            ? `left-4 ${isDark ? 'bg-zinc-900' : 'bg-white'}`
                            : `left-0.5 ${isDark ? 'bg-zinc-300' : 'bg-white'}`
                    }`}
                />
            </button>
        </div>
    );
}

export function mjParamSliderCss(isDark: boolean): string {
    return `
        .mj-param-slider::-webkit-slider-thumb {
            -webkit-appearance: none;
            appearance: none;
            width: 12px;
            height: 12px;
            border-radius: 9999px;
            background: ${isDark ? '#fff' : '#18181b'};
            border: none;
            box-shadow: 0 0 0 1px ${isDark ? 'rgba(0,0,0,0.28)' : 'rgba(255,255,255,0.6)'};
            cursor: grab;
            margin-top: -5px;
            transition: transform 120ms ease;
        }
        .mj-param-slider--compact::-webkit-slider-thumb {
            width: 10px;
            height: 10px;
            margin-top: -4px;
        }
        .mj-param-slider:hover::-webkit-slider-thumb {
            transform: scale(1.16);
        }
        .mj-param-slider:active::-webkit-slider-thumb {
            cursor: grabbing;
            transform: scale(1.22);
        }
        .mj-param-slider::-moz-range-thumb {
            width: 12px;
            height: 12px;
            border-radius: 9999px;
            background: ${isDark ? '#fff' : '#18181b'};
            border: none;
            cursor: grab;
            transition: transform 120ms ease;
        }
        .mj-param-slider--compact::-moz-range-thumb {
            width: 10px;
            height: 10px;
        }
        .mj-param-slider:hover::-moz-range-thumb {
            transform: scale(1.16);
        }
        .mj-param-slider::-webkit-slider-runnable-track {
            height: 2px;
            background: transparent;
        }
        .mj-param-slider::-moz-range-track {
            height: 2px;
            background: transparent;
        }
    `;
}
