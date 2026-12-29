import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Download, LocateFixed, Pencil, Trash2 } from 'lucide-react';
import type { CanvasNode } from '../../../types';
import {
    collectPinGroups,
    isPinnableNode,
    pinKindLabel,
    pinKindOf,
    toPinNodeRecord,
    type PinColorId,
    type PinMediaKind,
} from '../../../utils/canvasColorPins';
import {
    clearCanvasPinFilter,
    loadCanvasPinGroupNames,
    setCanvasPinGroupName,
    setCanvasPinGroupOpen,
    useCanvasPinFilterState,
    syncCanvasPinFilterDom,
    setCanvasPinGroupsVisible,
} from '../../../stores/canvasPinStore';
import {
    downloadPinnedNodes,
    locatePinnedNode,
    removeAllPinsFromGroup,
} from '../../../stores/canvasPinActionsStore';
import './canvasPin.css';
import { tUi, useUiLanguage } from '../../../i18n/uiLanguage';


const NAMES_STORAGE_PREFIX = 'qiaodoumayi-pin-color-groups:';


function loadStoredNames(projectId: string | null | undefined): Partial<Record<PinColorId, string>> {
    if (!projectId || typeof localStorage === 'undefined') return {};
    try {
        const raw = localStorage.getItem(`${NAMES_STORAGE_PREFIX}${projectId}`);
        if (!raw) return {};
        const parsed = JSON.parse(raw) as unknown;
        if (!parsed || typeof parsed !== 'object') return {};
        return parsed as Partial<Record<PinColorId, string>>;
    } catch {
        return {};
    }
}

function saveStoredNames(projectId: string | null | undefined, names: Partial<Record<PinColorId, string>>): void {
    if (!projectId || typeof localStorage === 'undefined') return;
    try {
        localStorage.setItem(`${NAMES_STORAGE_PREFIX}${projectId}`, JSON.stringify(names));
    } catch {
        /* ignore */
    }
}

function KindThumb({ thumbnail, kind, label }: { thumbnail: string; kind: PinMediaKind; label: string }) {
    useUiLanguage();
    const [failed, setFailed] = useState(false);
    if (thumbnail && !failed) {
        return (
            <img
                src={thumbnail}
                alt=""
                className="h-10 w-10 shrink-0 rounded-lg object-cover"
                data-testid="canvas-tag-object-thumbnail"
                onError={() => setFailed(true)}
            />
        );
    }
    return (
        <span
            className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-black/5 text-xs text-zinc-400"
            aria-hidden
        >
            {pinKindLabel(kind)}
            <span className="sr-only">{label}</span>
        </span>
    );
}

