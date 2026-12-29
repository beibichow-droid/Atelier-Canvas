/**
 * ProjectSwitcherMenu - 顶栏项目名下拉：搜索最近画布 / 打开 / 新建
 */

import React, {
    memo,
    startTransition,
    useCallback,
    useEffect,
    useLayoutEffect,
    useMemo,
    useRef,
    useState,
} from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown, Folder, Plus, Search } from 'lucide-react';
import type { ProjectMeta } from '../../utils/projectStore';
import { useProjectPrivacy, privateProjectName } from '../../utils/projectPrivacy';
import { getDisplayProjectName } from '../../utils/helpers';
import {
    PROJECT_SWITCHER_ALIGN_NUDGE,
    PROJECT_SWITCHER_GAP,
    PROJECT_SWITCHER_LIST_MAX_HEIGHT,
    PROJECT_SWITCHER_PANEL_WIDTH,
    measureProjectSwitcherHeightObstaclesFromDom,
    resolveProjectSwitcherListMaxHeight,
} from '../../utils/projectSwitcherPlacement';
import { getUiLocale, tUi, useUiLanguage } from '../../i18n/uiLanguage';


export interface ProjectSwitcherMenuProps {
    isDark: boolean;
    projectName: string;
    projects: ProjectMeta[];
    currentProjectId: string | null;
    isLoading?: boolean;
    projectNameRef?: React.RefObject<HTMLSpanElement | null>;
    onRefreshList: () => Promise<ProjectMeta[] | void>;
    onOpenProject: (id: string, projectNameForSync?: string) => void | Promise<void>;
    onCreateNew: () => void;
    onRenameStart: () => void;
}

/** 最后操作日期：今天显示时间，今年显示月/日，跨年带年份 */
function formatUpdatedAt(ts: number): string {
    if (!ts || !Number.isFinite(ts)) return '';
    const d = new Date(ts);
    if (Number.isNaN(d.getTime())) return '';
    const now = new Date();
    if (d.toDateString() === now.toDateString()) {
        return d.toLocaleTimeString(getUiLocale(), { hour: '2-digit', minute: '2-digit' });
    }
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    if (d.getFullYear() === now.getFullYear()) {
        return `${mm}/${dd}`;
    }
    return `${d.getFullYear()}/${mm}/${dd}`;
}

const ProjectRow = memo(function ProjectRow({
    project,
    active,
    disabled = false,
    isDark,
    onOpen,
}: {
    project: ProjectMeta;
    active: boolean;
    disabled?: boolean;
    isDark: boolean;
    onOpen: (project: ProjectMeta) => void;
}) {
    useUiLanguage();
    // 暗色对齐参考：白字 + 低透明悬停，不用偏冷的 zinc-800 块面
    const privacy = useProjectPrivacy();
    const textMain = isDark ? 'text-white/90' : 'text-zinc-800';
    const textMuted = isDark ? 'text-white/35' : 'text-zinc-400';
    const itemHover = isDark ? 'hover:bg-white/[0.06]' : 'hover:bg-zinc-50';
    const updatedLabel = formatUpdatedAt(project.updatedAt);

    return (
        <button
            type="button"
            role="menuitem"
            disabled={disabled}
            onPointerDown={(e) => {
                if (e.button !== 0) return;
                e.preventDefault();
                e.stopPropagation();
                onOpen(project);
            }}
            onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                if (e.detail === 0) onOpen(project);
            }}
            className={`flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left transition-colors duration-75 ${itemHover} ${
                active ? (isDark ? 'bg-white/[0.08]' : 'bg-zinc-100') : ''
            } disabled:opacity-50`}
        >
            <Folder size={15} className={`shrink-0 ${active ? textMain : textMuted}`} />
            <span className={`min-w-0 flex-1 truncate text-xs font-medium ${textMain}`}>
                {privateProjectName(getDisplayProjectName(project.name), privacy)}
            </span>
            {updatedLabel ? (
                <span className={`shrink-0 tabular-nums text-[11px] ${textMuted}`} title={tUi("最后操作")}>
                    {updatedLabel}
                </span>
            ) : null}
            {active && <Check size={14} strokeWidth={2.25} className={`shrink-0 ${isDark ? 'text-white' : textMain}`} />}
        </button>
    );
});

