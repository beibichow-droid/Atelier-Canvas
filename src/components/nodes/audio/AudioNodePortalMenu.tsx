import React, { useCallback, useEffect, useLayoutEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { scrollDropdownMenuToSelected } from '../../../utils/dropdownScrollToSelected';
import { bindVerticalEdgeFade } from '../../../utils/scrollEdgeFade';
import { MODEL_CHANNEL_RAIL_WIDTH } from '../genImageVideo/GenModelChannelBar';

export const AudioNodePortalMenu: React.FC<{
    open: boolean;
    anchorRef: React.RefObject<HTMLElement | null>;
    isDark: boolean;
    menuWidth?: number;
    maxHeight?: number;
    scrollKey?: string;
    header?: React.ReactNode;
    sidebar?: React.ReactNode;
    children: React.ReactNode;
}> = ({ open, anchorRef, isDark, menuWidth = 280, maxHeight = 320, scrollKey, header, sidebar, children }) => {
    const menuRef = useRef<HTMLDivElement>(null);

    const syncPosition = useCallback(() => {
        const anchor = anchorRef.current;
        const menu = menuRef.current;
        if (!anchor || !menu || !open || typeof window === 'undefined') return;
        const rect = anchor.getBoundingClientRect();
        const gap = 4;
        const viewportPad = 8;
        const spaceAbove = rect.top - gap - viewportPad;
        const availableWidth = Math.max(0, window.innerWidth - viewportPad * 2);
        const targetWidth = Math.min(sidebar != null ? Math.max(menuWidth, 380) : menuWidth, availableWidth);
        const preferredLeft = rect.left - (sidebar != null ? MODEL_CHANNEL_RAIL_WIDTH : 0);
        const clampedLeft = Math.max(viewportPad, Math.min(preferredLeft, window.innerWidth - viewportPad - targetWidth));
        menu.style.position = 'fixed';
        menu.style.left = `${clampedLeft}px`;
        menu.style.width = `${targetWidth}px`;
        menu.style.minWidth = `${targetWidth}px`;
        menu.style.maxWidth = `${targetWidth}px`;
        menu.style.zIndex = '10050';
        menu.style.top = '';
        menu.style.bottom = `${window.innerHeight - rect.top + gap}px`;
        const nextHeight = Math.min(Math.max(spaceAbove, 120), maxHeight);
        menu.style.maxHeight = `${nextHeight}px`;
    }, [anchorRef, maxHeight, menuWidth, open, sidebar]);

    useLayoutEffect(() => {
        if (!open) return;
        syncPosition();
        let rafId = 0;
        const tick = () => {
            syncPosition();
            rafId = requestAnimationFrame(tick);
        };
        rafId = requestAnimationFrame(tick);
        return () => cancelAnimationFrame(rafId);
    }, [open, syncPosition]);

    useLayoutEffect(() => {
        if (!open) return;
        scrollDropdownMenuToSelected(menuRef.current);
    }, [open, scrollKey]);

    useEffect(() => {
        if (!open) return;
        const scroller = menuRef.current?.querySelector<HTMLElement>('[data-dropdown-list-scroll]');
        if (!scroller) return;
        return bindVerticalEdgeFade(scroller, 24);
    }, [open, sidebar, header]);

    if (!open || typeof document === 'undefined') return null;

    const hasHeader = header != null;
    const hasSidebar = sidebar != null;
    return createPortal(
        <div
            ref={menuRef}
            data-gen-node-portal-dropdown="true"
            className={`node-dropdown-menu rounded-2xl shadow-xl p-1 border overscroll-contain scrollbar-hide ${
                hasSidebar
                    ? 'model-channel-menu model-channel-split'
                    : hasHeader
                        ? 'flex min-h-0 flex-col overflow-hidden'
                        : 'overflow-y-auto'
            } ${
                isDark ? 'bg-[#1f1f1f] border-zinc-700 is-dark' : 'bg-white border-zinc-200'
            }`}
            onPointerDown={(e) => e.stopPropagation()}
            onMouseDown={(e) => e.stopPropagation()}
            onWheel={(e) => e.stopPropagation()}
        >
            {hasSidebar ? (
                <>
                    {sidebar}
                    <div className="model-channel-main">
                        {hasHeader ? <div className="shrink-0">{header}</div> : null}
                        <div
                            data-dropdown-list-scroll
                            data-scrollable="true"
                            className="min-h-0 flex-1 overflow-y-auto overscroll-contain scrollbar-hide"
                        >
                            {children}
                        </div>
                    </div>
                </>
            ) : (
                <>
                    {hasHeader ? <div className="shrink-0">{header}</div> : null}
                    {hasHeader ? (
                        <div
                            data-dropdown-list-scroll
                            data-scrollable="true"
                            className="min-h-0 flex-1 overflow-y-auto overscroll-contain scrollbar-hide"
                        >
                            {children}
                        </div>
                    ) : (
                        children
                    )}
                </>
            )}
        </div>,
        document.body,
    );
};
