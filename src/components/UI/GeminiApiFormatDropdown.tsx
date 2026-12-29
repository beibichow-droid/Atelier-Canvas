import React, { useCallback, useLayoutEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown } from 'lucide-react';
import { scrollDropdownMenuToSelected, DROPDOWN_OPTION_SELECTED_ATTR } from '../../utils/dropdownScrollToSelected';
import { truncateLabelHead3 } from '../../config/api.constants';
import type { GeminiChatApiFormat } from '../../utils/geminiChatApi';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


const GEMINI_API_FORMAT_OPTIONS: { id: GeminiChatApiFormat; label: string; shortLabel: string }[] = [
    { id: 'openai', label: 'OpenAI兼容', shortLabel: '兼容' },
    { id: 'gemini-official', label: 'Gemini官方', shortLabel: '官方' },
];

const MENU_MIN_WIDTH: Record<string, number> = {
    'w-44': 176,
    'w-48': 192,
};

function resolveMenuMinWidth(menuClassName: string, buttonWidth: number): number {
    for (const [cls, width] of Object.entries(MENU_MIN_WIDTH)) {
        if (menuClassName.includes(cls)) return Math.max(buttonWidth, width);
    }
    return Math.max(buttonWidth, 192);
}

export interface GeminiApiFormatDropdownProps {
    nodeId: string;
    dropdownType: string;
    value: GeminiChatApiFormat;
    isDark: boolean;
    activeDropdown: { nodeId: string; type: string } | null;
    setActiveDropdown: React.Dispatch<React.SetStateAction<{ nodeId: string; type: string } | null>>;
    onSelect: (format: GeminiChatApiFormat) => void;
    buttonClassName?: string;
    menuClassName?: string;
    /** above：向上；below：向下；auto：按视口空间自动。底栏默认向上。 */
    menuPlacement?: 'above' | 'below' | 'auto';
    menuZIndex?: number;
    buttonVariant?: 'default' | 'bare';
    /** 按钮文案只保留开头若干字 + ...，菜单仍显示全称 */
    truncateHeadLen?: number;
}