const ProjectSwitcherMenuComponent: React.FC<ProjectSwitcherMenuProps> = ({
    isDark,
    projectName,
    projects,
    currentProjectId,
    isLoading = false,
    projectNameRef,
    onRefreshList,
    onOpenProject,
    onCreateNew,
    onRenameStart,
}) => {
    useUiLanguage();
    const privacy = useProjectPrivacy();
    const [open, setOpen] = useState(false);
    const [panelVisible, setPanelVisible] = useState(false);
    const [query, setQuery] = useState('');
    const [listMaxHeight, setListMaxHeight] = useState(PROJECT_SWITCHER_LIST_MAX_HEIGHT);
    const [menuPos, setMenuPos] = useState({ top: 0, left: 0 });
    const rootRef = useRef<HTMLDivElement>(null);
    const triggerRef = useRef<HTMLButtonElement>(null);
    const menuRef = useRef<HTMLDivElement>(null);
    const ignoreNextToggleRef = useRef(false);
    const currentProjectIdRef = useRef(currentProjectId);
    currentProjectIdRef.current = currentProjectId;

    const syncListHeight = useCallback(() => {
        const trigger = triggerRef.current;
        if (!trigger) return;
        const triggerRect = trigger.getBoundingClientRect();
        const menuTop = triggerRect.bottom + PROJECT_SWITCHER_GAP;
        const menuLeft = triggerRect.left - PROJECT_SWITCHER_ALIGN_NUDGE;
        setMenuPos({ top: menuTop, left: menuLeft });
        setListMaxHeight(resolveProjectSwitcherListMaxHeight({
            menuTop,
            menuLeft,
            menuWidth: PROJECT_SWITCHER_PANEL_WIDTH,
            viewportHeight: window.innerHeight,
            obstacles: measureProjectSwitcherHeightObstaclesFromDom(),
        }));
    }, []);

    const displayName = privateProjectName(getDisplayProjectName(projectName || '', '未命名项目'), privacy);

    const filteredProjects = useMemo(() => {
        const q = query.trim().toLowerCase();
        if (!q) return projects;
        return projects.filter((p) => (p.name || '').toLowerCase().includes(q));
    }, [projects, query]);

    useEffect(() => {
        if (!open) {
            setPanelVisible(false);
            setQuery('');
            setListMaxHeight(PROJECT_SWITCHER_LIST_MAX_HEIGHT);
            return;
        }

        // 先画出菜单壳，再进场，避免首帧卡顿
        const showRaf = requestAnimationFrame(() => {
            setPanelVisible(true);
        });

        // 列表刷新放到空闲时段，不挡打开动画；不自动聚焦搜索框（光标仅用户点击后出现）
        const refresh = () => {
            startTransition(() => {
                void onRefreshList();
            });
        };
        let idleId: number | undefined;
        let timeoutId: number | undefined;
        if (typeof window.requestIdleCallback === 'function') {
            idleId = window.requestIdleCallback(refresh, { timeout: 400 });
        } else {
            timeoutId = window.setTimeout(refresh, 0);
        }

        return () => {
            cancelAnimationFrame(showRaf);
            if (idleId != null && typeof window.cancelIdleCallback === 'function') {
                window.cancelIdleCallback(idleId);
            }
            if (timeoutId != null) window.clearTimeout(timeoutId);
        };
    }, [open, onRefreshList]);

    useLayoutEffect(() => {
        if (!open) return;
        syncListHeight();
        const onResize = () => syncListHeight();
        window.addEventListener('resize', onResize);
        window.visualViewport?.addEventListener('resize', onResize);
        const observed = document.querySelectorAll(
            '.left-toolbar-dock-side, [data-canvas-bottom-left-dock="true"]',
        );
        const ro = observed.length ? new ResizeObserver(onResize) : null;
        observed.forEach((el) => ro?.observe(el));
        return () => {
            window.removeEventListener('resize', onResize);
            window.visualViewport?.removeEventListener('resize', onResize);
            ro?.disconnect();
        };
    }, [open, syncListHeight]);

    useEffect(() => {
        if (!open) return;
        const onDoc = (e: MouseEvent) => {
            const target = e.target as Node;
            if (rootRef.current?.contains(target) || menuRef.current?.contains(target)) return;
            setOpen(false);
        };
        document.addEventListener('mousedown', onDoc, true);
        return () => document.removeEventListener('mousedown', onDoc, true);
    }, [open]);

    const close = useCallback(() => setOpen(false), []);

    const handleToggle = useCallback((e: React.MouseEvent) => {
        e.preventDefault();
        e.stopPropagation();
        if (ignoreNextToggleRef.current) {
            ignoreNextToggleRef.current = false;
            return;
        }
        // 立刻开合，去掉双击判定延迟
        setOpen((v) => !v);
    }, []);

    const handleRename = useCallback(
        (e: React.MouseEvent) => {
            e.preventDefault();
            e.stopPropagation();
            // 双击序列里第二次 click 会再 toggle，忽略一次
            ignoreNextToggleRef.current = true;
            setOpen(false);
            onRenameStart();
        },
        [onRenameStart],
    );

    const handleOpen = useCallback(
        (project: ProjectMeta) => {
            if (project.id !== currentProjectIdRef.current) {
                void onOpenProject(project.id, project.name);
            }
            close();
        },
        [close, onOpenProject],
    );

    const handleCreate = useCallback(
        (e: React.MouseEvent) => {
            e.preventDefault();
            e.stopPropagation();
            close();
            onCreateNew();
        },
        [close, onCreateNew],
    );

    // 与侧边 .sketch-toolbar / .sketch-toolbar-dark 同色；无投影
    const panelBg = isDark
        ? 'border-white/[0.06] bg-[#212121] text-white shadow-none'
        : 'border-black/18 bg-white text-zinc-900 shadow-none';
    const textMain = isDark ? 'text-white/90' : 'text-zinc-800';
    const textMuted = isDark ? 'text-white/35' : 'text-zinc-400';
    const inputBg = isDark
        ? 'border-white/[0.06] bg-[#2c2c2c] text-white/90 placeholder:text-white/30'
        : 'border-zinc-200 bg-zinc-50 text-zinc-800 placeholder:text-zinc-400';
    const divider = isDark ? 'border-white/[0.08]' : 'border-zinc-100';
    const itemHover = isDark ? 'hover:bg-white/[0.06]' : 'hover:bg-zinc-50';

    return (
        <div className="relative min-w-0" ref={rootRef}>
            <button
                ref={triggerRef}
                type="button"
                onClick={handleToggle}
                onDoubleClick={handleRename}
                className={`group flex max-w-[220px] items-center gap-1 rounded-md px-1 py-0.5 text-sm transition-colors duration-75 ${
                    isDark
                        ? 'text-white/55 hover:bg-white/[0.06] hover:text-white/90'
                        : 'text-zinc-500 hover:bg-zinc-200/70 hover:text-zinc-800'
                }`}
                title={tUi("点击切换项目；双击重命名")}
                aria-expanded={open}
                aria-haspopup="menu"
            >
                <span ref={projectNameRef as React.RefObject<HTMLSpanElement>} className="truncate">
                    {displayName}
                </span>
                <ChevronDown
                    size={14}
                    strokeWidth={2}
                    className={`shrink-0 opacity-70 transition-transform duration-150 ease-out ${open ? 'rotate-180' : ''}`}
                />
            </button>

            {open && typeof document !== 'undefined' && createPortal(
                <div
                    ref={menuRef}
                    role="menu"
                    className={`fixed z-[20000] w-[280px] overflow-hidden rounded-2xl border will-change-transform ${panelBg} ${
                        panelVisible
                            ? 'opacity-100 translate-y-0'
                            : 'opacity-0 -translate-y-1'
                    }`}
                    style={{
                        top: menuPos.top,
                        left: menuPos.left,
                        transition: 'opacity 120ms ease-out, transform 120ms ease-out',
                    }}
                    onMouseDown={(e) => e.stopPropagation()}
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={(e) => e.stopPropagation()}
                >
                    <div className="p-2.5 pb-2">
                        <label className={`flex items-center gap-2 rounded-xl border px-2.5 py-2 ${inputBg}`}>
                            <Search size={14} className={`shrink-0 ${textMuted}`} />
                            <input
                                type={privacy ? 'password' : 'search'}
                                value={query}
                                onChange={(e) => setQuery(e.target.value)}
                                placeholder={tUi("搜索画布")}
                                className="min-w-0 flex-1 bg-transparent text-xs outline-none"
                            />
                        </label>
                    </div>

                    <div
                        className="rh-scroll-minimal overflow-y-auto px-1.5 pb-1.5 contain-content"
                        style={{ maxHeight: listMaxHeight }}
                    >
                        {filteredProjects.length === 0 ? (
                            <div className={`px-3 py-6 text-center text-xs ${textMuted}`}>
                                {isLoading ? tUi("加载中…") : query.trim() ? tUi("未找到匹配画布") : tUi("暂无最近项目")}
                            </div>
                        ) : (
                            filteredProjects.map((project) => (
                                <ProjectRow
                                    key={project.id}
                                    project={project}
                                    active={project.id === currentProjectId}
                                    isDark={isDark}
                                    onOpen={handleOpen}
                                />
                            ))
                        )}
                    </div>

                    <div className={`border-t ${divider} p-1.5`}>
                        <button
                            type="button"
                            role="menuitem"
                            onClick={handleCreate}
                            className={`flex w-full items-center gap-2 rounded-lg px-2.5 py-2.5 text-xs font-medium transition-colors duration-75 ${itemHover} ${textMain}`}
                        >
                            <Plus size={15} strokeWidth={2.25} className="shrink-0" />
                            <span>{tUi("新建画布")}</span>
                        </button>
                    </div>
                </div>,
                document.body,
            )}
        </div>
    );
};

export const ProjectSwitcherMenu = memo(ProjectSwitcherMenuComponent);
export default ProjectSwitcherMenu;
