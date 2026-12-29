import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Search, X } from 'lucide-react';
import {
  isNodeTopToolbarToolsMenuAttr,
  useNodeTopToolbarStyle,
} from '../../utils/nodeTopToolbarStyle';
import { tUi } from '../../i18n/uiLanguage';

export type FloatingPortalMenuProps = {
  open: boolean;
  anchorRef: React.RefObject<HTMLElement | null>;
  isDark: boolean;
  placement?: 'above' | 'below' | 'auto';
  align?: 'left' | 'center' | 'right';
  gap?: number;
  className?: string;
  /** 例如 data-edit-image-bottom-panel，供画布事件白名单识别 */
  dataPortalAttr?: string;
  /** 整栏面板模式：不加 dropdown 默认边框/背景 */
  unstyled?: boolean;
  zIndex?: number;
  /** 菜单最小宽度；短标签菜单可传 0，按内容收窄 */
  minWidth?: number;
  children: React.ReactNode;
};

/** Portal 挂 body + fixed + rAF 跟随锚点，用于画布/悬浮底栏内下拉 */
export const FloatingPortalMenu: React.FC<FloatingPortalMenuProps> = ({
  open,
  anchorRef,
  isDark,
  placement = 'above',
  align = 'left',
  gap = 4,
  className = '',
  dataPortalAttr,
  unstyled = false,
  zIndex = 10200,
  minWidth = 192,
  children,
}) => {
  const menuRef = useRef<HTMLDivElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const isNodeToolsMenu = isNodeTopToolbarToolsMenuAttr(dataPortalAttr);
  const nodeTopToolbarStyle = useNodeTopToolbarStyle();
  const isStyledNodeToolsMenu = isNodeToolsMenu && nodeTopToolbarStyle !== 'default';
  const showToolsSearch = isNodeToolsMenu && nodeTopToolbarStyle === 'linear';
  const preferAboveForToolsMenu =
    isNodeToolsMenu && (nodeTopToolbarStyle === 'linear' || nodeTopToolbarStyle === 'split');
  const [searchQuery, setSearchQuery] = useState('');
  const [hasSearchMatches, setHasSearchMatches] = useState(true);

  useEffect(() => {
    if (!open || !showToolsSearch) {
      setSearchQuery('');
      setHasSearchMatches(true);
    }
  }, [open, showToolsSearch]);

  useLayoutEffect(() => {
    const grid = gridRef.current;
    if (!grid || !showToolsSearch) return;
    const q = searchQuery.trim().toLowerCase();
    let visibleCount = 0;
    const items = Array.from(grid.children) as HTMLElement[];
    for (const el of items) {
      if (!q) {
        el.hidden = false;
        visibleCount += 1;
        continue;
      }
      const text = (el.textContent || '').trim().toLowerCase();
      const matched = text.includes(q);
      el.hidden = !matched;
      if (matched) visibleCount += 1;
    }
    setHasSearchMatches(visibleCount > 0);
  }, [searchQuery, showToolsSearch, open, children]);

  const syncPosition = useCallback(() => {
    const anchor = anchorRef.current;
    const menu = menuRef.current;
    if (!anchor || !menu || !open) return;
    const rawRect = anchor.getBoundingClientRect();
    const toolbarHost = isNodeToolsMenu
      ? anchor.closest<HTMLElement>('[data-canvas-float-toolbar]')
      : null;

    if (isNodeToolsMenu) {
      const canvasBg = document.getElementById('canvas-bg');
      const canvasInteracting = Boolean(
        canvasBg &&
          (canvasBg.classList.contains('canvas-viewport-interacting') ||
            canvasBg.classList.contains('canvas-panning') ||
            canvasBg.classList.contains('canvas-local-panning') ||
            canvasBg.classList.contains('canvas-node-dragging') ||
            canvasBg.classList.contains('canvas-local-node-dragging') ||
            canvasBg.classList.contains('canvas-box-select-group-dragging') ||
            document.body.classList.contains('canvas-node-dragging')),
      );
      const canvasWorld = canvasBg?.querySelector<HTMLElement>('.canvas-world');
      const gestureLite = Boolean(
        canvasWorld &&
          (canvasWorld.hasAttribute('data-zoom-lite') ||
            canvasWorld.hasAttribute('data-pan-lite') ||
            canvasWorld.hasAttribute('data-gesture-lite')),
      );
      const hostTarget = toolbarHost || anchor;
      const hostStyle = window.getComputedStyle(hostTarget);
      const hostHidden =
        rawRect.width === 0 ||
        rawRect.height === 0 ||
        rawRect.bottom < 0 ||
        rawRect.top > window.innerHeight ||
        rawRect.right < 0 ||
        rawRect.left > window.innerWidth ||
        hostStyle.visibility === 'hidden' ||
        Number.parseFloat(hostStyle.opacity || '1') < 0.05;

      if (canvasInteracting || gestureLite || hostHidden) {
        menu.style.opacity = '0';
        menu.style.visibility = 'hidden';
        menu.style.pointerEvents = 'none';
        return;
      }
      menu.style.opacity = '';
      menu.style.visibility = '';
      menu.style.pointerEvents = 'auto';
    }

    const rect = isStyledNodeToolsMenu && toolbarHost ? toolbarHost.getBoundingClientRect() : rawRect;
    menu.style.position = 'fixed';
    menu.style.zIndex = String(zIndex);
    const desiredWidth = Math.max(rawRect.width, minWidth);
    menu.style.minWidth = minWidth > 0 ? `${placement === 'auto' ? Math.min(desiredWidth, window.innerWidth - 16) : desiredWidth}px` : 'max-content';
    menu.style.maxWidth = 'calc(100vw - 16px)';
    const edgePad = 8;
    if (align === 'center') {
      menu.style.left = `${rect.left + rect.width / 2}px`;
      menu.style.transform = 'translateX(-50%)';
    } else if (align === 'right') {
      menu.style.left = `${rect.right}px`;
      menu.style.transform = 'translateX(-100%)';
    } else {
      menu.style.left = `${rect.left}px`;
      menu.style.transform = '';
    }
    const anchorTop = placement === 'auto' ? Math.min(window.innerHeight - edgePad, Math.max(edgePad, rect.top)) : rect.top;
    const anchorBottom = placement === 'auto' ? Math.min(window.innerHeight - edgePad, Math.max(edgePad, rect.bottom)) : rect.bottom;
    const effectiveGap = isStyledNodeToolsMenu ? Math.max(gap, 8) : gap;
    const spaceAbove = Math.max(0, anchorTop - effectiveGap - edgePad);
    const spaceBelow = Math.max(0, window.innerHeight - anchorBottom - effectiveGap - edgePad);
    const resolvedPlacement = preferAboveForToolsMenu
      ? (spaceAbove >= 140 || spaceAbove >= spaceBelow ? 'above' : 'below')
      : placement === 'auto'
        ? (spaceAbove >= spaceBelow ? 'above' : 'below')
        : placement;
    if (placement === 'auto' || preferAboveForToolsMenu) {
      menu.style.maxHeight = `${Math.min(resolvedPlacement === 'above' ? spaceAbove : spaceBelow, Math.round(window.innerHeight * 0.7))}px`;
      menu.style.overflowY = 'auto';
      menu.style.overscrollBehavior = 'contain';
    }
    if (resolvedPlacement === 'above') {
      menu.style.bottom = `${window.innerHeight - anchorTop + effectiveGap}px`;
      menu.style.top = '';
    } else {
      menu.style.top = `${anchorBottom + effectiveGap}px`;
      menu.style.bottom = '';
    }

    const menuRect = menu.getBoundingClientRect();
    let adjustX = 0;
    if (menuRect.right > window.innerWidth - edgePad) {
      adjustX -= menuRect.right - (window.innerWidth - edgePad);
    }
    if (menuRect.left + adjustX < edgePad) {
      adjustX += edgePad - (menuRect.left + adjustX);
    }
    if (adjustX !== 0) {
      const baseLeft = align === 'center'
        ? rect.left + rect.width / 2
        : align === 'right'
          ? rect.right
          : rect.left;
      menu.style.left = `${baseLeft + adjustX}px`;
      if (align === 'center') menu.style.transform = 'translateX(-50%)';
      else if (align === 'right') menu.style.transform = 'translateX(-100%)';
    }
  }, [open, anchorRef, placement, align, gap, zIndex, minWidth, isNodeToolsMenu, isStyledNodeToolsMenu, preferAboveForToolsMenu]);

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

  if (!open || typeof document === 'undefined') return null;

  const portalProps = dataPortalAttr ? ({ [dataPortalAttr]: 'true' } as Record<string, string>) : {};

  return createPortal(
    <div
      ref={menuRef}
      {...portalProps}
      className={
        unstyled
          ? className
          : `node-dropdown-menu rounded-lg shadow-xl border ${isDark ? 'bg-[#1f1f1f] border-zinc-700' : 'bg-white border-zinc-200'} ${className}`
      }
      style={{ pointerEvents: 'auto' }}
      onClick={(e) => e.stopPropagation()}
      onPointerDown={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
      onDoubleClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
      }}
      onWheel={(e) => e.stopPropagation()}
    >
      {showToolsSearch ? (
        <div
          data-node-tools-search="true"
          className={`flex shrink-0 items-center gap-1.5 border-b px-2.5 py-1.5 ${
            isDark
              ? 'border-white/[0.08] text-zinc-200'
              : 'border-zinc-200 text-zinc-800'
          }`}
          onClick={(e) => e.stopPropagation()}
          onMouseDown={(e) => e.stopPropagation()}
        >
          <Search size={13} className="shrink-0 opacity-45" aria-hidden />
          <input
            ref={searchInputRef}
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === 'Escape' && searchQuery) {
                e.preventDefault();
                setSearchQuery('');
              }
            }}
            placeholder={tUi('搜索工具…')}
            aria-label={tUi('搜索工具')}
            className={`min-w-0 flex-1 bg-transparent text-xs outline-none ${
              isDark ? 'text-zinc-100 placeholder:text-zinc-500' : 'text-zinc-900 placeholder:text-zinc-400'
            }`}
          />
          {searchQuery ? (
            <button
              type="button"
              onClick={() => {
                setSearchQuery('');
                searchInputRef.current?.focus();
              }}
              className="rounded p-0.5 opacity-55 transition-opacity hover:opacity-100"
              aria-label={tUi('清除搜索')}
            >
              <X size={12} />
            </button>
          ) : null}
        </div>
      ) : null}
      {isStyledNodeToolsMenu ? (
        <div ref={gridRef} data-node-tools-grid="true">
          {children}
        </div>
      ) : (
        children
      )}
      {showToolsSearch && !hasSearchMatches ? (
        <div className="px-3 py-3 text-center text-xs opacity-50">
          {tUi('未找到匹配工具')}
        </div>
      ) : null}
    </div>,
    document.body,
  );
};
