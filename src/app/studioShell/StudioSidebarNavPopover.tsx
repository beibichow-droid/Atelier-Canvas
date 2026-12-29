import { ArrowDown, ArrowUp, GripVertical, RotateCcw, X } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';
import {
    STUDIO_NAV_META_BY_ID,
    applyStudioNavPreset,
    isStudioNavItemActive,
    isStudioSidebarNavCustomized,
    isStudioSidebarNavMinimal,
    moveStudioNavItem,
    reorderStudioNavBefore,
    splitStudioNavGroups,
    toggleStudioNavVisible,
    useStudioSidebarNav,
    type StudioNavGroup,
    type StudioNavId,
} from './studioSidebarNavStore';
import { studioSidebarCssVars, useStudioSidebarTheme } from './studioSidebarTheme';
import type { StudioView } from './studioShellStore';

export function StudioSidebarNavPopover({
    open,
    anchorEl,
    view,
    homeLanding,
    renderIcon,
    onNavigate,
    onClose,
}: {
    open: boolean;
    anchorEl: HTMLElement | null;
    view: StudioView;
    homeLanding: boolean;
    renderIcon: (id: StudioNavId, size?: number) => ReactNode;
    onNavigate: (id: StudioNavId) => void;
    onClose: () => void;
}) {
    useUiLanguage();
    const prefs = useStudioSidebarNav();
    const theme = useStudioSidebarTheme();
    const panelRef = useRef<HTMLDivElement>(null);
    const [position, setPosition] = useState<{ left: number; top: number }>({ left: 260, top: 88 });
    const [draggingId, setDraggingId] = useState<StudioNavId | null>(null);
    const [dropTargetId, setDropTargetId] = useState<StudioNavId | null>(null);

    const groups = splitStudioNavGroups(prefs);
    const hiddenSet = new Set<StudioNavId>(prefs.hidden);
    const visibleCount = prefs.order.length - prefs.hidden.length;
    const customized = isStudioSidebarNavCustomized(prefs);
    const isMinimal = isStudioSidebarNavMinimal(prefs);
    const isAll = prefs.hidden.length === 0;

    useLayoutEffect(() => {
        if (!open || !panelRef.current) return;
        const slot = document.querySelector('.studio-sidebar-slot');
        const sidebar = document.querySelector('.studio-sidebar');
        const showFullSidebar = !slot
            || slot.classList.contains('is-sidebar-preview')
            || slot.hasAttribute('data-sidebar-menu-open')
            || !!document.querySelector('.studio-root.is-sidebar-open');
        const sidebarRect = (showFullSidebar ? sidebar : slot)?.getBoundingClientRect()
            ?? sidebar?.getBoundingClientRect();
        const anchorRect = anchorEl?.getBoundingClientRect();
        const validAnchor = anchorRect && anchorRect.height > 4 ? anchorRect : null;
        const bounds = panelRef.current.getBoundingClientRect();
        const baseLeft = sidebarRect ? sidebarRect.right + 10 : (validAnchor ? validAnchor.right + 8 : 256);
        const baseTop = validAnchor ? validAnchor.top - 12 : (sidebarRect ? sidebarRect.top + 84 : 84);
        setPosition({
            left: Math.max(8, Math.min(baseLeft, window.innerWidth - bounds.width - 8)),
            top: Math.max(8, Math.min(baseTop, window.innerHeight - bounds.height - 8)),
        });
    }, [open, anchorEl, prefs.hidden.length]);

    useEffect(() => {
        if (!open) return;
        const frame = requestAnimationFrame(() => {
            panelRef.current?.querySelector<HTMLButtonElement>('[data-nav-popover-focus]')?.focus({ preventScroll: true });
        });
        const onPointerDown = (event: PointerEvent) => {
            const target = event.target as Node;
            if (panelRef.current?.contains(target)) return;
            if ((target as Element)?.closest?.('[data-nav-customize-trigger]')) return;
            onClose();
        };
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key === 'Escape') {
                event.preventDefault();
                event.stopPropagation();
                onClose();
            }
        };
        const onResize = () => onClose();
        window.addEventListener('pointerdown', onPointerDown);
        window.addEventListener('keydown', onKeyDown);
        window.addEventListener('resize', onResize);
        return () => {
            cancelAnimationFrame(frame);
            window.removeEventListener('pointerdown', onPointerDown);
            window.removeEventListener('keydown', onKeyDown);
            window.removeEventListener('resize', onResize);
        };
    }, [open, onClose]);

    if (!open) return null;

    const renderGroup = (group: StudioNavGroup, title: string, ids: StudioNavId[]) => (
        <div className="studio-nav-pop-section" key={group}>
            <div className="studio-nav-pop-section-head">
                <span>{tUi(title)}</span>
                <small>{ids.filter((id) => !hiddenSet.has(id)).length}/{ids.length}</small>
            </div>
            <div className="studio-nav-pop-list">
                {ids.map((id, index) => {
                    const meta = STUDIO_NAV_META_BY_ID[id];
                    const visible = !hiddenSet.has(id);
                    const locked = visible && visibleCount <= 1;
                    const active = isStudioNavItemActive(id, view, homeLanding);
                    const isDrop = dropTargetId === id && draggingId !== null && draggingId !== id;
                    const canDrop = draggingId !== null && STUDIO_NAV_META_BY_ID[draggingId].group === group;
                    return (
                        <div
                            key={id}
                            className={`studio-nav-pop-row${visible ? '' : ' is-hidden'}${active ? ' is-current' : ''}${draggingId === id ? ' is-dragging' : ''}${isDrop ? ' is-drop-before' : ''}`}
                            draggable
                            onDragStart={(event) => {
                                setDraggingId(id);
                                event.dataTransfer.effectAllowed = 'move';
                                event.dataTransfer.setData('text/plain', id);
                            }}
                            onDragOver={(event) => {
                                if (!canDrop) return;
                                event.preventDefault();
                                event.dataTransfer.dropEffect = 'move';
                                if (dropTargetId !== id) setDropTargetId(id);
                            }}
                            onDragLeave={() => {
                                if (dropTargetId === id) setDropTargetId(null);
                            }}
                            onDrop={(event) => {
                                if (!canDrop || !draggingId) return;
                                event.preventDefault();
                                reorderStudioNavBefore(draggingId, id);
                                setDraggingId(null);
                                setDropTargetId(null);
                            }}
                            onDragEnd={() => {
                                setDraggingId(null);
                                setDropTargetId(null);
                            }}
                        >
                            <span className="studio-nav-pop-grip" aria-hidden="true">
                                <GripVertical size={12} strokeWidth={1.7} />
                            </span>
                            <button
                                type="button"
                                className="studio-nav-pop-jump"
                                title={tUi('前往{0}', tUi(meta.label))}
                                onClick={() => {
                                    onNavigate(id);
                                    onClose();
                                }}
                            >
                                <span className="studio-nav-pop-ic">{renderIcon(id, 14)}</span>
                                <span className="studio-nav-pop-text">
                                    <strong>{tUi(meta.label)}</strong>
                                    <small>{tUi(meta.desc)}</small>
                                </span>
                                {active && <span className="studio-nav-pop-dot" aria-label={tUi('当前页面')} />}
                            </button>
                            <span className="studio-nav-pop-move">
                                <button
                                    type="button"
                                    disabled={index === 0}
                                    aria-label={tUi('上移 {0}', tUi(meta.label))}
                                    title={tUi('上移')}
                                    onClick={() => moveStudioNavItem(id, -1)}
                                >
                                    <ArrowUp size={11} strokeWidth={1.8} />
                                </button>
                                <button
                                    type="button"
                                    disabled={index === ids.length - 1}
                                    aria-label={tUi('下移 {0}', tUi(meta.label))}
                                    title={tUi('下移')}
                                    onClick={() => moveStudioNavItem(id, 1)}
                                >
                                    <ArrowDown size={11} strokeWidth={1.8} />
                                </button>
                            </span>
                            <button
                                type="button"
                                role="switch"
                                aria-checked={visible}
                                aria-label={tUi(visible ? '隐藏 {0}' : '显示 {0}', tUi(meta.label))}
                                title={locked ? tUi('至少保留一个导航入口') : tUi(visible ? '从侧栏隐藏' : '在侧栏显示')}
                                disabled={locked}
                                className={`studio-nav-switch${visible ? ' is-on' : ''}`}
                                onClick={() => toggleStudioNavVisible(id)}
                            >
                                <span />
                            </button>
                        </div>
                    );
                })}
            </div>
        </div>
    );

    return createPortal(
        <div
            ref={panelRef}
            role="dialog"
            aria-label={tUi('自定义侧栏导航')}
            className="studio-nav-popover"
            style={{ ...studioSidebarCssVars(theme), ...position } as CSSProperties}
        >
            <div className="studio-nav-pop-head">
                <div className="studio-nav-pop-title">
                    <strong>{tUi('自定义导航')}</strong>
                    <span>{tUi('勾选常用入口，隐藏项仍可点开直达')}</span>
                </div>
                <button
                    type="button"
                    data-nav-popover-focus
                    className="studio-nav-pop-close"
                    aria-label={tUi('关闭')}
                    onClick={onClose}
                >
                    <X size={14} strokeWidth={1.8} />
                </button>
            </div>
            <div className="studio-nav-pop-presets" role="group" aria-label={tUi('显示预设')}>
                <button
                    type="button"
                    className={`studio-nav-preset-pill${isAll ? ' is-active' : ''}`}
                    aria-pressed={isAll}
                    onClick={() => applyStudioNavPreset('all')}
                >
                    {tUi('全部显示')}
                </button>
                <button
                    type="button"
                    className={`studio-nav-preset-pill${isMinimal ? ' is-active' : ''}`}
                    aria-pressed={isMinimal}
                    onClick={() => applyStudioNavPreset('minimal')}
                >
                    {tUi('精简模式')}
                </button>
                {customized && (
                    <button
                        type="button"
                        className="studio-nav-preset-reset"
                        onClick={() => applyStudioNavPreset('reset')}
                        title={tUi('恢复默认排序与显示')}
                    >
                        <RotateCcw size={11} strokeWidth={1.8} />
                        {tUi('恢复默认')}
                    </button>
                )}
            </div>
            <div className="studio-nav-pop-body">
                {renderGroup('core', '核心', groups.core)}
                {renderGroup('tools', '常用工具', groups.tools)}
            </div>
        </div>,
        document.body,
    );
}
