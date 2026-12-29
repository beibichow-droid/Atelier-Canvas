/**
 * 画布背景色取色器（向上弹出，HSV + 预设 + Hex）
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { RotateCcw, X } from 'lucide-react';
import type { Theme } from '../../types';
import { toolbarTip } from '../../utils/toolbarTip';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


const CANVAS_BG_RECENT_COLORS_KEY_LIGHT = 'qiaodoumayi_canvas_bg_recent_colors_light';
const CANVAS_BG_RECENT_COLORS_KEY_DARK = 'qiaodoumayi_canvas_bg_recent_colors_dark';

const PRESET_SWATCHES = ['#ffffff', '#000000', '#dfdfdf', '#22c55e', '#a855f7', '#e9d5ff'];

function normalizeHexColor(hex: string): string | null {
    if (typeof hex !== 'string') return null;
    const v = hex.trim().toLowerCase();
    if (!/^#[0-9a-f]{6}$/.test(v)) return null;
    return v;
}

function hexToRgb(hex: string): { r: number; g: number; b: number } | null {
    const n = normalizeHexColor(hex);
    if (!n) return null;
    return {
        r: parseInt(n.slice(1, 3), 16),
        g: parseInt(n.slice(3, 5), 16),
        b: parseInt(n.slice(5, 7), 16),
    };
}

function rgbToHex(r: number, g: number, b: number): string {
    const clamp = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
    return `#${[clamp(r), clamp(g), clamp(b)].map((x) => x.toString(16).padStart(2, '0')).join('')}`;
}

function rgbToHsv(r: number, g: number, b: number): { h: number; s: number; v: number } {
    r /= 255;
    g /= 255;
    b /= 255;
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    const d = max - min;
    let h = 0;
    if (d !== 0) {
        if (max === r) h = ((g - b) / d) % 6;
        else if (max === g) h = (b - r) / d + 2;
        else h = (r - g) / d + 4;
        h *= 60;
        if (h < 0) h += 360;
    }
    const s = max === 0 ? 0 : d / max;
    return { h, s: s * 100, v: max * 100 };
}

function hsvToRgb(h: number, s: number, v: number): { r: number; g: number; b: number } {
    s /= 100;
    v /= 100;
    const c = v * s;
    const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
    const m = v - c;
    let rp = 0;
    let gp = 0;
    let bp = 0;
    if (h < 60) {
        rp = c;
        gp = x;
    } else if (h < 120) {
        rp = x;
        gp = c;
    } else if (h < 180) {
        gp = c;
        bp = x;
    } else if (h < 240) {
        gp = x;
        bp = c;
    } else if (h < 300) {
        rp = x;
        bp = c;
    } else {
        rp = c;
        bp = x;
    }
    return {
        r: (rp + m) * 255,
        g: (gp + m) * 255,
        b: (bp + m) * 255,
    };
}

function hexToHsv(hex: string): { h: number; s: number; v: number } {
    const rgb = hexToRgb(hex);
    if (!rgb) return { h: 0, s: 0, v: 100 };
    return rgbToHsv(rgb.r, rgb.g, rgb.b);
}

function hsvToHex(h: number, s: number, v: number): string {
    const { r, g, b } = hsvToRgb(h, s, v);
    return rgbToHex(r, g, b);
}

export interface CanvasBackgroundColorPickerProps {
    isOpen: boolean;
    onClose: () => void;
    isDark: boolean;
    theme: Theme;
    color: string;
    defaultColor: string;
    onChange: (hex: string) => void;
    /** 触发按钮容器，点击时不视为外部关闭 */
    anchorRef?: React.RefObject<HTMLElement | null>;
}

