import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { CornerDownLeft, Plus, Search, Settings2, X } from 'lucide-react';
import type { LeftToolbarOrientation } from './LeftToolbar';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';

export type ToolbarOverflowItem = {
    key: string;
    label: string;
    shortLabel?: string;
    description?: string;
    keywords?: string[];
    icon: React.ReactNode;
    onClick: (e: React.MouseEvent) => void;
    active?: boolean;
    show?: boolean;
    section?: string;
};

type LeftToolbarOverflowMenuProps = {
    orientation: LeftToolbarOrientation;
    isDark: boolean;
    items: ToolbarOverflowItem[];
    onOpenOrderSettings?: () => void;
    triggerIcon?: React.ReactNode;
    triggerLabel?: string;
};

const QUICK_DOCK_COUNT = 8;
const MENU_WIDTH = 276;
const VIEWPORT_MARGIN = 12;

export const LeftToolbarOverflowMenu: React.FC<LeftToolbarOverflowMenuProps> = ({
    orientation,
    isDark,
    items,
    onOpenOrderSettings,
    triggerIcon,
    triggerLabel = '更多工具',
}) => {
    useUiLanguage();
    const isHorizontal = orientation === 'horizontal';
    const anchorRef = useRef<HTMLDivElement>(null);
    const menuRef = useRef<HTMLDivElement>(null);
    const searchInputRef = useRef<HTMLInputElement>(null);
    const closeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const openedAtRef = useRef<number>(0);

    const [open, setOpen] = useState(false);
    const [pinnedOpen, setPinnedOpen] = useState(false);
    const [searchFocused, setSearchFocused] = useState(false);
    const [searchQuery, setSearchQuery] = useState('');
    const [hoveredKey, setHoveredKey] = useState<string | null>(null);
    const [selectedIndex, setSelectedIndex] = useState<number>(-1);
    const [anchorRect, setAnchorRect] = useState<DOMRect | null>(null);

    const visibleItems = useMemo(
        () => items.filter((item) => item.show !== false),
        [items],
    );

    const clearCloseTimer = useCallback(() => {
        if (closeTimerRef.current) {
            clearTimeout(closeTimerRef.current);
            closeTimerRef.current = null;
        }
    }, []);

    const closeMenuImmediately = useCallback(() => {
        clearCloseTimer();
        setOpen(false);
        setPinnedOpen(false);
        setSearchFocused(false);
        setSearchQuery('');
        setHoveredKey(null);
        setSelectedIndex(-1);
        setAnchorRect(null);
    }, [clearCloseTimer]);

    const openMenu = useCallback(
        (pin = false) => {
            clearCloseTimer();
            const rect = anchorRef.current?.getBoundingClientRect() ?? null;
            setAnchorRect(rect);
            setOpen((prev) => {
                if (!prev) openedAtRef.current = Date.now();
                return true;
            });
            if (pin) setPinnedOpen(true);
        },
        [clearCloseTimer],
    );

    const scheduleClose = useCallback(() => {
        if (pinnedOpen || searchFocused || searchQuery.trim().length > 0) return;
        clearCloseTimer();
        closeTimerRef.current = setTimeout(() => {
            closeMenuImmediately();
        }, 145);
    }, [clearCloseTimer, closeMenuImmediately, pinnedOpen, searchFocused, searchQuery]);

    useEffect(() => () => clearCloseTimer(), [clearCloseTimer]);

    useEffect(() => {
        if (!open) return;
        const handlePointerDownOutside = (e: PointerEvent) => {
            const target = e.target as Node | null;
            if (!target) return;
            if (anchorRef.current?.contains(target)) return;
            if (menuRef.current?.contains(target)) return;
            closeMenuImmediately();
        };
        const handleKeyDownGlobal = (e: KeyboardEvent) => {
            if (e.key === 'Escape') {
                e.preventDefault();
                e.stopPropagation();
                closeMenuImmediately();
            }
        };
        window.addEventListener('pointerdown', handlePointerDownOutside, true);
        window.addEventListener('keydown', handleKeyDownGlobal, true);
        return () => {
            window.removeEventListener('pointerdown', handlePointerDownOutside, true);
            window.removeEventListener('keydown', handleKeyDownGlobal, true);
        };
    }, [open, closeMenuImmediately]);

    const normalizedQuery = searchQuery.trim().toLowerCase();

    const filteredItems = useMemo(() => {
        if (!normalizedQuery) return visibleItems;
        return visibleItems.filter((item) => {
            const translatedLabel = tUi(item.label).toLowerCase();
            const rawLabel = item.label.toLowerCase();
            const translatedDesc = item.description ? tUi(item.description).toLowerCase() : '';
            const rawDesc = item.description ? item.description.toLowerCase() : '';
            const keywordsMatch = item.keywords?.some((kw) => kw.toLowerCase().includes(normalizedQuery)) ?? false;
            return (
                translatedLabel.includes(normalizedQuery) ||
                rawLabel.includes(normalizedQuery) ||
                translatedDesc.includes(normalizedQuery) ||
                rawDesc.includes(normalizedQuery) ||
                item.key.toLowerCase().includes(normalizedQuery) ||
                keywordsMatch
            );
        });
    }, [normalizedQuery, visibleItems]);

    const { quickItems, restGeneralItems, restProjectItems } = useMemo(() => {
        if (normalizedQuery) {
            return {
                quickItems: [] as ToolbarOverflowItem[],
                restGeneralItems: filteredItems,
                restProjectItems: [] as ToolbarOverflowItem[],
            };
        }
        const projectKeySet = new Set(['save', 'import', 'skill-workflow']);
        const nonProject: ToolbarOverflowItem[] = [];
        const project: ToolbarOverflowItem[] = [];
        for (const item of visibleItems) {
            if (item.section === '项目' || projectKeySet.has(item.key)) {
                project.push(item);
            } else {
                nonProject.push(item);
            }
        }
        const shouldSplitQuick = nonProject.length > QUICK_DOCK_COUNT;
        const quick = shouldSplitQuick ? nonProject.slice(0, QUICK_DOCK_COUNT) : nonProject;
        const rest = shouldSplitQuick ? nonProject.slice(QUICK_DOCK_COUNT) : [];
        return {
            quickItems: quick,
            restGeneralItems: rest,
            restProjectItems: project,
        };
    }, [filteredItems, normalizedQuery, visibleItems]);

    const flatNavigableItems = useMemo(
        () =>
            normalizedQuery
                ? filteredItems
                : [...quickItems, ...restGeneralItems, ...restProjectItems],
        [filteredItems, normalizedQuery, quickItems, restGeneralItems, restProjectItems],
    );

    const flatIndexByKey = useMemo(() => {
        const map = new Map<string, number>();
        flatNavigableItems.forEach((item, idx) => map.set(item.key, idx));
        return map;
    }, [flatNavigableItems]);

    useEffect(() => {
        if (normalizedQuery) {
            setSelectedIndex(filteredItems.length > 0 ? 0 : -1);
        } else {
            setSelectedIndex(-1);
        }
    }, [normalizedQuery, filteredItems.length]);

    const triggerItem = useCallback(
        (item: ToolbarOverflowItem, e: React.MouseEvent) => {
            e.preventDefault();
            e.stopPropagation();
            item.onClick(e);
            closeMenuImmediately();
        },
        [closeMenuImmediately],
    );

    const handleSearchKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
        e.stopPropagation();
        if (e.key === 'Escape') {
            e.preventDefault();
            if (searchQuery) {
                setSearchQuery('');
            } else {
                closeMenuImmediately();
            }
            return;
        }
        if (flatNavigableItems.length === 0) return;

        if (e.key === 'ArrowDown') {
            e.preventDefault();
            setSelectedIndex((prev) => (prev < 0 ? 0 : (prev + 1) % flatNavigableItems.length));
            return;
        }
        if (e.key === 'ArrowUp') {
            e.preventDefault();
            setSelectedIndex((prev) =>
                prev <= 0 ? flatNavigableItems.length - 1 : prev - 1,
            );
            return;
        }
        if (e.key === 'Enter') {
            e.preventDefault();
            const targetIndex = selectedIndex >= 0 ? selectedIndex : 0;
            const item = flatNavigableItems[targetIndex];
            if (item) {
                const synthetic = {
                    preventDefault: () => {},
                    stopPropagation: () => {},
                } as React.MouseEvent;
                item.onClick(synthetic);
                closeMenuImmediately();
            }
        }
    };

    const activePreviewItem = useMemo(() => {
        if (hoveredKey) {
            const found = flatNavigableItems.find((item) => item.key === hoveredKey);
            if (found) return found;
        }
        if (selectedIndex >= 0 && selectedIndex < flatNavigableItems.length) {
            return flatNavigableItems[selectedIndex];
        }
        return null;
    }, [flatNavigableItems, hoveredKey, selectedIndex]);

    if (visibleItems.length === 0) return null;

    const menuPositionStyle = (() => {
        if (!anchorRect) return undefined;
        const vw = window.innerWidth;
        const vh = window.innerHeight;
        const clampedWidth = Math.min(MENU_WIDTH, vw - VIEWPORT_MARGIN * 2);

        if (isHorizontal) {
            const idealLeft = anchorRect.left + anchorRect.width / 2 - clampedWidth / 2;
            const left = Math.max(
                VIEWPORT_MARGIN,
                Math.min(idealLeft, vw - clampedWidth - VIEWPORT_MARGIN),
            );
            return {
                position: 'fixed' as const,
                left,
                bottom: Math.max(VIEWPORT_MARGIN, vh - anchorRect.top + 10),
                width: clampedWidth,
                zIndex: 100001,
            };
        }

        const estimatedMenuHeight = 388;
        const idealLeft = anchorRect.right + 10;
        const left =
            idealLeft + clampedWidth <= vw - VIEWPORT_MARGIN
                ? idealLeft
                : Math.max(VIEWPORT_MARGIN, anchorRect.left - clampedWidth - 10);
        const top = Math.max(
            VIEWPORT_MARGIN,
            Math.min(anchorRect.top, vh - estimatedMenuHeight - VIEWPORT_MARGIN),
        );
        return {
            position: 'fixed' as const,
            left,
            top,
            width: clampedWidth,
            zIndex: 100001,
        };
    })();

    const scrollMaxHeight = anchorRect
        ? Math.min(
              320,
              Math.max(
                  168,
                  isHorizontal
                      ? anchorRect.top - 104
                      : window.innerHeight - 136,
              ),
          )
        : 300;

    const menuPortal =
        open && anchorRect
            ? createPortal(
                  <div
                      ref={menuRef}
                      role="dialog"
                      aria-label={tUi(triggerLabel)}
                      className={`left-toolbar-overflow-menu left-toolbar-spotlight sketch-menu ${
                          isDark ? 'sketch-menu-dark' : ''
                      }`}
                      style={menuPositionStyle}
                      onMouseEnter={() => openMenu(false)}
                      onMouseLeave={scheduleClose}
                      onMouseDown={(e) => e.stopPropagation()}
                      onPointerDown={(e) => e.stopPropagation()}
                      onWheel={(e) => e.stopPropagation()}
                  >
                      {/* Top Spotlight Search + Order Settings */}
                      <div className="left-toolbar-spotlight__header">
                          <span className="left-toolbar-spotlight__search-icon" aria-hidden>
                              <Search size={14} strokeWidth={1.85} />
                          </span>
                          <input
                              ref={searchInputRef}
                              type="text"
                              value={searchQuery}
                              onChange={(e) => setSearchQuery(e.target.value)}
                              onFocus={() => setSearchFocused(true)}
                              onBlur={() => setSearchFocused(false)}
                              onKeyDown={handleSearchKeyDown}
                              onKeyUp={(e) => e.stopPropagation()}
                              placeholder={tUi('搜索工具或节点...')}
                              aria-label={tUi('搜索工具或节点...')}
                              className="left-toolbar-spotlight__input"
                              autoComplete="off"
                              spellCheck={false}
                          />
                          {searchQuery ? (
                              <button
                                  type="button"
                                  className="left-toolbar-spotlight__clear"
                                  aria-label={tUi('清空搜索')}
                                  onClick={(e) => {
                                      e.preventDefault();
                                      e.stopPropagation();
                                      setSearchQuery('');
                                      searchInputRef.current?.focus();
                                  }}
                              >
                                  <X size={13} strokeWidth={2} />
                              </button>
                          ) : null}
                          {onOpenOrderSettings ? (
                              <button
                                  type="button"
                                  className="left-toolbar-overflow-menu__settings"
                                  aria-label={tUi('自定义侧栏工具')}
                                  title={tUi('自定义侧栏工具')}
                                  onClick={(e) => {
                                      e.preventDefault();
                                      e.stopPropagation();
                                      closeMenuImmediately();
                                      onOpenOrderSettings();
                                  }}
                              >
                                  <Settings2 size={14} strokeWidth={1.75} />
                              </button>
                          ) : null}
                      </div>

                      {/* Scrollable Command Body with Smooth Fade Mask */}
                      <div
                          className="left-toolbar-overflow-menu__scroll left-toolbar-spotlight__body"
                          style={{ maxHeight: scrollMaxHeight }}
                          onWheel={(e) => e.stopPropagation()}
                      >
                          {normalizedQuery ? (
                              filteredItems.length > 0 ? (
                                  <div className="left-toolbar-spotlight__group">
                                      <div className="left-toolbar-spotlight__section-label">
                                          <span>{tUi('匹配工具')}</span>
                                          <span className="left-toolbar-spotlight__count">
                                              {filteredItems.length}
                                          </span>
                                      </div>
                                      <div className="left-toolbar-spotlight__list-grid">
                                          {filteredItems.map((item) => {
                                              const idx = flatIndexByKey.get(item.key) ?? -1;
                                              const isSelected = idx === selectedIndex;
                                              return (
                                                  <button
                                                      key={item.key}
                                                      type="button"
                                                      className={`left-toolbar-spotlight__row ${
                                                          item.active ? 'is-active' : ''
                                                      } ${isSelected ? 'is-selected' : ''}`}
                                                      onMouseEnter={() => {
                                                          setHoveredKey(item.key);
                                                          setSelectedIndex(idx);
                                                      }}
                                                      onMouseLeave={() => setHoveredKey(null)}
                                                      onClick={(e) => triggerItem(item, e)}
                                                  >
                                                      <span
                                                          className="left-toolbar-spotlight__row-icon"
                                                          aria-hidden
                                                      >
                                                          {item.icon}
                                                      </span>
                                                      <span className="left-toolbar-spotlight__row-label">
                                                          {tUi(item.label)}
                                                      </span>
                                                  </button>
                                              );
                                          })}
                                      </div>
                                  </div>
                              ) : (
                                  <div className="left-toolbar-spotlight__empty">
                                      {tUi('未找到匹配工具')}
                                  </div>
                              )
                          ) : (
                              <>
                                  {quickItems.length > 0 ? (
                                      <div className="left-toolbar-spotlight__group">
                                          <div className="left-toolbar-spotlight__section-label">
                                              <span>{tUi('置顶常用')}</span>
                                          </div>
                                          <div className="left-toolbar-spotlight__quick-grid">
                                              {quickItems.map((item) => {
                                                  const idx = flatIndexByKey.get(item.key) ?? -1;
                                                  const isSelected = idx === selectedIndex;
                                                  return (
                                                      <button
                                                          key={item.key}
                                                          type="button"
                                                          className={`left-toolbar-spotlight__tile ${
                                                              item.active ? 'is-active' : ''
                                                          } ${isSelected ? 'is-selected' : ''}`}
                                                          onMouseEnter={() => setHoveredKey(item.key)}
                                                          onMouseLeave={() => setHoveredKey(null)}
                                                          onClick={(e) => triggerItem(item, e)}
                                                      >
                                                          <span
                                                              className="left-toolbar-spotlight__tile-icon"
                                                              aria-hidden
                                                          >
                                                              {item.icon}
                                                          </span>
                                                          <span className="left-toolbar-spotlight__tile-label">
                                                              {tUi(item.shortLabel ?? item.label)}
                                                          </span>
                                                      </button>
                                                  );
                                              })}
                                          </div>
                                      </div>
                                  ) : null}

                                  {restGeneralItems.length > 0 ? (
                                      <div className="left-toolbar-spotlight__group">
                                          <div className="left-toolbar-spotlight__section-label">
                                              <span>{tUi('更多工具')}</span>
                                          </div>
                                          <div className="left-toolbar-spotlight__list-grid">
                                              {restGeneralItems.map((item) => {
                                                  const idx = flatIndexByKey.get(item.key) ?? -1;
                                                  const isSelected = idx === selectedIndex;
                                                  return (
                                                      <button
                                                          key={item.key}
                                                          type="button"
                                                          className={`left-toolbar-spotlight__row ${
                                                              item.active ? 'is-active' : ''
                                                          } ${isSelected ? 'is-selected' : ''}`}
                                                          onMouseEnter={() => setHoveredKey(item.key)}
                                                          onMouseLeave={() => setHoveredKey(null)}
                                                          onClick={(e) => triggerItem(item, e)}
                                                      >
                                                          <span
                                                              className="left-toolbar-spotlight__row-icon"
                                                              aria-hidden
                                                          >
                                                              {item.icon}
                                                          </span>
                                                          <span className="left-toolbar-spotlight__row-label">
                                                              {tUi(item.label)}
                                                          </span>
                                                      </button>
                                                  );
                                              })}
                                          </div>
                                      </div>
                                  ) : null}

                                  {restProjectItems.length > 0 ? (
                                      <div className="left-toolbar-spotlight__group">
                                          <div className="left-toolbar-spotlight__section-label">
                                              <span>{tUi('项目与工作流')}</span>
                                          </div>
                                          <div className="left-toolbar-spotlight__list-grid">
                                              {restProjectItems.map((item) => {
                                                  const idx = flatIndexByKey.get(item.key) ?? -1;
                                                  const isSelected = idx === selectedIndex;
                                                  return (
                                                      <button
                                                          key={item.key}
                                                          type="button"
                                                          className={`left-toolbar-spotlight__row ${
                                                              item.active ? 'is-active' : ''
                                                          } ${isSelected ? 'is-selected' : ''}`}
                                                          onMouseEnter={() => setHoveredKey(item.key)}
                                                          onMouseLeave={() => setHoveredKey(null)}
                                                          onClick={(e) => triggerItem(item, e)}
                                                      >
                                                          <span
                                                              className="left-toolbar-spotlight__row-icon"
                                                              aria-hidden
                                                          >
                                                              {item.icon}
                                                          </span>
                                                          <span className="left-toolbar-spotlight__row-label">
                                                              {tUi(item.label)}
                                                          </span>
                                                      </button>
                                                  );
                                              })}
                                          </div>
                                      </div>
                                  ) : null}
                              </>
                          )}
                      </div>

                      {/* Live Contextual Footer Hint Bar */}
                      <div className="left-toolbar-spotlight__footer">
                          <span className="left-toolbar-spotlight__hint">
                              {activePreviewItem
                                  ? activePreviewItem.description
                                      ? `${tUi(activePreviewItem.label)} · ${tUi(activePreviewItem.description)}`
                                      : tUi(activePreviewItem.label)
                                  : tUi('悬停预览 · 单击添加')}
                          </span>
                          <kbd className="left-toolbar-spotlight__enter" aria-hidden>
                              <CornerDownLeft size={11} strokeWidth={1.8} />
                          </kbd>
                      </div>
                  </div>,
                  document.body,
              )
            : null;

    return (
        <>
            <div
                ref={anchorRef}
                className="left-toolbar-overflow-anchor"
                onMouseEnter={() => openMenu(false)}
                onMouseLeave={scheduleClose}
            >
                <button
                    type="button"
                    className="sketch-toolbar-plus-btn"
                    data-open={open ? 'true' : 'false'}
                    aria-label={open ? tUi('关闭{0}', triggerLabel) : triggerLabel}
                    aria-expanded={open}
                    onClick={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        if (!open) {
                            openMenu(true);
                        } else if (pinnedOpen) {
                            closeMenuImmediately();
                        } else if (Date.now() - openedAtRef.current < 320) {
                            setPinnedOpen(true);
                        } else {
                            closeMenuImmediately();
                        }
                    }}
                >
                    <span className="sketch-toolbar-plus-btn__glyph" aria-hidden>
                        {triggerIcon ?? <Plus size={19} strokeWidth={2.75} />}
                    </span>
                </button>
            </div>
            {menuPortal}
        </>
    );
};
