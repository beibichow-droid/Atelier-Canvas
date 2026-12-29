/**
 * 打组标签（始终显示）与四边/角缩放手柄（与 AI 绘画节点边缘拉伸同款命中区与光标）
 */

import React, { memo, useMemo, useCallback, useRef, useEffect, useState } from 'react';
import { Plus } from 'lucide-react';
import type { NodeGroup, CanvasNode } from '../../types';
import { getGroupFrameBounds, getConnectableNodeIdsInExpandedGroup, GROUP_MIN_SIZE } from '../../utils/groupHelpers';
import { resolveGroupLabelAnchorY } from '../../utils/groupLabelLayout';
import {
    FRAME_ABOVE_LABEL_GAP,
    getFrameAboveToolbarWrapStyle,
    selectionFrameLabelClass,
} from '../../utils/selectionFrameStyles';
import { useOpenGenPromptPanelNodeIds } from '../../utils/genPromptPanelOpenStore';
import { useHoveredGroupId } from '../../utils/hoveredGroupStore';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


type GroupResizeOrigin = 'n' | 's' | 'e' | 'w' | 'nw' | 'ne' | 'sw' | 'se';

const MIN_GROUP_FRAME_SIZE = GROUP_MIN_SIZE;

function computeBoundsFromResize(
    origin: GroupResizeOrigin,
    startBounds: { x: number; y: number; width: number; height: number },
    dx: number,
    dy: number,
): { x: number; y: number; width: number; height: number } {
    const { x, y, width, height } = startBounds;
    let newX = x;
    let newY = y;
    let newW = width;
    let newH = height;

    if (origin.includes('e')) newW = width + dx;
    if (origin.includes('w')) {
        newX = x + dx;
        newW = width - dx;
    }
    if (origin.includes('s')) newH = height + dy;
    if (origin.includes('n')) {
        newY = y + dy;
        newH = height - dy;
    }

    if (newW < MIN_GROUP_FRAME_SIZE) {
        if (origin.includes('w')) newX = x + width - MIN_GROUP_FRAME_SIZE;
        newW = MIN_GROUP_FRAME_SIZE;
    }
    if (newH < MIN_GROUP_FRAME_SIZE) {
        if (origin.includes('n')) newY = y + height - MIN_GROUP_FRAME_SIZE;
        newH = MIN_GROUP_FRAME_SIZE;
    }

    return { x: newX, y: newY, width: newW, height: newH };
}

interface GroupBorderLayerProps {
    groups: NodeGroup[];
    nodes: CanvasNode[];
    view: { x: number; y: number; zoom: number };
    /** 画布上已展开的悬浮提示词面板节点 id，用于组名标签避让（优先读 store） */
    openGenPromptPanelNodeIds?: ReadonlySet<string>;
    selectedGroupId: string | null;
    onGroupSelect: (groupId: string | null) => void;
    isDark?: boolean;
    onGroupResize?: (groupId: string, newBounds: { x: number; y: number; width: number; height: number }) => void;
    onGroupNameChange?: (groupId: string, name: string) => void;
    onGroupResizeStart?: (groupId: string) => void;
    onGroupResizeEnd?: () => void;
    /** 从组框右侧「+」批量连下游 */
    onStartGroupConnect?: (groupId: string, nodeIds: string[], e: React.MouseEvent) => void;
    /** 正在从该组拉出预览线时隐藏组框「+」 */
    connectingGroupId?: string | null;
    blockGroupConnect?: boolean;
    /** 鼠标悬停所在的展开组 id（由画布 mousemove 命中氛围框计算） */
    hoveredGroupId?: string | null;
}

const areGroupBorderLayerPropsEqual = (prev: GroupBorderLayerProps, next: GroupBorderLayerProps) =>
    prev.groups === next.groups &&
    prev.nodes === next.nodes &&
    prev.selectedGroupId === next.selectedGroupId &&
    prev.isDark === next.isDark &&
    prev.onGroupSelect === next.onGroupSelect &&
    prev.onGroupResize === next.onGroupResize &&
    prev.onGroupNameChange === next.onGroupNameChange &&
    prev.onGroupResizeStart === next.onGroupResizeStart &&
    prev.onGroupResizeEnd === next.onGroupResizeEnd &&
    prev.onStartGroupConnect === next.onStartGroupConnect &&
    prev.connectingGroupId === next.connectingGroupId &&
    prev.blockGroupConnect === next.blockGroupConnect &&
    prev.view.zoom === next.view.zoom;