export function CanvasPinGroupBar({
    nodes,
    isDark,
    projectId,
}: {
    nodes: CanvasNode[];
    isDark: boolean;
    projectId?: string | null;
}) {
    useUiLanguage();
    const { filteredGroupId, groupNames, locatedObjectId } = useCanvasPinFilterState();
    const groups = useMemo(() => collectPinGroups(nodes), [nodes]);
    const [renamingId, setRenamingId] = useState<PinColorId | null>(null);
    const [renameDraft, setRenameDraft] = useState('');
    const [confirmClearId, setConfirmClearId] = useState<PinColorId | null>(null);
    const menuRef = useRef<HTMLDivElement | null>(null);
    const listRef = useRef<HTMLDivElement | null>(null);

    useEffect(() => {
        loadCanvasPinGroupNames(loadStoredNames(projectId));
        syncCanvasPinFilterDom();
    }, [projectId]);

    useLayoutEffect(() => {
        setCanvasPinGroupsVisible(groups.length > 0);
        return () => setCanvasPinGroupsVisible(false);
    }, [groups.length]);

    useEffect(() => {
        if (!filteredGroupId) return;
        if (!groups.some((group) => group.color.id === filteredGroupId)) {
            clearCanvasPinFilter();
            setConfirmClearId(null);
            setRenamingId(null);
        }
    }, [filteredGroupId, groups]);

    useEffect(() => {
        if (!filteredGroupId) return;
        const onKey = (event: KeyboardEvent) => {
            if (event.key === 'Escape') {
                clearCanvasPinFilter();
                setConfirmClearId(null);
                setRenamingId(null);
            }
        };
        const onPointer = (event: PointerEvent) => {
            const target = event.target as HTMLElement | null;
            if (target?.closest('[data-canvas-pin-ui]')) return;
            clearCanvasPinFilter();
            setConfirmClearId(null);
            setRenamingId(null);
        };
        window.addEventListener('keydown', onKey);
        window.addEventListener('pointerdown', onPointer, true);
        return () => {
            window.removeEventListener('keydown', onKey);
            window.removeEventListener('pointerdown', onPointer, true);
        };
    }, [filteredGroupId]);

    useLayoutEffect(() => {
        if (!locatedObjectId) return;
        listRef.current
            ?.querySelector(`[data-object-id="${locatedObjectId}"]`)
            ?.scrollIntoView({ block: 'nearest' });
    }, [locatedObjectId]);

    const commitRename = useCallback((groupId: PinColorId) => {
        setCanvasPinGroupName(groupId, renameDraft);
        saveStoredNames(projectId, {
            ...groupNames,
            [groupId]: renameDraft.trim() || undefined,
        });
        setRenamingId(null);
    }, [groupNames, projectId, renameDraft]);

    if (!groups.length) return null;

    const openGroup = groups.find((group) => group.color.id === filteredGroupId) ?? null;
    const openNodes = openGroup
        ? openGroup.nodeIds
            .map((id) => nodes.find((node) => node.id === id))
            .filter((node): node is CanvasNode => Boolean(node))
        : [];
    const openRecords = openNodes.map(toPinNodeRecord);
    const canDownload = openNodes.some((node) => pinKindOf(node.type) !== 'text' && isPinnableNode(node));
    const openName = openGroup
        ? (groupNames[openGroup.color.id] || openGroup.color.name)
        : '';

    return (
        <div
            className="pointer-events-auto absolute top-[12px] left-1/2 z-[10000] flex -translate-x-1/2 flex-col items-center overflow-visible"
            data-canvas-pin-ui="bar"
        >
            <div
                role="toolbar"
                className="relative flex h-7 shrink-0 items-center overflow-visible"
                data-testid="canvas-tag-toolbar"
            >
                {groups.map((group) => {
                    const open = filteredGroupId === group.color.id;
                    const name = groupNames[group.color.id] || group.color.name;
                    return (
                        <button
                            key={group.color.id}
                            type="button"
                            role="tab"
                            aria-selected={open}
                            data-canvas-pin-ui="chip"
                            data-canvas-tag-id={group.color.id}
                            className={`flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-lg bg-transparent ${
                                open ? (isDark ? 'bg-white/10' : 'bg-black/5') : ''
                            }`}
                            aria-label={`${name}（${group.count}）`}
                            title={`${name}（${group.count}）`}
                            onClick={(event) => {
                                event.stopPropagation();
                                setConfirmClearId(null);
                                setRenamingId(null);
                                setCanvasPinGroupOpen(group.color.id, !open);
                            }}
                        >
                            <span
                                className="canvas-pin-bar-dot"
                                style={{ backgroundColor: group.color.hex }}
                            />
                        </button>
                    );
                })}
            </div>
            {openGroup ? (
                <div
                    ref={menuRef}
                    data-canvas-pin-ui="menu"
                    data-testid="canvas-tag-panel"
                    data-theme={isDark ? 'dark' : 'light'}
                    className="canvas-pin-panel absolute top-full mt-2"
                    role="dialog"
                    aria-label={tUi("标签「{0}」的内容", openName)}
                    onMouseDown={(event) => event.stopPropagation()}
                    onPointerDown={(event) => event.stopPropagation()}
                >
                    <header
                        className="flex shrink-0 items-center justify-between"
                        style={{ height: 52, padding: '12px 16px 4px' }}
                    >
                        <h2 className="flex min-w-0 items-center gap-1 text-sm font-medium">
                            <span
                                aria-hidden
                                className="canvas-pin-bar-dot shrink-0"
                                style={{ backgroundColor: openGroup.color.hex }}
                            />
                            {renamingId === openGroup.color.id ? (
                                <input
                                    autoFocus
                                    value={renameDraft}
                                    onChange={(event) => setRenameDraft(event.target.value)}
                                    onBlur={() => commitRename(openGroup.color.id)}
                                    onKeyDown={(event) => {
                                        if (event.key === 'Enter') {
                                            event.preventDefault();
                                            commitRename(openGroup.color.id);
                                        } else if (event.key === 'Escape') {
                                            event.preventDefault();
                                            setRenamingId(null);
                                        }
                                    }}
                                    className={`h-7 min-w-0 flex-1 rounded-md border bg-transparent px-2 text-sm outline-none ${
                                        isDark ? 'border-white/15 text-white' : 'border-zinc-200 text-zinc-900'
                                    }`}
                                    aria-label={tUi("标签名称")}
                                />
                            ) : (
                                <>
                                    <span className="truncate">{openName}</span>
                                    <button
                                        type="button"
                                        className={`inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md ${
                                            isDark ? 'text-zinc-500 hover:text-zinc-200' : 'text-zinc-400 hover:text-zinc-700'
                                        }`}
                                        title={tUi("重命名")}
                                        aria-label={tUi("重命名 {0}", openName)}
                                        onClick={() => {
                                            setRenamingId(openGroup.color.id);
                                            setRenameDraft(openName);
                                        }}
                                    >
                                        <Pencil size={13} />
                                    </button>
                                </>
                            )}
                            <span
                                className="shrink-0 tabular-nums"
                                data-testid="canvas-tag-panel-count"
                            >
                                {openGroup.count}
                            </span>
                        </h2>
                        {openGroup.count === 0 ? null : (
                            <button
                                type="button"
                                aria-label={tUi("移除“{0}”的全部内容", openName)}
                                data-testid="canvas-tag-panel-delete-glyph"
                                className={`inline-flex h-6 w-6 items-center justify-center rounded-md ${
                                    isDark ? 'text-zinc-500 hover:text-zinc-200' : 'text-zinc-400 hover:text-zinc-700'
                                }`}
                                onClick={() => setConfirmClearId(openGroup.color.id)}
                            >
                                <Trash2 size={14} />
                            </button>
                        )}
                    </header>
                    <div
                        ref={listRef}
                        className="relative flex min-h-0 flex-1 flex-col overflow-y-auto pr-2"
                        data-canvas-tag-object-list=""
                    >
                        {openRecords.length === 0 ? (
                            <div className={`flex flex-1 items-center justify-center px-4 py-8 text-[13px] ${
                                isDark ? 'text-zinc-500' : 'text-zinc-400'
                            }`}
                            >
                                {tUi("这个标签下还没有内容")}</div>
                        ) : openRecords.map((record, index) => {
                            const kind = record.kind;
                            const located = record.id === locatedObjectId;
                            return (
                                <div
                                    key={record.id}
                                    role="button"
                                    tabIndex={0}
                                    data-object-id={record.id}
                                    data-testid="canvas-tag-object-row"
                                    data-located={located ? 'true' : undefined}
                                    className={`group flex cursor-pointer items-center gap-3 rounded-lg px-3 py-2 ${
                                        located
                                            ? isDark ? 'bg-white/10' : 'bg-zinc-100'
                                            : isDark ? 'hover:bg-white/8' : 'hover:bg-zinc-100'
                                    }`}
                                    onClick={() => locatePinnedNode(record.id)}
                                    onKeyDown={(event) => {
                                        if (event.key === 'Enter' || event.key === ' ') {
                                            event.preventDefault();
                                            locatePinnedNode(record.id);
                                        }
                                    }}
                                >
                                    <KindThumb thumbnail={record.thumbnail} kind={kind} label={record.label} />
                                    <span className="flex min-w-0 flex-col">
                                        <span className="truncate text-[13px]">
                                            {record.label || tUi("内容 {0}", index + 1)}
                                        </span>
                                        <span
                                            className={`truncate text-[11px] ${isDark ? 'text-zinc-500' : 'text-zinc-400'}`}
                                            data-testid="canvas-tag-object-type"
                                        >
                                            {pinKindLabel(kind)}
                                        </span>
                                    </span>
                                    <span
                                        aria-hidden
                                        className="ml-auto shrink-0 opacity-0 transition-opacity group-hover:opacity-100"
                                        data-testid="canvas-tag-locate-icon"
                                    >
                                        <LocateFixed size={14} />
                                    </span>
                                </div>
                            );
                        })}
                    </div>
                    <div className={`mx-3 h-px ${isDark ? 'bg-white/10' : 'bg-zinc-200'}`} />
                    <div className="p-1">
                        <button
                            type="button"
                            disabled={!canDownload}
                            className={`flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-[13px] ${
                                canDownload
                                    ? isDark ? 'hover:bg-white/8' : 'hover:bg-zinc-100'
                                    : 'cursor-not-allowed opacity-50'
                            }`}
                            onClick={() => {
                                if (!canDownload) return;
                                downloadPinnedNodes(openGroup.nodeIds);
                            }}
                        >
                            <Download size={15} />
                            {tUi("下载全部")}</button>
                        {confirmClearId === openGroup.color.id ? (
                            <div className="px-3 py-2 text-xs">
                                <div className="mb-2">
                                    {tUi("这会从 ")}{openGroup.count}{tUi(" 个节点上移出「")}{openName}{tUi("」标签，节点不会被删除。")}</div>
                                <div className="flex gap-2">
                                    <button
                                        type="button"
                                        className={`rounded-md px-2 py-1 ${isDark ? 'bg-white/10' : 'bg-zinc-100'}`}
                                        onClick={() => setConfirmClearId(null)}
                                    >
                                        {tUi("取消")}</button>
                                    <button
                                        type="button"
                                        className="rounded-md bg-red-500 px-2 py-1 text-white"
                                        onClick={() => {
                                            removeAllPinsFromGroup(openGroup.color.id);
                                            setConfirmClearId(null);
                                            clearCanvasPinFilter();
                                        }}
                                    >
                                        {tUi("全部移除")}</button>
                                </div>
                            </div>
                        ) : null}
                    </div>
                </div>
            ) : null}
        </div>
    );
}
