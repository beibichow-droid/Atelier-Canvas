/**
 * 画布背景色取色器 — 参考设计稿：标题栏 + SV 色板 + 色相滑条 + 预设 + Hex
 */

import React, { useState, useRef, useEffect, useLayoutEffect, useCallback, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { X, RotateCcw } from 'lucide-react';
import type { Theme } from '../../types';
import { CANVAS_BG_COLOR_DEFAULT_DARK, CANVAS_BG_COLOR_DEFAULT_LIGHT } from '../../constants/canvasBackground';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


const CANVAS_BG_RECENT_COLORS_KEY_LIGHT = 'qiaodoumayi_canvas_bg_recent_colors_light';
const CANVAS_BG_RECENT_COLORS_KEY_DARK = 'qiaodoumayi_canvas_bg_recent_colors_dark';

const LIGHT_PRESETS = ['#dfdfdf', '#ffffff', '#18181b', '#86efac', '#c4b5fd', '#ede9fe'] as const;
const DARK_PRESETS = ['#000000', '#09090b', '#18181b', '#27272a', '#14532d', '#312e81'] as const;

function normalizeHexColor(hex: string): string | null {
    if (typeof hex !== 'string') return null;
    const v = hex.trim().toLowerCase().replace(/^#/, '');
    if (/^[0-9a-f]{3}$/.test(v)) return `#${v[0]}${v[0]}${v[1]}${v[1]}${v[2]}${v[2]}`;
    if (!/^[0-9a-f]{6}$/.test(v)) return null;
    return `#${v}`;
}

function formatHexDisplay(hex: string): string {
    const n = normalizeHexColor(hex);
    if (!n) return '# ------';
    return `# ${n.slice(1).toUpperCase()}`;
}

function hexToRgb(hex: string): { r: number; g: number; b: number } | null {
    const n = normalizeHexColor(hex);
    if (!n) return null;
    const v = n.slice(1);
    return {
        r: parseInt(v.slice(0, 2), 16),
        g: parseInt(v.slice(2, 4), 16),
        b: parseInt(v.slice(4, 6), 16),
    };
}

function rgbToHex(r: number, g: number, b: number): string {
    const clamp = (n: number) => Math.max(0, Math.min(255, Math.round(n)));
    return `#${[clamp(r), clamp(g), clamp(b)].map((c) => c.toString(16).padStart(2, '0')).join('')}`;
}

function rgbToHsv(r: number, g: number, b: number): { h: number; s: number; v: number } {
    const rn = r / 255;
    const gn = g / 255;
    const bn = b / 255;
    const max = Math.max(rn, gn, bn);
    const min = Math.min(rn, gn, bn);
    const d = max - min;
    let h = 0;
    if (d !== 0) {
        if (max === rn) h = ((gn - bn) / d) % 6;
        else if (max === gn) h = (bn - rn) / d + 2;
        else h = (rn - gn) / d + 4;
        h *= 60;
        if (h < 0) h += 360;
    }
    const s = max === 0 ? 0 : d / max;
    return { h, s, v: max };
}

function hsvToRgb(h: number, s: number, v: number): { r: number; g: number; b: number } {
    const c = v * s;
    const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
    const m = v - c;
    let rn = 0;
    let gn = 0;
    let bn = 0;
    if (h < 60) [rn, gn, bn] = [c, x, 0];
    else if (h < 120) [rn, gn, bn] = [x, c, 0];
    else if (h < 180) [rn, gn, bn] = [0, c, x];
    else if (h < 240) [rn, gn, bn] = [0, x, c];
    else if (h < 300) [rn, gn, bn] = [x, 0, c];
    else [rn, gn, bn] = [c, 0, x];
    return {
        r: (rn + m) * 255,
        g: (gn + m) * 255,
        b: (bn + m) * 255,
    };
}

function hexToHsv(hex: string): { h: number; s: number; v: number } {
    const rgb = hexToRgb(hex);
    if (!rgb) return { h: 0, s: 0, v: 1 };
    return rgbToHsv(rgb.r, rgb.g, rgb.b);
}

function hsvToHex(h: number, s: number, v: number): string {
    const { r, g, b } = hsvToRgb(h, s, v);
    return rgbToHex(r, g, b);
}

interface CanvasBackgroundColorPickerProps {
    isDark: boolean;
    theme?: Theme;
    canvasBackgroundColor: string;
    canvasBackgroundDefaultHex?: string;
    onCanvasBackgroundColorChange: (hex: string) => void;
    /** 弹层向上弹出（视口条）或向下（顶栏） */
    placement?: 'above' | 'below';
    /** 视口条 fast-tooltip 文案 */
    dataTip?: string;
    title?: string;
    triggerLabel?: string;
    pressed?: boolean;
    size?: 'sm' | 'md';
    /** 弹层水平对齐；功能面板右侧色点用 right */
    popupAlign?: 'left' | 'right';
    /** 挂到 body，避免 overflow 容器裁切 */
    portal?: boolean;
    presets?: readonly string[];
    recentStorageKey?: string;
}

export const CanvasBackgroundColorPicker: React.FC<CanvasBackgroundColorPickerProps> = ({
    isDark,
    theme,
    canvasBackgroundColor,
    canvasBackgroundDefaultHex,
    onCanvasBackgroundColorChange,
    placement = 'above',
    dataTip,
    title = '画布背景色',
    triggerLabel,
    pressed,
    size = 'sm',
    popupAlign = 'left',
    portal = false,
    presets: presetsProp,
    recentStorageKey: recentStorageKeyProp,
}) => {
    useUiLanguage();
    const [menuOpen, setMenuOpen] = useState(false);
    const menuRef = useRef<HTMLDivElement>(null);
    const popupRef = useRef<HTMLDivElement>(null);
    const [portalStyle, setPortalStyle] = useState<React.CSSProperties>({});
    const svRef = useRef<HTMLDivElement>(null);
    const hueRef = useRef<HTMLDivElement>(null);
    const [hsv, setHsv] = useState({ h: 0, s: 0, v: 1 });
    const hsvRef = useRef(hsv);
    hsvRef.current = hsv;
    const [hexInput, setHexInput] = useState('');
    const dragRef = useRef<'sv' | 'hue' | null>(null);
    const lastCommittedRef = useRef<string | null>(null);

    const defaultResolved =
        canvasBackgroundDefaultHex ?? (isDark ? CANVAS_BG_COLOR_DEFAULT_DARK : CANVAS_BG_COLOR_DEFAULT_LIGHT);
    const resolvedTheme = theme ?? (isDark ? 'dark' : 'light');
    const recentStorageKey =
        recentStorageKeyProp ??
        (resolvedTheme === 'dark' ? CANVAS_BG_RECENT_COLORS_KEY_DARK : CANVAS_BG_RECENT_COLORS_KEY_LIGHT);

    const resolvedBgColor = /^#[0-9a-fA-F]{6}$/.test(canvasBackgroundColor)
        ? canvasBackgroundColor.toLowerCase()
        : defaultResolved;

    const presets = presetsProp ?? (resolvedTheme === 'dark' ? DARK_PRESETS : LIGHT_PRESETS);

    const syncFromHex = useCallback((hex: string) => {
        const n = normalizeHexColor(hex) ?? defaultResolved;
        const nextHsv = hexToHsv(n);
        setHsv(nextHsv);
        setHexInput(formatHexDisplay(n));
    }, [defaultResolved]);

    const applyColor = useCallback(
        (hex: string) => {
            const n = normalizeHexColor(hex);
            if (!n) return;
            onCanvasBackgroundColorChange(n);
            lastCommittedRef.current = n;
            syncFromHex(n);
        },
        [onCanvasBackgroundColorChange, syncFromHex],
    );

    const applyHsv = useCallback(
        (next: { h: number; s: number; v: number }) => {
            setHsv(next);
            const hex = hsvToHex(next.h, next.s, next.v);
            setHexInput(formatHexDisplay(hex));
            onCanvasBackgroundColorChange(hex);
            lastCommittedRef.current = hex;
        },
        [onCanvasBackgroundColorChange],
    );

    const applyHsvPartial = useCallback(
        (patch: Partial<{ h: number; s: number; v: number }>) => {
            applyHsv({ ...hsvRef.current, ...patch });
        },
        [applyHsv],
    );

    const addRecentColor = useCallback(
        (hex: string) => {
            const normalized = normalizeHexColor(hex);
            if (!normalized) return;
            try {
                const raw = localStorage.getItem(recentStorageKey);
                const parsed = raw ? JSON.parse(raw) : [];
                const prev = Array.isArray(parsed) ? parsed : [];
                const next = [normalized, ...prev.filter((c: string) => c !== normalized)].slice(0, 5);
                localStorage.setItem(recentStorageKey, JSON.stringify(next));
            } catch {
                /* ignore */
            }
        },
        [recentStorageKey],
    );

    const closeMenu = useCallback(() => {
        if (lastCommittedRef.current) {
            addRecentColor(lastCommittedRef.current);
        }
        setMenuOpen(false);
    }, [addRecentColor]);

    useEffect(() => {
        if (menuOpen) {
            syncFromHex(resolvedBgColor);
            lastCommittedRef.current = resolvedBgColor;
        }
    }, [menuOpen, resolvedBgColor, syncFromHex]);

    useEffect(() => {
        if (!menuOpen) return;
        const onDoc = (e: MouseEvent) => {
            const target = e.target as Node;
            if (menuRef.current?.contains(target) || popupRef.current?.contains(target)) return;
            closeMenu();
        };
        document.addEventListener('mousedown', onDoc, true);
        return () => document.removeEventListener('mousedown', onDoc, true);
    }, [menuOpen, closeMenu]);

    const updateSvFromPointer = useCallback(
        (clientX: number, clientY: number) => {
            const el = svRef.current;
            if (!el) return;
            const rect = el.getBoundingClientRect();
            const s = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
            const v = Math.max(0, Math.min(1, 1 - (clientY - rect.top) / rect.height));
            applyHsvPartial({ s, v });
        },
        [applyHsvPartial],
    );

    const updateHueFromPointer = useCallback(
        (clientX: number) => {
            const el = hueRef.current;
            if (!el) return;
            const rect = el.getBoundingClientRect();
            const h = Math.max(0, Math.min(360, ((clientX - rect.left) / rect.width) * 360));
            applyHsvPartial({ h });
        },
        [applyHsvPartial],
    );

    useEffect(() => {
        const onMove = (e: MouseEvent) => {
            if (dragRef.current === 'sv') updateSvFromPointer(e.clientX, e.clientY);
            if (dragRef.current === 'hue') updateHueFromPointer(e.clientX);
        };
        const onUp = () => {
            dragRef.current = null;
        };
        document.addEventListener('mousemove', onMove);
        document.addEventListener('mouseup', onUp);
        return () => {
            document.removeEventListener('mousemove', onMove);
            document.removeEventListener('mouseup', onUp);
        };
    }, [updateSvFromPointer, updateHueFromPointer]);

    const svHandleStyle = useMemo(
        () => ({
            left: `${hsv.s * 100}%`,
            top: `${(1 - hsv.v) * 100}%`,
        }),
        [hsv.s, hsv.v],
    );

    const hueHandleLeft = `${(hsv.h / 360) * 100}%`;

    const huePureColor = `hsl(${hsv.h}, 100%, 50%)`;

    const handleHexInputChange = (raw: string) => {
        setHexInput(raw);
        const cleaned = raw.replace(/\s/g, '');
        const n = normalizeHexColor(cleaned.startsWith('#') ? cleaned : `#${cleaned}`);
        // 三位简写等确认后再展开，避免输入六位颜色时在第三位重写光标和文本。
        if (n && cleaned.replace(/^#/, '').length === 6) applyColor(n);
    };

    const popupPositionClass =
        placement === 'above'
            ? popupAlign === 'right'
                ? 'bottom-full right-0 mb-2.5'
                : 'bottom-full left-0 mb-2.5'
            : popupAlign === 'right'
              ? 'top-full right-0 mt-2.5'
              : 'top-full left-0 mt-2.5';

    const updatePortalPosition = useCallback(() => {
        const el = menuRef.current;
        if (!el) return;
        const rect = el.getBoundingClientRect();
        const width = 272;
        const gap = 10;
        const approxH = 360;
        let left = popupAlign === 'right' ? rect.right - width : rect.left;
        left = Math.min(Math.max(8, left), window.innerWidth - width - 8);
        let placeAbove = placement === 'above';
        if (placeAbove && rect.top < approxH + gap && window.innerHeight - rect.bottom > rect.top) {
            placeAbove = false;
        } else if (!placeAbove && window.innerHeight - rect.bottom < approxH + gap && rect.top > window.innerHeight - rect.bottom) {
            placeAbove = true;
        }
        setPortalStyle({
            position: 'fixed',
            left,
            top: placeAbove ? rect.top - gap : rect.bottom + gap,
            transform: placeAbove ? 'translateY(-100%)' : undefined,
            // 高于侧栏悬停展开层（.studio-sidebar-slot 为 220），避免面板被盖住
            zIndex: 320,
        });
    }, [placement, popupAlign]);

    useLayoutEffect(() => {
        if (!menuOpen || !portal) return;
        updatePortalPosition();
        window.addEventListener('resize', updatePortalPosition);
        document.addEventListener('scroll', updatePortalPosition, true);
        return () => {
            window.removeEventListener('resize', updatePortalPosition);
            document.removeEventListener('scroll', updatePortalPosition, true);
        };
    }, [menuOpen, portal, updatePortalPosition]);

    const popup = menuOpen ? (
                <div
                    ref={popupRef}
                    data-canvas-bg-picker-portal={portal ? '' : undefined}
                    className={`${portal ? 'nodrag nopan nowheel' : `absolute z-[210] nodrag nopan nowheel ${popupPositionClass}`} w-[272px] rounded-2xl border shadow-[0_8px_30px_rgba(0,0,0,0.12)] overflow-hidden ${
                        isDark ? 'bg-zinc-900 border-zinc-700' : 'bg-white border-zinc-200/80'
                    }`}
                    style={portal ? portalStyle : undefined}
                    onMouseDown={(e) => e.stopPropagation()}
                    onWheel={(e) => e.stopPropagation()}
                    role="dialog"
                    aria-label={title}
                >
                    {/* 标题栏 */}
                    <div className="flex items-center justify-between px-4 pt-3.5 pb-2.5">
                        <span className={`text-sm font-medium ${isDark ? 'text-zinc-100' : 'text-zinc-900'}`}>
                            {title}
                        </span>
                        <button
                            type="button"
                            onClick={() => closeMenu()}
                            className={`p-0.5 rounded-md transition-colors ${
                                isDark
                                    ? 'text-zinc-500 hover:text-zinc-300 hover:bg-zinc-800'
                                    : 'text-zinc-400 hover:text-zinc-700 hover:bg-zinc-100'
                            }`}
                            aria-label={tUi("关闭")}
                        >
                            <X size={16} strokeWidth={1.75} />
                        </button>
                    </div>
                    <div className={`mx-4 border-b ${isDark ? 'border-zinc-800' : 'border-zinc-100'}`} />

                    <div className="px-4 pt-3 pb-4 flex flex-col gap-3">
                        {/* SV 色板 */}
                        <div
                            ref={svRef}
                            className="relative w-full h-[148px] rounded-lg cursor-crosshair select-none overflow-hidden"
                            style={{
                                background: `linear-gradient(to bottom, transparent, #000), linear-gradient(to right, #fff, ${huePureColor})`,
                            }}
                            onMouseDown={(e) => {
                                e.preventDefault();
                                dragRef.current = 'sv';
                                updateSvFromPointer(e.clientX, e.clientY);
                            }}
                        >
                            <div
                                className="absolute w-3.5 h-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow-[0_0_0_1px_rgba(0,0,0,0.15)] pointer-events-none"
                                style={svHandleStyle}
                            />
                        </div>

                        {/* 色相滑条 */}
                        <div
                            ref={hueRef}
                            className="relative w-full h-3 rounded-full cursor-pointer select-none"
                            style={{
                                background:
                                    'linear-gradient(to right, #ff0000, #ffff00, #00ff00, #00ffff, #0000ff, #ff00ff, #ff0000)',
                            }}
                            onMouseDown={(e) => {
                                e.preventDefault();
                                dragRef.current = 'hue';
                                updateHueFromPointer(e.clientX);
                            }}
                        >
                            <div
                                className="absolute top-1/2 w-3.5 h-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-blue-500 border-2 border-white shadow-[0_0_0_1px_rgba(0,0,0,0.12)] pointer-events-none"
                                style={{ left: hueHandleLeft }}
                            />
                        </div>

                        {/* 预设色块 */}
                        <div className="flex items-center justify-between gap-1">
                            {presets.map((hex) => {
                                const selected =
                                    normalizeHexColor(resolvedBgColor) === normalizeHexColor(hex);
                                return (
                                    <button
                                        key={hex}
                                        type="button"
                                        title={hex}
                                        onClick={() => applyColor(hex)}
                                        className={`w-7 h-7 rounded-full shrink-0 transition-transform hover:scale-105 ${
                                            selected ? 'ring-2 ring-blue-500 ring-offset-1' : ''
                                        } ${isDark ? 'ring-offset-zinc-900' : 'ring-offset-white'}`}
                                        style={{ backgroundColor: hex }}
                                    />
                                );
                            })}
                        </div>

                        {/* Hex + 重置 */}
                        <div className="flex items-center gap-2">
                            <input
                                type="text"
                                aria-label={tUi('颜色值')}
                                value={hexInput}
                                onChange={(e) => handleHexInputChange(e.target.value)}
                                onBlur={() => applyColor(hexInput.replace(/\s/g, ''))}
                                onKeyDown={(e) => {
                                    if (e.key !== 'Enter') return;
                                    e.preventDefault();
                                    applyColor(hexInput.replace(/\s/g, ''));
                                }}
                                className={`flex-1 min-w-0 h-9 px-3 rounded-lg text-sm font-mono tracking-wide border outline-none transition-colors ${
                                    isDark
                                        ? 'bg-zinc-800 border-zinc-700 text-zinc-200 focus:border-blue-500'
                                        : 'bg-zinc-100 border-transparent text-zinc-800 focus:border-blue-400'
                                }`}
                                spellCheck={false}
                            />
                            <button
                                type="button"
                                onClick={() => applyColor(defaultResolved)}
                                className={`shrink-0 w-9 h-9 flex items-center justify-center rounded-lg transition-colors ${
                                    isDark
                                        ? 'text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800'
                                        : 'text-zinc-500 hover:text-zinc-800 hover:bg-zinc-100'
                                }`}
                                title={tUi("恢复默认")}
                            >
                                <RotateCcw size={16} strokeWidth={1.75} />
                            </button>
                        </div>
                    </div>
                </div>
    ) : null;

    return (
        <div
            ref={menuRef}
            onKeyDown={(e) => {
                if (!menuOpen || e.key !== 'Escape') return;
                e.preventDefault();
                e.stopPropagation();
                closeMenu();
                menuRef.current?.querySelector('button')?.focus();
            }}
            className={`relative flex items-center justify-center shrink-0 ${
                triggerLabel ? '' : size === 'md' ? 'w-6 h-6' : 'w-4 h-4'
            }`}
        >
            <button
                type="button"
                onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setMenuOpen((o) => !o);
                }}
                className={`flex items-center justify-center p-0 border-0 bg-transparent cursor-pointer rounded-full outline-none transition-opacity ${
                    triggerLabel ? 'gap-2 px-3 h-8' : size === 'md' ? 'w-6 h-6' : 'w-4 h-4'
                } ${menuOpen ? 'opacity-100' : 'opacity-90 hover:opacity-100'}`}
                aria-expanded={menuOpen}
                aria-pressed={pressed}
                aria-haspopup="dialog"
                aria-label={title}
                {...(dataTip ? { 'data-tip': dataTip } : {})}
            >
                <span
                    className={`block rounded-full border box-border ${
                        size === 'md' ? 'w-5 h-5' : 'w-3.5 h-3.5'
                    } ${isDark ? 'border-zinc-400' : 'border-zinc-600'} ${
                        menuOpen ? 'outline outline-2 outline-blue-500 outline-offset-0' : ''
                    }`}
                    style={{ backgroundColor: resolvedBgColor }}
                />
                {triggerLabel}
            </button>
            {portal
                ? popup && typeof document !== 'undefined'
                    ? createPortal(popup, document.body)
                    : null
                : popup}
        </div>
    );
};
