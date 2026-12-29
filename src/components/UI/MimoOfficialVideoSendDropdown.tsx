/**
 * 小米官渠连视频：默认发公网 URL / b64 内联
 */
import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown } from 'lucide-react';
import { scrollDropdownMenuToSelected, DROPDOWN_OPTION_SELECTED_ATTR } from '../../utils/dropdownScrollToSelected';
import {
    loadMimoOfficialVideoSendMode,
    MIMO_OFFICIAL_VIDEO_SEND_CHANGED_EVENT,
    MIMO_OFFICIAL_VIDEO_SEND_OPTIONS,
    parseMimoOfficialVideoSendMode,
    saveMimoOfficialVideoSendMode,
    type MimoOfficialVideoSendMode,
} from '../../utils/mimoOfficial';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


export function useMimoOfficialVideoSendMode(): [
    MimoOfficialVideoSendMode,
    (mode: MimoOfficialVideoSendMode) => void,
] {
    const [mode, setMode] = useState<MimoOfficialVideoSendMode>(loadMimoOfficialVideoSendMode);
    useEffect(() => {
        const sync = (event: Event) => {
            const next = (event as CustomEvent<MimoOfficialVideoSendMode>).detail;
            setMode(parseMimoOfficialVideoSendMode(next ?? loadMimoOfficialVideoSendMode()));
        };
        window.addEventListener(MIMO_OFFICIAL_VIDEO_SEND_CHANGED_EVENT, sync);
        return () => window.removeEventListener(MIMO_OFFICIAL_VIDEO_SEND_CHANGED_EVENT, sync);
    }, []);
    const update = useCallback((next: MimoOfficialVideoSendMode) => {
        const mode = parseMimoOfficialVideoSendMode(next);
        setMode(mode);
        saveMimoOfficialVideoSendMode(mode);
    }, []);
    return [mode, update];
}

export interface MimoOfficialVideoSendDropdownProps {
    nodeId: string;
    dropdownType: string;
    value: MimoOfficialVideoSendMode;
    isDark: boolean;
    activeDropdown: { nodeId: string; type: string } | null;
    setActiveDropdown: React.Dispatch<React.SetStateAction<{ nodeId: string; type: string } | null>>;
    onSelect: (mode: MimoOfficialVideoSendMode) => void;
    buttonClassName?: string;
    menuClassName?: string;
    menuPlacement?: 'above' | 'below' | 'auto';
    menuAlign?: 'start' | 'end';
    menuZIndex?: number;
    buttonVariant?: 'default' | 'bare';
}

export function MimoOfficialVideoSendDropdown({
    nodeId,
    dropdownType,
    value,
    isDark,
    activeDropdown,
    setActiveDropdown,
    onSelect,
    buttonClassName = '',
    menuClassName = 'w-36',
    menuPlacement = 'above',
    menuAlign = 'start',
    menuZIndex = 9999,
    buttonVariant = 'default',
}: MimoOfficialVideoSendDropdownProps) {
    useUiLanguage();
    const selected = MIMO_OFFICIAL_VIDEO_SEND_OPTIONS.find((o) => o.id === value) ?? MIMO_OFFICIAL_VIDEO_SEND_OPTIONS[0];
    const isOpen = activeDropdown?.nodeId === nodeId && activeDropdown.type === dropdownType;
    const buttonRef = useRef<HTMLButtonElement>(null);
    const menuRef = useRef<HTMLDivElement>(null);
    const placementRef = useRef<'below' | 'above'>('above');
    const menuMinWidthRef = useRef(144);

    const lockPlacement = useCallback(() => {
        const btn = buttonRef.current;
        if (!btn || typeof window === 'undefined') return;
        const rect = btn.getBoundingClientRect();
        const gap = 4;
        const viewportPad = 8;
        const estimatedMenuHeight = MIMO_OFFICIAL_VIDEO_SEND_OPTIONS.length * 34 + 16;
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
        menuMinWidthRef.current = Math.max(rect.width, 144);
    }, [menuPlacement]);

    const syncMenuPosition = useCallback(() => {
        const btn = buttonRef.current;
        const menu = menuRef.current;
        if (!btn || !menu || typeof window === 'undefined') return;
        const rect = btn.getBoundingClientRect();
        const gap = 4;
        const viewportPad = 8;
        const openBelow = placementRef.current === 'below';
        menu.style.position = 'fixed';
        menu.style.minWidth = `${menuMinWidthRef.current}px`;
        menu.style.maxWidth = 'calc(100vw - 16px)';
        menu.style.zIndex = String(menuZIndex);
        menu.style.visibility = 'visible';
        const menuWidth = Math.min(
            Math.max(menu.offsetWidth || menuMinWidthRef.current, menuMinWidthRef.current),
            window.innerWidth - viewportPad * 2,
        );
        const preferredLeft = menuAlign === 'end' ? rect.right - menuWidth : rect.left;
        const maxLeft = window.innerWidth - viewportPad - menuWidth;
        menu.style.left = `${Math.min(Math.max(preferredLeft, viewportPad), Math.max(viewportPad, maxLeft))}px`;
        if (openBelow) {
            menu.style.top = `${rect.bottom + gap}px`;
            menu.style.bottom = '';
            menu.style.maxHeight = `${Math.max(window.innerHeight - rect.bottom - gap - viewportPad, 120)}px`;
        } else {
            menu.style.top = '';
            menu.style.bottom = `${window.innerHeight - rect.top + gap}px`;
            menu.style.maxHeight = `${Math.max(rect.top - gap - viewportPad, 120)}px`;
        }
    }, [menuAlign, menuZIndex]);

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

    const buttonLabel = buttonVariant === 'bare' ? selected.shortLabel : selected.label;
    const menuContent = isOpen ? (
        <div
            ref={menuRef}
            className={`node-dropdown-menu rounded-xl shadow-xl p-1.5 border overflow-y-auto scrollbar-hide ${
                isDark ? 'bg-[#1f1f1f] border-zinc-700' : 'bg-white border-zinc-200'
            } ${menuClassName}`}
            style={{ position: 'fixed', visibility: 'hidden', zIndex: menuZIndex }}
            onMouseDown={(e) => e.stopPropagation()}
            onWheel={(e) => e.stopPropagation()}
        >
            {MIMO_OFFICIAL_VIDEO_SEND_OPTIONS.map((opt) => (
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
                title={tUi("小米官渠视频：默认发公网 URL，或改 b64 内联")}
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
                <span className={`truncate ${buttonVariant === 'bare' ? 'max-w-[40px]' : 'max-w-[72px]'}`}>
                    {tUi(buttonLabel)}
                </span>
                <ChevronDown size={10} className={`shrink-0 opacity-70 transition-transform ${isOpen ? 'rotate-180' : ''}`} />
            </button>
            {menuContent && typeof document !== 'undefined' ? createPortal(menuContent, document.body) : null}
        </div>
    );
}
