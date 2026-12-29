/**
 * 画布分组画廊 — 分组列表，点击跳转至分组区域。
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
    Box,
    ChevronLeft,
    ChevronRight,
    ChevronsLeft,
    ChevronsRight,
    X,
} from 'lucide-react';
import type { CanvasNode, NodeGroup } from '../../types';
import { getGroupFrameBounds } from '../../utils/groupHelpers';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


const PAGE_SIZE = 20;

interface CanvasNavigatorGroupGalleryProps {
    nodes: CanvasNode[];
    groups: NodeGroup[];
    isDark: boolean;
    onClose: () => void;
    onGroupFocus?: (group: NodeGroup) => void;
}

export function CanvasNavigatorGroupGallery({
    nodes,
    groups,
    isDark,
    onClose,
    onGroupFocus,
}: CanvasNavigatorGroupGalleryProps) {
    useUiLanguage();
    const [page, setPage] = useState(0);
    const listRef = useRef<HTMLDivElement>(null);

    const visibleGroups = useMemo(
        () =>
            groups.filter((g) => {
                const count = g.nodeIds?.length ?? 0;
                if (count === 0) return false;
                if (g.collapsed) return true;
                const bounds = getGroupFrameBounds(g, nodes);
                return bounds.width > 0 && bounds.height > 0;
            }),
        [groups, nodes],
    );

    const totalPages = Math.max(1, Math.ceil(visibleGroups.length / PAGE_SIZE));
    const safePage = Math.min(page, totalPages - 1);
    const pageGroups = visibleGroups.slice(safePage * PAGE_SIZE, safePage * PAGE_SIZE + PAGE_SIZE);

    useEffect(() => {
        if (listRef.current) listRef.current.scrollTop = 0;
    }, [safePage]);

    useEffect(() => {
        if (safePage > totalPages - 1) setPage(Math.max(0, totalPages - 1));
    }, [safePage, totalPages]);

    const handleGroupClick = useCallback(
        (group: NodeGroup) => {
            onGroupFocus?.(group);
        },
        [onGroupFocus],
    );

    const shellClass = isDark
        ? 'border-[rgba(255,255,255,0.06)] bg-[#1f1f1f] shadow-[0_20px_60px_rgba(0,0,0,0.55)]'
        : 'border-[rgba(0,0,0,0.18)] bg-white shadow-[0_20px_60px_rgba(0,0,0,0.15)]';
    const itemHoverClass = isDark ? 'hover:bg-zinc-800/75' : 'hover:bg-zinc-100';
    const iconShellClass = isDark ? 'bg-zinc-800/90 text-zinc-400' : 'bg-zinc-100 text-zinc-500';

    return (
        <div
            className={`flex w-[min(88vw,248px)] flex-col overflow-hidden rounded-[22px] border ${shellClass}`}
            data-canvas-navigator-group-gallery="true"
            onMouseDown={(e) => e.stopPropagation()}
        >
            <div className="flex shrink-0 items-center justify-between px-3 pb-2 pt-3">
                <h2 className={`text-sm font-semibold ${isDark ? 'text-zinc-100' : 'text-zinc-800'}`}>
                    {tUi("分组")}</h2>
                <button
                    type="button"
                    className={`flex h-7 w-7 items-center justify-center rounded-lg transition-colors ${
                        isDark ? 'text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200' : 'text-zinc-500 hover:bg-zinc-100'
                    }`}
                    onClick={onClose}
                    aria-label={tUi("关闭")}
                >
                    <X size={15} />
                </button>
            </div>

            <div
                ref={listRef}
                className="rh-scroll-minimal custom-scrollbar h-[min(58vh,480px)] shrink-0 overflow-y-auto px-2 pb-2"
            >
                {pageGroups.length === 0 ? (
                    <div
                        className={`mx-2 my-1 rounded-[10px] px-3 py-4 text-center text-[11px] leading-[1.8] ${
                            isDark ? 'bg-black/15 text-white/38' : 'bg-zinc-100 text-zinc-400'
                        }`}
                    >
                        {tUi("暂无分组")}</div>
                ) : (
                    pageGroups.map((group, idx) => {
                        const globalIndex = safePage * PAGE_SIZE + idx + 1;
                        const nodeCount = group.nodeIds?.length ?? 0;
                        const label = group.name?.trim() || '未命名组';
                        return (
                            <button
                                key={group.id}
                                type="button"
                                className={`flex w-full items-center gap-2 rounded-xl px-2 py-1.5 text-left transition-colors ${itemHoverClass}`}
                                onClick={() => handleGroupClick(group)}
                            >
                                <div className="relative shrink-0">
                                    <div
                                        className={`flex h-10 w-10 items-center justify-center rounded-lg border ${iconShellClass}`}
                                        style={{
                                            borderColor: group.color
                                                ? `${group.color}55`
                                                : isDark
                                                  ? 'rgba(63,63,70,0.6)'
                                                  : 'rgba(228,228,231,0.9)',
                                        }}
                                    >
                                        <Box size={16} />
                                    </div>
                                    <span
                                        className={`absolute -left-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full px-0.5 text-[9px] font-semibold ${
                                            isDark ? 'bg-zinc-950/85 text-zinc-100' : 'bg-white/95 text-zinc-800'
                                        }`}
                                    >
                                        {globalIndex}
                                    </span>
                                </div>
                                <div className="min-w-0 flex-1">
                                    <div
                                        className={`truncate text-xs font-medium ${isDark ? 'text-zinc-100' : 'text-zinc-800'}`}
                                    >
                                        {label}
                                    </div>
                                    <div className={`truncate text-[10px] ${isDark ? 'text-zinc-500' : 'text-zinc-400'}`}>
                                        {nodeCount}{tUi(" 个节点")}{group.collapsed
                                            ? group.stackMode === 'card'
                                                ? tUi(" · 已折叠")
                                                : tUi(" · 已收纳")
                                            : ''}
                                    </div>
                                </div>
                                <ChevronRight
                                    size={14}
                                    className={`shrink-0 ${isDark ? 'text-zinc-600' : 'text-zinc-300'}`}
                                />
                            </button>
                        );
                    })
                )}
            </div>

            {totalPages > 1 && (
                <div
                    className="flex shrink-0 items-center justify-center gap-1 border-t px-3 py-2.5"
                    style={{ borderColor: isDark ? 'rgba(63,63,70,0.45)' : 'rgba(228,228,231,0.9)' }}
                >
                    <button
                        type="button"
                        className={`flex h-7 w-7 items-center justify-center rounded-lg transition-colors disabled:opacity-30 ${isDark ? 'hover:bg-zinc-800' : 'hover:bg-zinc-100'}`}
                        disabled={safePage <= 0}
                            onClick={() => setPage(Math.max(0, safePage - 4))}
                            title={tUi("向前4页")}
                            aria-label={tUi("向前4页")}
                    >
                        <ChevronsLeft size={14} />
                    </button>
                    <button
                        type="button"
                        className={`flex h-7 w-7 items-center justify-center rounded-lg transition-colors disabled:opacity-30 ${isDark ? 'hover:bg-zinc-800' : 'hover:bg-zinc-100'}`}
                        disabled={safePage <= 0}
                        onClick={() => setPage((p) => Math.max(0, p - 1))}
                        aria-label={tUi("上一页")}
                    >
                        <ChevronLeft size={14} />
                    </button>
                    <span
                        className={`min-w-[52px] text-center text-xs tabular-nums ${isDark ? 'text-zinc-300' : 'text-zinc-600'}`}
                    >
                        {visibleGroups.length === 0 ? '0 / 0' : `${safePage + 1} / ${totalPages}`}
                    </span>
                    <button
                        type="button"
                        className={`flex h-7 w-7 items-center justify-center rounded-lg transition-colors disabled:opacity-30 ${isDark ? 'hover:bg-zinc-800' : 'hover:bg-zinc-100'}`}
                        disabled={safePage >= totalPages - 1}
                        onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}
                        aria-label={tUi("下一页")}
                    >
                        <ChevronRight size={14} />
                    </button>
                    <button
                        type="button"
                        className={`flex h-7 w-7 items-center justify-center rounded-lg transition-colors disabled:opacity-30 ${isDark ? 'hover:bg-zinc-800' : 'hover:bg-zinc-100'}`}
                        disabled={safePage >= totalPages - 1}
                            onClick={() => setPage(Math.min(totalPages - 1, safePage + 4))}
                            title={tUi("向后4页")}
                            aria-label={tUi("向后4页")}
                    >
                        <ChevronsRight size={14} />
                    </button>
                </div>
            )}
        </div>
    );
}