/** Gemini API 格式选择：OpenAI 兼容 / Gemini 官方 */
export function GeminiApiFormatDropdown({
    nodeId,
    dropdownType,
    value,
    isDark,
    activeDropdown,
    setActiveDropdown,
    onSelect,
    buttonClassName = '',
    menuClassName = 'w-44',
    menuPlacement = 'above',
    menuZIndex = 9999,
    buttonVariant = 'default',
    truncateHeadLen,
}: GeminiApiFormatDropdownProps) {
    useUiLanguage();
    const isOpen = activeDropdown?.nodeId === nodeId && activeDropdown.type === dropdownType;
    const selected = GEMINI_API_FORMAT_OPTIONS.find((o) => o.id === value) ?? GEMINI_API_FORMAT_OPTIONS[0];
    const fullButtonLabel = buttonVariant === 'bare' ? selected.shortLabel : selected.label;
    const buttonLabel =
        truncateHeadLen && buttonVariant !== 'bare'
            ? truncateLabelHead3(fullButtonLabel, truncateHeadLen)
            : fullButtonLabel;
    const buttonRef = useRef<HTMLButtonElement>(null);
    const menuRef = useRef<HTMLDivElement>(null);
    const placementRef = useRef<'below' | 'above'>('above');
    const menuMinWidthRef = useRef(176);

    const lockPlacement = useCallback(() => {
        const btn = buttonRef.current;
        if (!btn || typeof window === 'undefined') return;

        const rect = btn.getBoundingClientRect();
        const gap = 4;
        const viewportPad = 8;
        const estimatedMenuHeight = GEMINI_API_FORMAT_OPTIONS.length * 34 + 16;
        const spaceBelow = window.innerHeight - rect.bottom - gap - viewportPad;
        const spaceAbove = rect.top - gap - viewportPad;
        if (menuPlacement === 'below') {
            placementRef.current = 'below';
        } else if (menuPlacement === 'above') {
            placementRef.current = 'above';
        } else {
            placementRef.current =
                spaceBelow >= estimatedMenuHeight || spaceBelow >= spaceAbove ? 'below' : 'above';
        }
        menuMinWidthRef.current = resolveMenuMinWidth(menuClassName, rect.width);
    }, [menuClassName, menuPlacement]);

    const syncMenuPosition = useCallback(() => {
        const btn = buttonRef.current;
        const menu = menuRef.current;
        if (!btn || !menu || typeof window === 'undefined') return;

        const rect = btn.getBoundingClientRect();
        const gap = 4;
        const viewportPad = 8;
        const openBelow = placementRef.current === 'below';

        menu.style.position = 'fixed';
        menu.style.left = `${rect.left}px`;
        menu.style.minWidth = `${menuMinWidthRef.current}px`;
        menu.style.maxWidth = 'calc(100vw - 16px)';
        menu.style.zIndex = String(menuZIndex);
        menu.style.visibility = 'visible';

        if (openBelow) {
            menu.style.top = `${rect.bottom + gap}px`;
            menu.style.bottom = '';
            menu.style.maxHeight = `${Math.max(window.innerHeight - rect.bottom - gap - viewportPad, 120)}px`;
        } else {
            menu.style.top = '';
            menu.style.bottom = `${window.innerHeight - rect.top + gap}px`;
            menu.style.maxHeight = `${Math.max(rect.top - gap - viewportPad, 120)}px`;
        }
    }, [menuZIndex]);

    useLayoutEffect(() => {
        if (!isOpen) return;
        lockPlacement();
        syncMenuPosition();
        scrollDropdownMenuToSelected(menuRef.current);
        let rafId = 0;
        const tick = () => {
            syncMenuPosition();
            rafId = requestAnimationFrame(tick);
        };
        rafId = requestAnimationFrame(tick);
        return () => cancelAnimationFrame(rafId);
    }, [isOpen, lockPlacement, syncMenuPosition, value]);

    const menuContent = isOpen ? (
        <div
            ref={menuRef}
            className={`node-dropdown-menu rounded-xl shadow-xl p-1.5 border overflow-y-auto scrollbar-hide ${
                isDark ? 'bg-[#1f1f1f] border-zinc-700' : 'bg-white border-zinc-200'
            }`}
            style={{ position: 'fixed', visibility: 'hidden', zIndex: menuZIndex }}
            onMouseDown={(e) => e.stopPropagation()}
            onWheel={(e) => e.stopPropagation()}
        >
            {GEMINI_API_FORMAT_OPTIONS.map((opt) => (
                <button
                    key={opt.id}
                    type="button"
                    {...(value === opt.id ? { [DROPDOWN_OPTION_SELECTED_ATTR]: 'true' as const } : {})}
                    onClick={(e) => {
                        e.stopPropagation();
                        onSelect(opt.id);
                        setActiveDropdown(null);
                    }}
                    className={`w-full flex items-center px-2 py-1.5 rounded-lg text-left text-xs transition-colors ${
                        isDark
                            ? 'hover:bg-zinc-800/90 text-zinc-300'
                            : 'hover:bg-zinc-100 text-zinc-700'
                    } ${value === opt.id ? (isDark ? 'bg-zinc-800 text-white' : 'bg-zinc-100 text-zinc-900') : ''}`}
                >
                    <span className="font-medium whitespace-nowrap">{tUi(opt.label)}</span>
                </button>
            ))}
        </div>
    ) : null;

    return (
        <div className="relative overflow-visible shrink-0" data-model-select-area>
            <button
                ref={buttonRef}
                type="button"
                title={tUi("Gemini 请求格式：OpenAI 兼容（/v1/chat/completions）或官方（/v1beta/models/...:generateContent）")}
                onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setActiveDropdown(isOpen ? null : { nodeId, type: dropdownType });
                }}
                onMouseDown={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                }}
                className={`node-dropdown-button flex items-center gap-1 rounded text-xs transition-colors outline-none cursor-pointer ${
                    buttonVariant === 'bare'
                        ? `border-0 bg-transparent px-1 py-1 ${
                              isDark ? 'text-white/75 hover:text-white' : 'text-zinc-700 hover:text-zinc-900'
                          }`
                        : `px-2 py-1 border ${
                              isDark
                                  ? 'bg-transparent hover:bg-white/5 text-white border-white/30'
                                  : 'bg-transparent hover:bg-black/5 text-gray-900 border-gray-300'
                          }`
                } ${buttonClassName}`}
            >
                <span className={`truncate ${buttonVariant === 'bare' ? 'max-w-[40px]' : truncateHeadLen ? '' : 'max-w-[100px]'}`}>
                    {tUi(buttonLabel)}
                </span>
                <ChevronDown size={10} className={`shrink-0 opacity-70 transition-transform ${isOpen ? 'rotate-180' : ''}`} />
            </button>
            {menuContent && typeof document !== 'undefined' ? createPortal(menuContent, document.body) : null}
        </div>
    );
}