export const CanvasBackgroundColorPicker: React.FC<CanvasBackgroundColorPickerProps> = ({
    isOpen,
    onClose,
    isDark,
    theme,
    color,
    defaultColor,
    onChange,
    anchorRef,
}) => {
    useUiLanguage();
    const resolvedColor = normalizeHexColor(color) ?? normalizeHexColor(defaultColor) ?? '#dfdfdf';
    const [hsv, setHsv] = useState(() => hexToHsv(resolvedColor));
    const [hexInput, setHexInput] = useState(resolvedColor.replace('#', '').toUpperCase());
    const [recentColors, setRecentColors] = useState<string[]>([]);
    const svRef = useRef<HTMLDivElement>(null);
    const draggingSvRef = useRef(false);
    const pendingColorRef = useRef<string | null>(null);

    const recentStorageKey = theme === 'dark' ? CANVAS_BG_RECENT_COLORS_KEY_DARK : CANVAS_BG_RECENT_COLORS_KEY_LIGHT;

    const addRecentColor = useCallback(
        (hex: string) => {
            const normalized = normalizeHexColor(hex);
            if (!normalized) return;
            setRecentColors((prev) => {
                const next = [normalized, ...prev.filter((c) => c !== normalized)].slice(0, 5);
                try {
                    localStorage.setItem(recentStorageKey, JSON.stringify(next));
                } catch {}
                return next;
            });
        },
        [recentStorageKey],
    );

    const commitPending = useCallback(() => {
        const pending = pendingColorRef.current;
        if (!pending) return;
        addRecentColor(pending);
        pendingColorRef.current = null;
    }, [addRecentColor]);

    const applyHex = useCallback(
        (hex: string, trackRecent = false) => {
            const normalized = normalizeHexColor(hex);
            if (!normalized) return;
            setHsv(hexToHsv(normalized));
            setHexInput(normalized.replace('#', '').toUpperCase());
            onChange(normalized);
            if (trackRecent) {
                pendingColorRef.current = normalized;
            }
        },
        [onChange],
    );

    const applyHsv = useCallback(
        (next: { h: number; s: number; v: number }, trackRecent = false) => {
            const hex = hsvToHex(next.h, next.s, next.v);
            setHsv(next);
            setHexInput(hex.replace('#', '').toUpperCase());
            onChange(hex);
            if (trackRecent) pendingColorRef.current = hex;
        },
        [onChange],
    );

    useEffect(() => {
        if (!isOpen) return;
        const n = normalizeHexColor(color) ?? normalizeHexColor(defaultColor) ?? '#dfdfdf';
        setHsv(hexToHsv(n));
        setHexInput(n.replace('#', '').toUpperCase());
    }, [isOpen, color, defaultColor]);

    useEffect(() => {
        try {
            const raw = localStorage.getItem(recentStorageKey);
            const parsed = raw ? JSON.parse(raw) : [];
            if (!Array.isArray(parsed)) {
                setRecentColors([]);
                return;
            }
            setRecentColors(
                parsed
                    .map((x) => normalizeHexColor(String(x || '')))
                    .filter((x): x is string => !!x)
                    .slice(0, 5),
            );
        } catch {
            setRecentColors([]);
        }
    }, [recentStorageKey]);

    useEffect(() => {
        if (!isOpen) return;
        const onDoc = (e: MouseEvent) => {
            const target = e.target;
            if (!(target instanceof Node)) return;
            if (svRef.current?.contains(target)) return;
            if (anchorRef?.current?.contains(target)) return;
            const pop = document.getElementById('canvas-bg-color-picker-pop');
            if (pop?.contains(target)) return;
            commitPending();
            onClose();
        };
        document.addEventListener('mousedown', onDoc, true);
        return () => document.removeEventListener('mousedown', onDoc, true);
    }, [isOpen, onClose, commitPending, anchorRef]);

    useEffect(() => {
        if (!draggingSvRef.current) return;
        const onMove = (e: MouseEvent) => {
            if (!svRef.current) return;
            const rect = svRef.current.getBoundingClientRect();
            const x = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
            const y = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
            applyHsv({ h: hsv.h, s: x * 100, v: (1 - y) * 100 }, true);
        };
        const onUp = () => {
            draggingSvRef.current = false;
            commitPending();
        };
        document.addEventListener('mousemove', onMove);
        document.addEventListener('mouseup', onUp);
        return () => {
            document.removeEventListener('mousemove', onMove);
            document.removeEventListener('mouseup', onUp);
        };
    }, [applyHsv, commitPending, hsv.h]);

    if (!isOpen) return null;

    const hueRgb = hsvToRgb(hsv.h, 100, 100);
    const hueColor = rgbToHex(hueRgb.r, hueRgb.g, hueRgb.b);
    const svX = hsv.s / 100;
    const svY = 1 - hsv.v / 100;

    return (
        <div
            id="canvas-bg-color-picker-pop"
            className={`absolute bottom-full left-0 mb-2 w-[220px] rounded-xl border shadow-xl z-[200] overflow-hidden ${
                isDark ? 'bg-zinc-900 border-zinc-700' : 'bg-white border-zinc-200'
            }`}
            onMouseDown={(e) => e.stopPropagation()}
            role="dialog"
            aria-label={tUi("画布背景色")}
        >
            <div
                className={`flex items-center justify-between px-3 py-2 border-b ${
                    isDark ? 'border-zinc-800' : 'border-zinc-100'
                }`}
            >
                <span className={`text-xs font-medium ${isDark ? 'text-zinc-200' : 'text-zinc-800'}`}>{tUi("画布背景色")}</span>
                <button
                    type="button"
                    onClick={() => {
                        commitPending();
                        onClose();
                    }}
                    className={`p-0.5 rounded transition-colors ${
                        isDark ? 'text-zinc-500 hover:text-zinc-200 hover:bg-zinc-800' : 'text-zinc-400 hover:text-zinc-700 hover:bg-zinc-100'
                    }`}
                    aria-label={tUi("关闭")}
                >
                    <X size={14} />
                </button>
            </div>

            <div className="p-3 flex flex-col gap-2.5">
                <div
                    ref={svRef}
                    className="relative h-[120px] w-full rounded-lg cursor-crosshair overflow-hidden"
                    style={{ backgroundColor: hueColor }}
                    onMouseDown={(e) => {
                        e.preventDefault();
                        draggingSvRef.current = true;
                        if (!svRef.current) return;
                        const rect = svRef.current.getBoundingClientRect();
                        const x = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
                        const y = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
                        applyHsv({ h: hsv.h, s: x * 100, v: (1 - y) * 100 }, true);
                    }}
                >
                    <div className="absolute inset-0 bg-gradient-to-r from-white to-transparent" />
                    <div className="absolute inset-0 bg-gradient-to-t from-black to-transparent" />
                    <div
                        className="absolute w-3.5 h-3.5 rounded-full border-2 border-white shadow-md pointer-events-none -translate-x-1/2 -translate-y-1/2"
                        style={{
                            left: `${svX * 100}%`,
                            top: `${svY * 100}%`,
                            backgroundColor: resolvedColor,
                        }}
                    />
                </div>

                <input
                    type="range"
                    min={0}
                    max={360}
                    value={Math.round(hsv.h)}
                    onChange={(e) => applyHsv({ ...hsv, h: Number(e.target.value) }, true)}
                    onMouseUp={commitPending}
                    onTouchEnd={commitPending}
                    className="w-full h-2 rounded-full appearance-none cursor-pointer"
                    style={{
                        background:
                            'linear-gradient(to right, #f00, #ff0, #0f0, #0ff, #00f, #f0f, #f00)',
                    }}
                    aria-label={tUi("色相")}
                />

                <div className="flex items-center gap-1.5 flex-wrap">
                    {[defaultColor, ...PRESET_SWATCHES.filter((c) => c !== defaultColor)].slice(0, 6).map((hex) => {
                        const active = normalizeHexColor(hex) === normalizeHexColor(resolvedColor);
                        return (
                            <button
                                key={hex}
                                type="button"
                                title={hex}
                                onClick={() => {
                                    applyHex(hex, true);
                                    commitPending();
                                }}
                                className={`w-6 h-6 rounded-full border-2 transition-transform hover:scale-105 ${
                                    active
                                        ? 'border-blue-500 ring-2 ring-blue-500/30'
                                        : isDark
                                          ? 'border-zinc-600'
                                          : 'border-zinc-300'
                                }`}
                                style={{ backgroundColor: hex }}
                            />
                        );
                    })}
                </div>

                {recentColors.length > 0 && (
                    <div className="flex items-center gap-1.5">
                        {recentColors.map((hex) => (
                            <button
                                key={hex}
                                type="button"
                                title={hex}
                                onClick={() => applyHex(hex, true)}
                                className={`w-5 h-5 rounded-full border shrink-0 hover:scale-105 transition-transform ${
                                    isDark ? 'border-zinc-600' : 'border-zinc-300'
                                }`}
                                style={{ backgroundColor: hex }}
                            />
                        ))}
                    </div>
                )}

                <div className="flex items-center gap-2">
                    <div
                        className={`flex-1 flex items-center gap-1 px-2 py-1.5 rounded-lg text-xs font-mono ${
                            isDark ? 'bg-zinc-800 text-zinc-200' : 'bg-zinc-100 text-zinc-800'
                        }`}
                    >
                        <span className={isDark ? 'text-zinc-500' : 'text-zinc-400'}>#</span>
                        <input
                            type="text"
                            maxLength={6}
                            value={hexInput}
                            onChange={(e) => {
                                const raw = e.target.value.replace(/[^0-9a-fA-F]/g, '').slice(0, 6);
                                setHexInput(raw.toUpperCase());
                                if (raw.length === 6) applyHex(`#${raw}`, true);
                            }}
                            onBlur={() => {
                                if (hexInput.length === 6) applyHex(`#${hexInput}`, true);
                                else setHexInput(resolvedColor.replace('#', '').toUpperCase());
                                commitPending();
                            }}
                            className="flex-1 min-w-0 bg-transparent outline-none uppercase"
                            aria-label={tUi("Hex 颜色值")}
                        />
                    </div>
                    <button
                        type="button"
                        title={toolbarTip('恢复当前主题下的默认画布底色')}
                        onClick={() => {
                            applyHex(defaultColor, true);
                            commitPending();
                        }}
                        className={`p-1.5 rounded-lg shrink-0 transition-colors ${
                            isDark
                                ? 'text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800'
                                : 'text-zinc-500 hover:text-zinc-800 hover:bg-zinc-200'
                        }`}
                    >
                        <RotateCcw size={14} />
                    </button>
                </div>
            </div>
        </div>
    );
};