const GroupBorderLayerComponent: React.FC<GroupBorderLayerProps> = ({
    groups,
    nodes,
    view,
    openGenPromptPanelNodeIds: openGenPromptPanelNodeIdsProp,
    selectedGroupId,
    onGroupSelect,
    isDark = false,
    onGroupResize,
    onGroupNameChange,
    onGroupResizeStart,
    onGroupResizeEnd,
    onStartGroupConnect,
    connectingGroupId = null,
    blockGroupConnect = false,
    hoveredGroupId: hoveredGroupIdProp,
}: GroupBorderLayerProps) => {
    useUiLanguage();
    const hoveredGroupIdFromStore = useHoveredGroupId();
    const hoveredGroupId = hoveredGroupIdProp !== undefined ? hoveredGroupIdProp : hoveredGroupIdFromStore;
    const openGenPromptPanelNodeIdsFromStore = useOpenGenPromptPanelNodeIds();
    const openGenPromptPanelNodeIds = openGenPromptPanelNodeIdsProp ?? openGenPromptPanelNodeIdsFromStore;
    const [editingGroupId, setEditingGroupId] = useState<string | null>(null);
    const [editingName, setEditingName] = useState('');
    const resizeStateRef = useRef<{
        groupId: string;
        origin: GroupResizeOrigin;
        startMouseX: number;
        startMouseY: number;
        startBounds: { x: number; y: number; width: number; height: number };
        pointerId: number | null;
        captureEl: HTMLElement | null;
    } | null>(null);
    /** 组框缩放 DOM 直驱：rAF 合帧写 frame/bg/toolbar/label，松手一次性 setGroups */
    const liveResizeRafRef = useRef<number | null>(null);
    const pendingLiveBoundsRef = useRef<{
        groupId: string;
        bounds: { x: number; y: number; width: number; height: number };
    } | null>(null);
    /** 回调/缩放走 ref，避免缩放过程中 effect 依赖变化反复卸装 window 监听导致 mouseup 丢失、画布卡住 */
    const onGroupResizeRef = useRef(onGroupResize);
    const onGroupResizeEndRef = useRef(onGroupResizeEnd);
    const viewZoomRef = useRef(view.zoom);
    onGroupResizeRef.current = onGroupResize;
    onGroupResizeEndRef.current = onGroupResizeEnd;
    viewZoomRef.current = view.zoom;

    const endResize = useCallback((options?: { releaseCapture?: boolean; notifyEnd?: boolean }) => {
        const releaseCapture = options?.releaseCapture !== false;
        const notifyEnd = options?.notifyEnd !== false;
        const state = resizeStateRef.current;
        if (!state) return;
        if (releaseCapture && state.captureEl && state.pointerId != null) {
            try {
                if (state.captureEl.hasPointerCapture?.(state.pointerId)) {
                    state.captureEl.releasePointerCapture(state.pointerId);
                }
            } catch {
                /* ignore */
            }
        }
        resizeStateRef.current = null;
        if (notifyEnd) {
            onGroupResizeEndRef.current?.();
        }
    }, []);

    // 缩放期间 DOM 直驱依赖的最新数据走 ref，避免 callback 每帧重建导致 window 监听反复装卸
    const nodesRef = useRef(nodes);
    nodesRef.current = nodes;
    const openPromptNodeIdsRef = useRef(openGenPromptPanelNodeIds);
    openPromptNodeIdsRef.current = openGenPromptPanelNodeIds;

    /** 拖动中把组框几何直写到 DOM（不经过 React），松手后再一次性提交 setGroups */
    const applyLiveGroupResizeDom = useCallback(
        (groupId: string, bounds: { x: number; y: number; width: number; height: number }) => {
            const frameBg = document.querySelector(
                `[data-group-frame-bg="${groupId}"]`,
            ) as HTMLElement | null;
            const frame = document.querySelector(
                `[data-group-frame="${groupId}"]`,
            ) as HTMLElement | null;
            const toolbar = document.querySelector(
                `[data-group-toolbar-wrap="${groupId}"]`,
            ) as HTMLElement | null;
            if (frameBg) {
                frameBg.style.left = `${bounds.x}px`;
                frameBg.style.top = `${bounds.y}px`;
                frameBg.style.width = `${bounds.width}px`;
                frameBg.style.height = `${bounds.height}px`;
            }
            if (frame) {
                frame.style.left = `${bounds.x}px`;
                frame.style.top = `${bounds.y}px`;
                frame.style.width = `${bounds.width}px`;
                frame.style.height = `${bounds.height}px`;
                const label = frame.querySelector('[data-group-label]') as HTMLElement | null;
                if (label) {
                    const anchorY = resolveGroupLabelAnchorY(
                        bounds,
                        nodesRef.current,
                        openPromptNodeIdsRef.current,
                        viewZoomRef.current || 1,
                    );
                    label.style.top = `${anchorY - bounds.y}px`;
                }
            }
            if (toolbar) {
                const style = getFrameAboveToolbarWrapStyle(bounds);
                toolbar.style.left = `${style.left}px`;
                toolbar.style.top = `${style.top}px`;
                toolbar.style.transform = style.transform;
                toolbar.style.transformOrigin = style.transformOrigin;
            }
        },
        [],
    );

    /** 松手/取消时：冲刷最后一帧 DOM 并一次性提交真实 bounds（无位移则跳过提交） */
    const commitLiveResize = useCallback(() => {
        if (liveResizeRafRef.current != null) {
            cancelAnimationFrame(liveResizeRafRef.current);
            liveResizeRafRef.current = null;
        }
        const state = resizeStateRef.current;
        const pending = pendingLiveBoundsRef.current;
        pendingLiveBoundsRef.current = null;
        if (!state) return;
        if (pending) {
            applyLiveGroupResizeDom(state.groupId, pending.bounds);
            onGroupResizeRef.current?.(state.groupId, pending.bounds);
        }
    }, [applyLiveGroupResizeDom]);

    const startResize = useCallback(
        (
            groupId: string,
            origin: GroupResizeOrigin,
            e: React.PointerEvent | React.MouseEvent,
            bounds: { x: number; y: number; width: number; height: number },
        ) => {
            if (!onGroupResizeRef.current) return;
            // 仅左键；忽略多指/笔误触
            if ('button' in e && e.button !== 0) return;
            e.preventDefault();
            e.stopPropagation();
            // 若上一次缩放未正常结束，先静默收尾（勿触发 End，避免 50ms 后误清正在进行的新缩放）
            if (resizeStateRef.current) {
                endResize({ notifyEnd: false });
            }
            onGroupSelect(groupId);
            onGroupResizeStart?.(groupId);
            const target = e.currentTarget as HTMLElement;
            const pointerId =
                'pointerId' in e && typeof e.pointerId === 'number' ? e.pointerId : null;
            resizeStateRef.current = {
                groupId,
                origin,
                startMouseX: e.clientX,
                startMouseY: e.clientY,
                startBounds: bounds,
                pointerId,
                captureEl: target,
            };
            if (pointerId != null && typeof target.setPointerCapture === 'function') {
                try {
                    target.setPointerCapture(pointerId);
                } catch {
                    /* ignore */
                }
            }
        },
        [onGroupResizeStart, onGroupSelect, endResize],
    );

    useEffect(() => {
        const handleMove = (e: PointerEvent | MouseEvent) => {
            const state = resizeStateRef.current;
            if (!state) return;
            const resize = onGroupResizeRef.current;
            if (!resize) return;
            const zoom = viewZoomRef.current || 1;
            const dx = (e.clientX - state.startMouseX) / zoom;
            const dy = (e.clientY - state.startMouseY) / zoom;
            const bounds = computeBoundsFromResize(state.origin, state.startBounds, dx, dy);
            // 只记 pending + rAF 合帧写 DOM，不再每事件 setGroups（整树重渲染是卡顿主因）
            pendingLiveBoundsRef.current = { groupId: state.groupId, bounds };
            if (liveResizeRafRef.current != null) return;
            liveResizeRafRef.current = requestAnimationFrame(() => {
                liveResizeRafRef.current = null;
                const pending = pendingLiveBoundsRef.current;
                pendingLiveBoundsRef.current = null;
                if (pending) applyLiveGroupResizeDom(pending.groupId, pending.bounds);
            });
        };
        const handleUp = () => {
            commitLiveResize();
            endResize();
        };
        const handleBlur = () => {
            commitLiveResize();
            endResize();
        };
        // pointer* 优先；同时挂 mouse* 兜底（部分环境 pointerup 丢失时仍能结束）
        window.addEventListener('pointermove', handleMove);
        window.addEventListener('pointerup', handleUp);
        window.addEventListener('pointercancel', handleUp);
        window.addEventListener('mouseup', handleUp);
        window.addEventListener('blur', handleBlur);
        return () => {
            // 卸载时若仍在缩放，必须收尾，否则 App 侧 isResizingGroupFrameRef 会永久挡住平移
            if (resizeStateRef.current) {
                commitLiveResize();
                endResize({ releaseCapture: false });
            }
            window.removeEventListener('pointermove', handleMove);
            window.removeEventListener('pointerup', handleUp);
            window.removeEventListener('pointercancel', handleUp);
            window.removeEventListener('mouseup', handleUp);
            window.removeEventListener('blur', handleBlur);
        };
    }, [endResize, commitLiveResize]);

    const groupsRenderData = useMemo(() => {
        return groups
            .filter((g) => !g.collapsed)
            .map((group) => ({
                ...group,
                bounds: getGroupFrameBounds(group, nodes),
                connectableNodeIds: getConnectableNodeIdsInExpandedGroup(group, nodes),
            }));
    }, [groups, nodes]);

    const handleLabelClick = useCallback(
        (groupId: string, e: React.MouseEvent) => {
            e.stopPropagation();
            onGroupSelect(groupId);
        },
        [onGroupSelect],
    );

    const saveGroupName = useCallback(
        (groupId: string) => {
            const trimmed = editingName.trim();
            if (trimmed && onGroupNameChange) onGroupNameChange(groupId, trimmed);
            setEditingGroupId(null);
            setEditingName('');
        },
        [editingName, onGroupNameChange],
    );

    const labelClass = selectionFrameLabelClass(isDark);

    useEffect(() => {
        if (!selectedGroupId) {
            setEditingGroupId(null);
            setEditingName('');
        }
    }, [selectedGroupId]);

    if (groupsRenderData.length === 0) return null;

    return (
        <div
            className="absolute inset-0 pointer-events-none"
            style={{ zIndex: 120, left: 0, top: 0, width: '100%', height: '100%' }}
        >
            {groupsRenderData.map((group) => {
                const isSelected = selectedGroupId === group.id;
                const labelAnchorY = resolveGroupLabelAnchorY(
                    group.bounds,
                    nodes,
                    openGenPromptPanelNodeIds,
                    view.zoom,
                );

                const showGroupOutputPlus =
                    !!onStartGroupConnect &&
                    group.connectableNodeIds.length > 0 &&
                    !blockGroupConnect &&
                    connectingGroupId !== group.id &&
                    hoveredGroupId === group.id;

                return (
                    <div
                        key={group.id}
                        className="absolute pointer-events-none"
                        data-group-frame={group.id}
                        style={{
                            left: group.bounds.x,
                            top: group.bounds.y,
                            width: group.bounds.width,
                            height: group.bounds.height,
                        }}
                    >
                        {/* 组名标签：始终显示，不随工具条隐藏 */}
                        <div
                            data-group-label
                            className="absolute left-0 pointer-events-auto"
                            style={{
                                top: labelAnchorY - group.bounds.y,
                                transform: `translateY(calc(-100% - ${FRAME_ABOVE_LABEL_GAP}px))`,
                            }}
                            onMouseDown={(e) => e.stopPropagation()}
                            onClick={(e) => handleLabelClick(group.id, e)}
                            onDoubleClick={(e) => {
                                e.stopPropagation();
                                if (!onGroupNameChange) return;
                                onGroupSelect(group.id);
                                setEditingGroupId(group.id);
                                setEditingName(group.name);
                            }}
                        >
                            {editingGroupId === group.id ? (
                                <input
                                    type="text"
                                    value={editingName}
                                    onChange={(e) => setEditingName(e.target.value)}
                                    onKeyDown={(e) => {
                                        if (e.key === 'Enter') saveGroupName(group.id);
                                        if (e.key === 'Escape') {
                                            setEditingGroupId(null);
                                            setEditingName('');
                                        }
                                    }}
                                    onBlur={() => saveGroupName(group.id)}
                                    className={`w-28 px-1.5 py-0.5 text-xs rounded border outline-none ${
                                        isDark
                                            ? 'bg-zinc-800 border-zinc-600 text-zinc-100'
                                            : 'bg-white border-zinc-300 text-zinc-800'
                                    }`}
                                    autoFocus
                                    onClick={(e) => e.stopPropagation()}
                                />
                            ) : (
                                <span
                                    className={`${labelClass} cursor-pointer ${
                                        isSelected ? (isDark ? 'text-zinc-100' : 'text-zinc-800') : ''
                                    }`}
                                >
                                    {group.name}
                                </span>
                            )}
                        </div>

                        {showGroupOutputPlus && (
                            <div
                                data-group-output-connector
                                className="absolute top-1/2 left-full z-[250] flex h-16 w-14 -translate-y-1/2 items-center justify-center pointer-events-auto"
                                style={{ marginLeft: 8 }}
                                onPointerDown={(e) => {
                                    e.stopPropagation();
                                    onStartGroupConnect?.(group.id, group.connectableNodeIds, e as unknown as React.MouseEvent);
                                }}
                            >
                                <div
                                    className="connector connector-right"
                                    style={{
                                        width: '2.5rem',
                                        height: '2.5rem',
                                        backgroundColor: isDark ? 'transparent' : '#ffffff',
                                        border: isDark ? '1px solid rgba(255,255,255,0.3)' : '1px solid #d4d4d8',
                                        borderRadius: '50%',
                                        display: 'flex',
                                        alignItems: 'center',
                                        justifyContent: 'center',
                                        boxShadow: isDark ? 'none' : '0 1px 3px rgba(0,0,0,0.08)',
                                    }}
                                >
                                    <Plus
                                        size={24}
                                        style={{ pointerEvents: 'none', color: isDark ? '#ffffff' : '#6b7280' }}
                                    />
                                </div>
                            </div>
                        )}

                        {/* 仅选中时挂载缩放命中区，避免未选中组边框抢走画布平移 */}
                        {onGroupResize && isSelected && (
                            <>
                                {/* 上边 */}
                                <div
                                    data-group-resize-handle
                                    data-group-resize-origin="n"
                                    className="absolute left-4 right-4 h-4 z-[100] resize-handle resize-handle-top-bottom pointer-events-auto touch-none"
                                    style={{ top: 0, marginTop: -4 }}
                                    onPointerDown={(e) => startResize(group.id, 'n', e, group.bounds)}
                                />
                                {/* 下边 */}
                                <div
                                    data-group-resize-handle
                                    data-group-resize-origin="s"
                                    className="absolute bottom-0 left-4 right-4 h-4 z-[100] resize-handle resize-handle-top-bottom pointer-events-auto touch-none"
                                    style={{ marginBottom: -4 }}
                                    onPointerDown={(e) => startResize(group.id, 's', e, group.bounds)}
                                />
                                {/* 左边 */}
                                <div
                                    data-group-resize-handle
                                    data-group-resize-origin="w"
                                    className="absolute top-4 bottom-4 left-0 w-4 z-[100] resize-handle resize-handle-side pointer-events-auto touch-none"
                                    style={{ marginLeft: -4 }}
                                    onPointerDown={(e) => startResize(group.id, 'w', e, group.bounds)}
                                />
                                {/* 右边 */}
                                <div
                                    data-group-resize-handle
                                    data-group-resize-origin="e"
                                    className="absolute top-4 bottom-4 right-0 w-4 z-[100] resize-handle resize-handle-side pointer-events-auto touch-none"
                                    style={{ marginRight: -4 }}
                                    onPointerDown={(e) => startResize(group.id, 'e', e, group.bounds)}
                                />
                                {/* 左上角 */}
                                <div
                                    data-group-resize-handle
                                    data-group-resize-origin="nw"
                                    className="absolute z-[100] resize-handle resize-handle-corner resize-handle-corner-rb resize-handle-corner-grip resize-handle-corner-grip--nw pointer-events-auto touch-none"
                                    onPointerDown={(e) => startResize(group.id, 'nw', e, group.bounds)}
                                    title={tUi("拖拽调整分组范围")}
                                >
                                    <svg className="node-resize-corner-arc" viewBox="0 0 20 20" aria-hidden="true" focusable="false">
                                        <path d="M1.5 17.5 A 16 16 0 0 0 17.5 1.5" fill="none" stroke="currentColor" strokeWidth="2.35" strokeLinecap="round" />
                                    </svg>
                                </div>
                                {/* 右上角 */}
                                <div
                                    data-group-resize-handle
                                    data-group-resize-origin="ne"
                                    className="absolute z-[100] resize-handle resize-handle-corner resize-handle-corner-grip resize-handle-corner-grip--ne pointer-events-auto touch-none"
                                    onPointerDown={(e) => startResize(group.id, 'ne', e, group.bounds)}
                                    title={tUi("拖拽调整分组范围")}
                                >
                                    <svg className="node-resize-corner-arc" viewBox="0 0 20 20" aria-hidden="true" focusable="false">
                                        <path d="M1.5 17.5 A 16 16 0 0 0 17.5 1.5" fill="none" stroke="currentColor" strokeWidth="2.35" strokeLinecap="round" />
                                    </svg>
                                </div>
                                {/* 左下角 */}
                                <div
                                    data-group-resize-handle
                                    data-group-resize-origin="sw"
                                    className="absolute z-[100] resize-handle resize-handle-corner resize-handle-corner-grip resize-handle-corner-grip--sw pointer-events-auto touch-none"
                                    onPointerDown={(e) => startResize(group.id, 'sw', e, group.bounds)}
                                    title={tUi("拖拽调整分组范围")}
                                >
                                    <svg className="node-resize-corner-arc" viewBox="0 0 20 20" aria-hidden="true" focusable="false">
                                        <path d="M1.5 17.5 A 16 16 0 0 0 17.5 1.5" fill="none" stroke="currentColor" strokeWidth="2.35" strokeLinecap="round" />
                                    </svg>
                                </div>
                                {/* 右下角 */}
                                <div
                                    data-group-resize-handle
                                    data-group-resize-origin="se"
                                    className="absolute z-[100] resize-handle resize-handle-corner resize-handle-corner-rb resize-handle-corner-grip resize-handle-corner-grip--se pointer-events-auto touch-none"
                                    onPointerDown={(e) => startResize(group.id, 'se', e, group.bounds)}
                                    title={tUi("拖拽调整分组范围")}
                                >
                                    <svg className="node-resize-corner-arc" viewBox="0 0 20 20" aria-hidden="true" focusable="false">
                                        <path d="M1.5 17.5 A 16 16 0 0 0 17.5 1.5" fill="none" stroke="currentColor" strokeWidth="2.35" strokeLinecap="round" />
                                    </svg>
                                </div>
                            </>
                        )}
                    </div>
                );
            })}
        </div>
    );
};

export const GroupBorderLayer = memo(GroupBorderLayerComponent, areGroupBorderLayerPropsEqual);
