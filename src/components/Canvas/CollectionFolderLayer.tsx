/**
 * 收纳夹层：在画布上（随画布缩放平移）
 * - Ctrl/Cmd 框选后在选区上方显示多选工具条（整理 / 打组 / 折叠 / 对话 / 运行 / 设置 / 素材 / 下载）
 * - 收纳夹为可拖动卡片，可自由移动（创建收纳仍可通过拖入已有收纳夹等方式）
 */

import React, { memo, useMemo, useState, useCallback, useRef, useEffect, useLayoutEffect } from 'react';
import { Download, FolderOpen, Group, GripVertical, ImagePlus, Layers, LayoutDashboard, LayoutGrid, List, MessageSquare, Play, Presentation, Settings2, Shapes, Trash2 } from 'lucide-react';
import type { NodeGroup, CanvasNode } from '../../types';
import {
    getArrangeAnchorFromSelectionFrame,
    type ArrangeMode,
    type ArrangeAnchor,
} from '../../utils/canvasAlignment';
import { PileCardFace } from './PileCardFace';
import { calculateGroupBounds, calculateBoxSelectBounds, areAllNodesInCollapsedGroups, resolveStackCardSize } from '../../utils/groupHelpers';
import { toolbarTip } from '../../utils/toolbarTip';
import {
    canvasFloatToolbarBtnClass,
    canvasFloatToolbarClass,
    canvasFloatToolbarDividerClass,
    FRAME_ABOVE_TOOLBAR_GAP,
    getFrameAboveToolbarWrapStyle,
} from '../../utils/selectionFrameStyles';
import { FloatingPortalMenu } from '../UI/FloatingPortalMenu';
import { BOX_SELECT_TOOLBAR_GAP, reapplyLastBoxSelectDragChromeOffset } from '../../utils/boxSelectDragChrome';
import { useApplyCanvasLockedUiScale } from '../../hooks/useApplyCanvasLockedUiScale';
import { getLatestCanvasView, subscribeCanvasView, subscribeCanvasZoomChrome } from '../../utils/canvasDragState';
import { syncCanvasLockedUiScaleVar } from '../../utils/viewportTransform';
import { useFloatingToolbarPresence } from '../../app/canvasNodes/useFloatingToolbarPresence';
import { setHoveredGroupId, useHoveredGroupId } from '../../utils/hoveredGroupStore';
import { requestSelectionRun, useSelectionRunning } from '../../utils/runningGroupStore';
import './CanvasNodeSelectionFrame.css';
import { CanvasPinTrigger } from './pin/CanvasPinTrigger';
import { aggregatePinStates, assignedPinIdsFromStates, isPinnableNode } from '../../utils/canvasColorPins';
import { openChatPanel } from '../../utils/chatPanelOpenStore';
import { attachBoxSelectedCanvasNodesToChat } from '../../utils/chatCanvasBoxSelectAttach';
import {
    buildBoxSelectCollapseAnimItems,
    buildBoxSelectExpandAnimItems,
    computeBoxSelectPileGeometry,
    PILE_EXPANSION_COMPACT,
    PILE_EXPANSION_HOVER,
    resolveStackPileLayers,
    releaseBoxSelectStackAnimNodeHidden,
    setBoxSelectStackAnimNodeHidden,
    type BoxSelectStackAnimItem,
    type BoxSelectStackAnimKind,
} from '../../utils/boxSelectStackAnim';
import { BoxSelectStackAnimLayer } from './BoxSelectStackAnimLayer';
import { setPileUnstackWaitingNodeIds } from '../../utils/pileUnstackEdgeStore';
import { setCanvasStackDragging } from '../../utils/canvasDragState';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';
import { BoxSelectGenSettings, selectionHasBoxSelectGenNode } from './BoxSelectGenSettings';
import { collectDemoPlaylistFromNodes } from '../../utils/collectDemoPlaylist';


interface CollectionFolderLayerProps {
    view: { x: number; y: number; zoom: number };
    nodes: CanvasNode[];
    groups: NodeGroup[];
    selectedNodeIds: Set<string>;
    isSelecting: boolean;
    /** 仅当为 true 时显示框选工具条（通常为 Ctrl+框选结束后） */
    showCollectionPopup: boolean;
    /** Ctrl/Cmd 框选后工具条：将选中节点打组（至少 2 个节点） */
    onCreateGroup?: (nodeIds: string[]) => void;
    /** 框选后折叠为叠卡（至少 2 个节点） */
    onStackCollapse?: (nodeIds: string[], position?: { x: number; y: number }) => void;
    /** 框选后整理节点：宫格 / 水平 / 垂直（至少 2 个节点）；anchor 为框选包围框坐标（与工具条一致） */
    onArrangeNodes?: (mode: ArrangeMode, anchor: ArrangeAnchor) => void;
    onExpand: (groupId: string) => void;
    onClearSelection: () => void;
    updateCollectionPosition: (groupId: string, x: number, y: number) => void;
    /** 拖动折叠组/叠卡时实时刷新连线端点 */
    onCollectionDragFrame?: (groupId: string, anchorX: number, anchorY: number) => void;
    /** 叠卡拖动起手：把成员连线提升到 SVG 并建立组拖会话 */
    onCollectionDragStart?: (groupId: string, anchorX: number, anchorY: number) => void;
    /** 叠卡拖动结束：提交连线几何 */
    onCollectionDragEnd?: (groupId: string, anchorX?: number, anchorY?: number) => void;
    /** 删除叠卡及其组内节点 */
    onDeleteStack?: (groupId: string) => void;
    /** 叠卡右侧「+」连下游（与打组组框 + 同语义） */
    onStartGroupConnect?: (groupId: string, nodeIds: string[], e: React.MouseEvent) => void;
    connectingGroupId?: string | null;
    blockGroupConnect?: boolean;
    /** 鼠标悬停所在的叠卡/组 id（由画布 mousemove 命中计算） */
    hoveredGroupId?: string | null;
    /** 叠卡/组框 mouseenter 时同步悬停（补 window mousemove 漏检，折叠叠卡拉线更稳） */
    onGroupHover?: (groupId: string | null) => void;
    onGroupSelect?: (groupId: string | null) => void;
    /** 与顶栏「下载」一致：批量下载选中节点的图片/视频/音频 */
    onDownloadSelected?: (nodeIds?: string[] | Set<string>) => void;
    isDownloading?: boolean;
    /** 框选/折叠组媒体演示：传入成员 ID 时仅播放该组 */
    onDemoSelected?: (nodeIds?: string[]) => void;
    /** 当前选中是否含可演示媒体（用于禁用按钮） */
    canDemoSelected?: boolean;
    /** 与右键「保存到素材库」一致：批量保存选中节点媒体到素材库 */
    onSaveToMaterialLibrary?: (nodeIds?: string[] | Set<string>) => void;
    /** 框选运行：只把节点 id 交出去，不在工具条里发请求或创建分组 */
    onRunSelected?: (nodeIds: string[]) => void;
    /** 框选里的绘画/视频节点：统一改模型、比例、Key */
    onUpdateNode?: (id: string, updates: Partial<CanvasNode>) => void;
    isDark?: boolean;
}

const CARD_MIN_WIDTH = 160;

/** 与节点一致：静止 10、置顶 15、拖动 100。叠卡不再整层钉在 z=130。 */
export function collectionCardHostZIndex(dragging: boolean, front: boolean): number {
    if (dragging) return 100;
    if (front) return 15;
    return 10;
}

/** 收纳夹卡片半宽，用于连线端点与 ConnectionsLayer 一致 */
export const COLLECTION_CARD_HALF_WIDTH = 80;
/** 收纳夹卡片半高，用于拖入收纳时的命中检测 */
export const COLLECTION_CARD_HALF_HEIGHT = 45;

function getSelectionBounds(nodeIds: Set<string>, nodes: CanvasNode[]): { centerX: number; centerY: number; minX: number; minY: number } | null {
    const selected = nodes.filter(n => nodeIds.has(n.id));
    if (selected.length === 0) return null;
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    selected.forEach(n => {
        minX = Math.min(minX, n.x);
        minY = Math.min(minY, n.y);
        maxX = Math.max(maxX, n.x + n.width);
        maxY = Math.max(maxY, n.y + n.height);
    });
    return {
        centerX: (minX + maxX) / 2,
        centerY: (minY + maxY) / 2,
        minX,
        minY,
    };
}

const CollectionFolderLayerComponent: React.FC<CollectionFolderLayerProps> = ({
    view,
    nodes,
    groups,
    selectedNodeIds,
    isSelecting,
    showCollectionPopup,
    onCreateGroup,
    onStackCollapse,
    onArrangeNodes,
    onExpand,
    onClearSelection,
    updateCollectionPosition,
    onCollectionDragFrame,
    onCollectionDragStart,
    onCollectionDragEnd,
    onDeleteStack,
    onStartGroupConnect: _onStartGroupConnect,
    connectingGroupId: _connectingGroupId = null,
    blockGroupConnect: _blockGroupConnect = false,
    hoveredGroupId: hoveredGroupIdProp,
    onGroupHover,
    onGroupSelect,
    onDownloadSelected,
    isDownloading = false,
    onDemoSelected,
    canDemoSelected = false,
    onSaveToMaterialLibrary,
    onRunSelected,
    onUpdateNode,
    isDark = false,
}) => {
    useUiLanguage();
    const selectionRunning = useSelectionRunning();
    const hoveredGroupIdFromStore = useHoveredGroupId();
    const hoveredGroupId = hoveredGroupIdProp !== undefined ? hoveredGroupIdProp : hoveredGroupIdFromStore;
    const notifyGroupHover = (groupId: string | null) => {
        setHoveredGroupId(groupId);
        onGroupHover?.(groupId);
    };
    const [stackAnim, setStackAnim] = useState<{
        items: BoxSelectStackAnimItem[];
        kind: BoxSelectStackAnimKind;
        hideStackGroupId?: string;
    } | null>(null);
    const [hoveredStackId, setHoveredStackId] = useState<string | null>(null);
    const pileToolbarScaleRef = useRef<HTMLDivElement | null>(null);
    const pileHoverHideTimerRef = useRef<number | null>(null);
    const stackAnimDoneRef = useRef<(() => void) | null>(null);
    const hiddenStackAnimNodeIdsRef = useRef<string[]>([]);
    const [arrangeMenuOpen, setArrangeMenuOpen] = useState(false);
    const [genSettingsOpen, setGenSettingsOpen] = useState(false);
    const arrangeBtnRef = useRef<HTMLButtonElement | null>(null);
    const [draggingGroupId, setDraggingGroupId] = useState<string | null>(null);
    const [frontGroupId, setFrontGroupId] = useState<string | null>(null);
    const knownCollectionIdsRef = useRef<Set<string> | null>(null);
    /** 折叠组拖动 live 坐标（松手前不写 groups，避免连线/布局抖动） */
    const [collectionDragLive, setCollectionDragLive] = useState<{ groupId: string; x: number; y: number } | null>(null);
    const dragSessionRef = useRef<{
        groupId: string;
        startX: number;
        startY: number;
        clientX: number;
        clientY: number;
        moved: boolean;
        pendingX?: number;
        pendingY?: number;
        isStack: boolean;
    } | null>(null);
    /** 收纳夹/叠卡拖动：rAF 合帧（DOM 直驱 + 每帧一次的 live state），松手一次性提交 groups */
    const collectionDragRafRef = useRef<number | null>(null);
    const pendingCollectionDragRef = useRef<{
        groupId: string;
        x: number;
        y: number;
        isStack: boolean;
    } | null>(null);

    const collections = useMemo(() => groups.filter(g => g.collapsed), [groups]);
    const folderCollections = useMemo(
        () => collections.filter((g) => g.stackMode !== 'card'),
        [collections],
    );
    const stackCollections = useMemo(
        () => collections.filter((g) => g.stackMode === 'card'),
        [collections],
    );
    const nodeSelectionActive = selectedNodeIds.size > 0;

    useEffect(() => {
        if (draggingGroupId) return;
        if (nodeSelectionActive) setFrontGroupId(null);
    }, [nodeSelectionActive, draggingGroupId]);

    useEffect(() => {
        const ids = collections.map((g) => g.id);
        if (knownCollectionIdsRef.current == null) {
            knownCollectionIdsRef.current = new Set(ids);
            return;
        }
        let newest: string | null = null;
        for (const id of ids) {
            if (!knownCollectionIdsRef.current.has(id)) newest = id;
        }
        knownCollectionIdsRef.current = new Set(ids);
        if (newest) setFrontGroupId(newest);
    }, [collections]);

    /** 当前选中的节点是否全部已在收纳组内：是则不显示框选工具条 */
    const allSelectedInCollapsed = useMemo(() =>
        areAllNodesInCollapsedGroups(Array.from(selectedNodeIds), groups),
        [selectedNodeIds, groups]
    );

    const selectionBounds = useMemo(() => 
        getSelectionBounds(selectedNodeIds, nodes), 
        [selectedNodeIds, nodes]
    );
    /** 与 BoxSelectBoundsLayer 相同的包围框（贴齐节点外沿） */
    const selectionFrameBounds = useMemo(() => {
        if (selectedNodeIds.size < 2) return null;
        const b = calculateBoxSelectBounds(Array.from(selectedNodeIds), nodes);
        if (b.width <= 0 || b.height <= 0) return null;
        return b;
    }, [selectedNodeIds, nodes]);
    const hasSelection = selectedNodeIds.size > 0 && !isSelecting && showCollectionPopup && !allSelectedInCollapsed;
    /** 与图片/上传节点顶栏一致：消失后仍挂 160ms，播完退场再卸 */
    const boxSelectToolbarLive =
        hasSelection && !!selectionBounds && !!selectionFrameBounds && stackAnim == null;
    const boxSelectToolbarMounted = useFloatingToolbarPresence(boxSelectToolbarLive) && stackAnim == null;
    const boxSelectToolbarBoundsRef = useRef(selectionFrameBounds);
    if (boxSelectToolbarLive && selectionFrameBounds) {
        boxSelectToolbarBoundsRef.current = selectionFrameBounds;
    }
    const boxSelectToolbarBounds = boxSelectToolbarLive
        ? selectionFrameBounds
        : boxSelectToolbarBoundsRef.current;
    const selectedPinNodes = useMemo(() => {
        if (!hasSelection) return [] as CanvasNode[];
        return nodes.filter((item) => selectedNodeIds.has(item.id) && isPinnableNode(item));
    }, [hasSelection, nodes, selectedNodeIds]);
    const selectedPinIds = useMemo(() => selectedPinNodes.map((item) => item.id), [selectedPinNodes]);
    const selectedPinStates = useMemo(() => aggregatePinStates(selectedPinNodes), [selectedPinNodes]);
    const selectedPinColors = useMemo(
        () => assignedPinIdsFromStates(selectedPinStates),
        [selectedPinStates],
    );
    const boxSelectToolbarWrapRef = useRef<HTMLDivElement | null>(null);
    const boxSelectToolbarZoomCompRef = useRef<HTMLDivElement | null>(null);
    useLayoutEffect(() => {
        if (!boxSelectToolbarMounted) return;
        // 标题逐帧反向缩放；避让间距也须同帧更新，不能等世界层停轮后才同步。
        const apply = (view: { zoom: number }) => syncCanvasLockedUiScaleVar(boxSelectToolbarWrapRef.current, view.zoom);
        apply(getLatestCanvasView());
        const offView = subscribeCanvasView(apply);
        const offZoom = subscribeCanvasZoomChrome(apply);
        return () => { offView(); offZoom(); };
    }, [boxSelectToolbarMounted]);
    // 与绘画节点顶部工具栏一致：scale(1/zoom) 经 publishCanvasView 同帧直写，避免 React commit 落后一帧弹跳
    useApplyCanvasLockedUiScale(
        boxSelectToolbarZoomCompRef,
        '50% 100%',
        boxSelectToolbarMounted,
    );
    useApplyCanvasLockedUiScale(
        pileToolbarScaleRef,
        '50% 100%',
        !!hoveredStackId && !draggingGroupId && !stackAnim,
    );

    // 组拖期间 React 重渲染可能冲掉顶栏 transform，按最近 delta 重放跟手。
    useLayoutEffect(() => {
        if (!hasSelection || selectedNodeIds.size < 2) return;
        if (typeof document === 'undefined') return;
        const body = document.body;
        if (
            !body.classList.contains('canvas-box-select-group-dragging') &&
            !body.classList.contains('canvas-node-dragging')
        ) {
            return;
        }
        reapplyLastBoxSelectDragChromeOffset();
    }, [hasSelection, selectedNodeIds, nodes, selectionFrameBounds, view.zoom]);

    const effectivePositions = useMemo(() => {
        const map = new Map<string, { x: number; y: number }>();
        collections.forEach(g => {
            if (g.collapsedX != null && g.collapsedY != null) {
                map.set(g.id, { x: g.collapsedX, y: g.collapsedY });
            } else {
                const bounds = calculateGroupBounds(g.nodeIds, nodes);
                const cx = bounds.width > 0 ? bounds.x + bounds.width / 2 : 200;
                const cy = bounds.height > 0 ? bounds.y + bounds.height / 2 : 200;
                map.set(g.id, { x: cx, y: cy });
            }
        });
        return map;
    }, [collections, nodes]);

    const finishStackAnim = useCallback(() => {
        const done = stackAnimDoneRef.current;
        stackAnimDoneRef.current = null;
        setStackAnim(null);
        done?.();
    }, []);

    const onCollectionDragEndRef = useRef(onCollectionDragEnd);
    onCollectionDragEndRef.current = onCollectionDragEnd;

    useEffect(() => {
        return () => {
            stackAnimDoneRef.current = null;
            if (pileHoverHideTimerRef.current != null) {
                window.clearTimeout(pileHoverHideTimerRef.current);
                pileHoverHideTimerRef.current = null;
            }
            setPileUnstackWaitingNodeIds([]);
            setCanvasStackDragging(false);
            onCollectionDragEndRef.current?.(dragSessionRef.current?.groupId ?? '');
            if (hiddenStackAnimNodeIdsRef.current.length > 0) {
                setBoxSelectStackAnimNodeHidden(hiddenStackAnimNodeIdsRef.current, false);
                hiddenStackAnimNodeIdsRef.current = [];
            }
        };
    }, []);

    const handleStackCollapse = useCallback(() => {
        const ids = Array.from(selectedNodeIds);
        if (ids.length < 2 || !onStackCollapse) return;
        const selected = nodes.filter((node) => selectedNodeIds.has(node.id));
        const geo = computeBoxSelectPileGeometry(selected);
        const pos = { x: geo.center.x, y: geo.center.y };
        const items = buildBoxSelectCollapseAnimItems(selected);
        if (items.length >= 2) {
            hiddenStackAnimNodeIdsRef.current = ids;
            setBoxSelectStackAnimNodeHidden(ids, true);
            setPileUnstackWaitingNodeIds(ids);
        }
        onClearSelection();
        const commit = () => {
            onStackCollapse(ids, pos);
            releaseBoxSelectStackAnimNodeHidden(ids);
            setPileUnstackWaitingNodeIds([]);
            hiddenStackAnimNodeIdsRef.current = [];
        };
        if (items.length < 2) {
            commit();
            return;
        }
        stackAnimDoneRef.current = commit;
        setStackAnim({ items, kind: 'entry' });
    }, [selectedNodeIds, nodes, onStackCollapse, onClearSelection]);

    const handleExpandStack = useCallback(
        (groupId: string) => {
            const group = groups.find((item) => item.id === groupId);
            if (!group) return;
            const pos = effectivePositions.get(groupId);
            const { width, height } = resolveStackCardSize(group, nodes);
            const items =
                pos
                    ? buildBoxSelectExpandAnimItems(group, nodes, {
                          width,
                          height,
                          centerX: pos.x,
                          centerY: pos.y,
                      })
                    : [];
            const finish = () => {
                onExpand(groupId);
                setPileUnstackWaitingNodeIds([]);
            };
            setPileUnstackWaitingNodeIds(group.nodeIds);
            if (items.length === 0) {
                finish();
                return;
            }
            stackAnimDoneRef.current = finish;
            setStackAnim({ items, kind: 'unstack', hideStackGroupId: groupId });
        },
        [groups, nodes, effectivePositions, onExpand],
    );

    const handleCreateGroup = useCallback(() => {
        const ids = Array.from(selectedNodeIds);
        if (ids.length < 2 || !onCreateGroup) return;
        onCreateGroup(ids);
        onClearSelection();
    }, [selectedNodeIds, onCreateGroup, onClearSelection]);

    const handleArrange = useCallback(
        (mode: ArrangeMode) => {
            if (selectedNodeIds.size < 2 || !onArrangeNodes || !selectionFrameBounds) return;
            setArrangeMenuOpen(false);
            onArrangeNodes(mode, getArrangeAnchorFromSelectionFrame(selectionFrameBounds));
        },
        [selectedNodeIds, onArrangeNodes, selectionFrameBounds],
    );

    const handleAddToChat = useCallback((nodeIds?: string[]) => {
        const ids = nodeIds?.length ? nodeIds : Array.from(selectedNodeIds);
        if (!ids.length) return;
        openChatPanel();
        window.setTimeout(() => {
            void attachBoxSelectedCanvasNodesToChat(ids, nodes, groups);
        }, 100);
    }, [selectedNodeIds, nodes, groups]);

    const keepPileHover = (groupId: string) => {
        if (pileHoverHideTimerRef.current != null) {
            window.clearTimeout(pileHoverHideTimerRef.current);
            pileHoverHideTimerRef.current = null;
        }
        setHoveredStackId(groupId);
        notifyGroupHover(groupId);
    };
    const clearPileHoverLater = () => {
        if (pileHoverHideTimerRef.current != null) window.clearTimeout(pileHoverHideTimerRef.current);
        pileHoverHideTimerRef.current = window.setTimeout(() => {
            pileHoverHideTimerRef.current = null;
            setHoveredStackId(null);
            notifyGroupHover(null);
        }, 200);
    };

    const applyStackCardDomPosition = useCallback((groupId: string, x: number, y: number) => {
        const el = document.querySelector(`[data-stack-card="${groupId}"]`) as HTMLElement | null;
        if (!el) return;
        el.style.left = `${x}px`;
        el.style.top = `${y}px`;
    }, []);

    /** 拖动中把卡片位置直写到 DOM（叠卡已有 data-stack-card；收纳夹补 data-collection-folder） */
    const applyCollectionLiveDom = useCallback(
        (groupId: string, x: number, y: number, isStack: boolean) => {
            if (isStack) {
                applyStackCardDomPosition(groupId, x, y);
                return;
            }
            const el = document.querySelector(
                `[data-collection-folder="${groupId}"]`,
            ) as HTMLElement | null;
            if (el) {
                el.style.left = `${x}px`;
                el.style.top = `${y}px`;
            }
        },
        [applyStackCardDomPosition],
    );

    /** rAF 合帧：高轮询鼠标下每帧最多一次 DOM 写 + live state + 连线刷新 */
    const scheduleCollectionDragFrame = useCallback(
        (groupId: string, x: number, y: number, isStack: boolean) => {
            pendingCollectionDragRef.current = { groupId, x, y, isStack };
            if (collectionDragRafRef.current != null) return;
            collectionDragRafRef.current = requestAnimationFrame(() => {
                collectionDragRafRef.current = null;
                const pending = pendingCollectionDragRef.current;
                pendingCollectionDragRef.current = null;
                if (!pending) return;
                applyCollectionLiveDom(pending.groupId, pending.x, pending.y, pending.isStack);
                // live state 与 DOM 同帧（rAF 节流）：拖动中其它 React 重渲染不会把卡片吸回起点
                setCollectionDragLive({ groupId: pending.groupId, x: pending.x, y: pending.y });
                onCollectionDragFrame?.(pending.groupId, pending.x, pending.y);
            });
        },
        [applyCollectionLiveDom, onCollectionDragFrame],
    );

    const handleDragStart = useCallback((groupId: string, e: React.MouseEvent, cardX: number, cardY: number, isStack: boolean) => {
        if (e.button !== 0) return;
        e.preventDefault();
        e.stopPropagation();
        onGroupSelect?.(groupId);
        setFrontGroupId(groupId);
        dragSessionRef.current = {
            groupId,
            startX: cardX,
            startY: cardY,
            clientX: e.clientX,
            clientY: e.clientY,
            moved: false,
            isStack,
        };
        if (isStack) {
            setCollectionDragLive(null);
            setCanvasStackDragging(true);
            onCollectionDragStart?.(groupId, cardX, cardY);
        }
        setDraggingGroupId(groupId);
    }, [onGroupSelect, onCollectionDragStart]);

    useEffect(() => {
        if (!draggingGroupId) return;

        const finishDrag = () => {
            if (collectionDragRafRef.current != null) {
                cancelAnimationFrame(collectionDragRafRef.current);
                collectionDragRafRef.current = null;
            }
            const pending = pendingCollectionDragRef.current;
            pendingCollectionDragRef.current = null;
            const d = dragSessionRef.current;
            if (d?.moved && d.pendingX != null && d.pendingY != null) {
                const nx = d.pendingX;
                const ny = d.pendingY;
                // 冲刷最后一帧：DOM 与 live state 落到最终坐标，再一次性提交 groups
                if (pending) {
                    applyCollectionLiveDom(pending.groupId, pending.x, pending.y, pending.isStack);
                    setCollectionDragLive({ groupId: pending.groupId, x: pending.x, y: pending.y });
                    onCollectionDragFrame?.(pending.groupId, pending.x, pending.y);
                }
                if (d.isStack) {
                    onCollectionDragEnd?.(d.groupId, nx, ny);
                }
                updateCollectionPosition(d.groupId, nx, ny);
            } else if (d?.isStack) {
                onCollectionDragEnd?.(d.groupId, d.startX, d.startY);
            }
            dragSessionRef.current = null;
            setCollectionDragLive(null);
            setCanvasStackDragging(false);
            setDraggingGroupId(null);
        };

        const onMove = (e: MouseEvent) => {
            const d = dragSessionRef.current;
            if (!d || d.groupId !== draggingGroupId) return;
            if (!(e.buttons & 1)) {
                finishDrag();
                return;
            }
            const deltaScreenX = e.clientX - d.clientX;
            const deltaScreenY = e.clientY - d.clientY;
            if (!d.moved && Math.hypot(deltaScreenX, deltaScreenY) < 4) return;

            d.moved = true;
            const nx = d.startX + deltaScreenX / view.zoom;
            const ny = d.startY + deltaScreenY / view.zoom;
            d.pendingX = nx;
            d.pendingY = ny;

            scheduleCollectionDragFrame(d.groupId, nx, ny, d.isStack);
        };

        window.addEventListener('mousemove', onMove);
        window.addEventListener('mouseup', finishDrag);
        return () => {
            // 卸载时取消未执行的 rAF，避免对已卸载组件 setState
            if (collectionDragRafRef.current != null) {
                cancelAnimationFrame(collectionDragRafRef.current);
                collectionDragRafRef.current = null;
            }
            pendingCollectionDragRef.current = null;
            window.removeEventListener('mousemove', onMove);
            window.removeEventListener('mouseup', finishDrag);
        };
    }, [draggingGroupId, view.zoom, updateCollectionPosition, scheduleCollectionDragFrame, onCollectionDragEnd]);

    const selectionKey = useMemo(() => Array.from(selectedNodeIds).sort().join('|'), [selectedNodeIds]);
    const hasGenTargets = useMemo(
        () => selectionHasBoxSelectGenNode(nodes, selectedNodeIds),
        [nodes, selectedNodeIds],
    );
    useEffect(() => {
        setArrangeMenuOpen(false);
    }, [hasSelection, showCollectionPopup, selectedNodeIds]);
    useEffect(() => {
        setGenSettingsOpen(false);
    }, [hasSelection, showCollectionPopup, selectionKey]);

    useEffect(() => {
        if (!arrangeMenuOpen) return;
        const onDocMouseDown = (ev: MouseEvent) => {
            const t = ev.target as HTMLElement | null;
            if (t?.closest('[data-arrange-menu]')) return;
            if (arrangeBtnRef.current?.contains(t ?? null)) return;
            setArrangeMenuOpen(false);
        };
        document.addEventListener('mousedown', onDocMouseDown, true);
        return () => document.removeEventListener('mousedown', onDocMouseDown, true);
    }, [arrangeMenuOpen]);

    if (!hasSelection && folderCollections.length === 0 && stackCollections.length === 0 && !stackAnim) return null;

    const floatBtn = (active = false, extra = '') => canvasFloatToolbarBtnClass(isDark, active, extra);
    const floatLabelBtn = (active = false, extra = '') =>
        canvasFloatToolbarBtnClass(isDark, active, `toolbar-float-label ${extra}`);
    const menuItemClass = (active = false) =>
        `flex w-full items-center gap-2 whitespace-nowrap px-3.5 py-2 text-left text-xs transition-colors ${
            active
                ? isDark
                    ? 'bg-white/10 text-white'
                    : 'bg-zinc-100 text-zinc-900'
                : isDark
                  ? 'text-zinc-100 hover:bg-white/10'
                  : 'text-zinc-800 hover:bg-zinc-100'
        }`;
    const dividerClass = canvasFloatToolbarDividerClass(isDark);
    const showMultiSelectActions = selectedNodeIds.size >= 2;
    const showArrange = !!(onArrangeNodes && showMultiSelectActions);
    const showCreateGroup = !!(onCreateGroup && showMultiSelectActions);
    const showStackCollapse = !!(onStackCollapse && showMultiSelectActions);
    const showTrailingActions = !!(
        onSaveToMaterialLibrary ||
        onDemoSelected ||
        onDownloadSelected ||
        selectedPinIds.length > 0
    );
    return (
        <>
            <div className="absolute inset-0 pointer-events-none">
            {/* 外壳保持穿透，仅工具条/叠卡自身 pointer-events-auto，避免整屏拦截画布空白点击取消选中 */}
            <div className="absolute inset-0 pointer-events-none">
                {/* 选区处收纳入口 */}
                {boxSelectToolbarMounted && boxSelectToolbarBounds && (
                    <div
                        data-box-select-toolbar
                        ref={boxSelectToolbarWrapRef}
                        className={`absolute ${boxSelectToolbarLive ? 'pointer-events-auto' : 'pointer-events-none'}`}
                        style={{ ...getFrameAboveToolbarWrapStyle(boxSelectToolbarBounds, BOX_SELECT_TOOLBAR_GAP), zIndex: 130 }}
                    >
                        {/* 缩放补偿层：勿在 React style 写 transform，由 useApplyCanvasLockedUiScale 直写 */}
                        <div
                            ref={boxSelectToolbarZoomCompRef}
                            style={{ transition: 'none' }}
                        >
                            <div
                                className={
                                    boxSelectToolbarLive
                                        ? 'canvas-top-toolbar-enter'
                                        : 'canvas-top-toolbar-exit pointer-events-none'
                                }
                                onClick={(e) => e.stopPropagation()}
                                onPointerDown={(e) => e.stopPropagation()}
                                onMouseDown={(e) => e.stopPropagation()}
                            >
                        {genSettingsOpen && hasGenTargets && onUpdateNode && (
                            <BoxSelectGenSettings
                                nodes={nodes}
                                selectedNodeIds={selectedNodeIds}
                                isDark={isDark}
                                onUpdateNode={onUpdateNode}
                            />
                        )}
                        <div
                            data-canvas-pin-toolbar=""
                            data-canvas-float-toolbar=""
                            className={canvasFloatToolbarClass(isDark)}
                        >
                            <div className="flex items-center">
                            {showArrange && (
                                <div className="relative flex items-center" data-arrange-menu>
                                    <button
                                        ref={arrangeBtnRef}
                                        type="button"
                                        onClick={(e) => {
                                            e.stopPropagation();
                                            setArrangeMenuOpen((open) => !open);
                                        }}
                                        className={floatLabelBtn(arrangeMenuOpen)}
                                        data-toolbar-active={arrangeMenuOpen ? 'true' : 'false'}
                                        aria-label={tUi("整理")}
                                        aria-expanded={arrangeMenuOpen}
                                    >
                                        <LayoutDashboard size={16} />
                                        <span>{tUi("整理")}</span>
                                    </button>
                                    <FloatingPortalMenu
                                        open={arrangeMenuOpen}
                                        anchorRef={arrangeBtnRef}
                                        isDark={isDark}
                                        placement="below"
                                        align="center"
                                        gap={6}
                                        dataPortalAttr="data-arrange-menu"
                                        minWidth={136}
                                        className="inline-flex w-max flex-col py-1.5"
                                        zIndex={10200}
                                    >
                                        <button
                                            type="button"
                                            className={menuItemClass(false)}
                                            onClick={() => handleArrange('grid')}
                                        >
                                            <LayoutGrid size={14} className="shrink-0" />
                                            <span>{tUi("宫格排列")}</span>
                                        </button>
                                        <button
                                            type="button"
                                            className={menuItemClass(false)}
                                            onClick={() => handleArrange('horizontal')}
                                        >
                                            <Shapes size={14} className="shrink-0" />
                                            <span>{tUi("水平排列")}</span>
                                        </button>
                                        <button
                                            type="button"
                                            className={menuItemClass(false)}
                                            onClick={() => handleArrange('vertical')}
                                        >
                                            <List size={14} className="shrink-0" />
                                            <span>{tUi("垂直排列")}</span>
                                        </button>
                                    </FloatingPortalMenu>
                                </div>
                            )}
                            {showCreateGroup && (
                                <button
                                    type="button"
                                    onClick={(e) => {
                                        e.stopPropagation();
                                        setArrangeMenuOpen(false);
                                        handleCreateGroup();
                                    }}
                                    className={floatLabelBtn()}
                                    data-toolbar-active="false"
                                    aria-label={tUi("打组")}
                                >
                                    <Group size={16} strokeWidth={1.75} />
                                    <span>{tUi("打组")}</span>
                                </button>
                            )}
                            {showStackCollapse && (
                                <button
                                    type="button"
                                    onClick={(e) => {
                                        e.stopPropagation();
                                        setArrangeMenuOpen(false);
                                        handleStackCollapse();
                                    }}
                                    className={floatLabelBtn()}
                                    data-toolbar-active="false"
                                    aria-label={tUi("折叠")}
                                >
                                    <Layers size={16} />
                                    <span>{tUi("折叠")}</span>
                                </button>
                            )}
                            <button
                                type="button"
                                onClick={(e) => {
                                    e.stopPropagation();
                                    setArrangeMenuOpen(false);
                                    handleAddToChat();
                                }}
                                className={floatLabelBtn()}
                                data-toolbar-active="false"
                                data-tip={toolbarTip("发到对话里")}
                                aria-label={tUi("发到对话里")}
                            >
                                <MessageSquare size={16} />
                                <span>{tUi("对话")}</span>
                            </button>
                            <button
                                type="button"
                                onClick={(e) => {
                                    e.stopPropagation();
                                    setArrangeMenuOpen(false);
                                    const nodeIds = Array.from(selectedNodeIds);
                                    if (onRunSelected) onRunSelected(nodeIds);
                                    else requestSelectionRun(nodeIds);
                                }}
                                className={floatLabelBtn(selectionRunning)}
                                data-toolbar-active={selectionRunning ? 'true' : 'false'}
                                aria-label={selectionRunning ? tUi("取消运行") : tUi("运行")}
                            >
                                <Play size={16} className="shrink-0" fill="currentColor" />
                                <span>{selectionRunning ? tUi("取消") : tUi("运行")}</span>
                            </button>
                            {hasGenTargets && onUpdateNode && (
                                <button
                                    type="button"
                                    onClick={(e) => {
                                        e.stopPropagation();
                                        setArrangeMenuOpen(false);
                                        setGenSettingsOpen((open) => !open);
                                    }}
                                    className={floatLabelBtn(genSettingsOpen)}
                                    data-toolbar-active={genSettingsOpen ? 'true' : 'false'}
                                    aria-label={tUi("设置")}
                                    aria-expanded={genSettingsOpen}
                                >
                                    <Settings2 size={16} />
                                    <span>{tUi("设置")}</span>
                                </button>
                            )}
                            {showTrailingActions && (
                                <div data-toolbar-divider="" className={dividerClass} aria-hidden />
                            )}
                            {onSaveToMaterialLibrary && (
                                <button
                                    type="button"
                                    onClick={(e) => {
                                        e.stopPropagation();
                                        setArrangeMenuOpen(false);
                                        onSaveToMaterialLibrary();
                                    }}
                                    className={floatLabelBtn()}
                                    data-toolbar-active="false"
                                    data-tip={toolbarTip("存进素材库")}
                                    aria-label={tUi("存进素材库")}
                                >
                                    <ImagePlus size={16} />
                                    <span>{tUi("素材")}</span>
                                </button>
                            )}
                            {selectedPinIds.length > 0 && (
                                <CanvasPinTrigger
                                    nodeIds={selectedPinIds}
                                    pins={selectedPinColors}
                                    toggleStates={selectedPinStates}
                                    isDark={isDark}
                                    size="compact"
                                />
                            )}
                            {onDemoSelected && (
                                <button
                                    type="button"
                                    onClick={(e) => {
                                        e.stopPropagation();
                                        setArrangeMenuOpen(false);
                                        onDemoSelected();
                                    }}
                                    disabled={!canDemoSelected}
                                    className={floatBtn(false, !canDemoSelected ? 'opacity-50 cursor-not-allowed' : '')}
                                    data-tip={toolbarTip('全屏演示选中的图片/视频（方向键或滚轮翻页）')}
                                    data-toolbar-active="false"
                                    aria-label={tUi("演示")}
                                >
                                    <Presentation size={16} />
                                </button>
                            )}
                            {onDownloadSelected && (
                                <button
                                    type="button"
                                    onClick={(e) => {
                                        e.stopPropagation();
                                        setArrangeMenuOpen(false);
                                        onDownloadSelected(selectedNodeIds);
                                    }}
                                    disabled={isDownloading}
                                    className={floatBtn(false, isDownloading ? 'opacity-50 cursor-not-allowed' : '')}
                                    data-tip={toolbarTip(
                                        '批量下载选中的图片/视频/音频节点（音频将转为 MP3 保存到指定目录）',
                                    )}
                                    data-toolbar-active="false"
                                    aria-label={tUi("下载")}
                                >
                                    <Download size={16} className={isDownloading ? 'animate-pulse' : ''} />
                                </button>
                            )}
                            </div>
                        </div>
                            </div>
                        </div>
                    </div>
                )}

                {/* 收纳夹卡片（可拖动） */}
                {folderCollections.map(g => {
                    const pos = effectivePositions.get(g.id);
                    if (!pos) return null;
                    const isDragging = draggingGroupId === g.id;
                    const livePos = collectionDragLive?.groupId === g.id ? collectionDragLive : null;
                    const anchorX = livePos?.x ?? pos.x;
                    const anchorY = livePos?.y ?? pos.y;
                    return (
                        <div
                            key={g.id}
                            data-collection-folder={g.id}
                            className={`absolute pointer-events-auto rounded-xl border transition-colors ${isDragging ? 'opacity-90 scale-[1.02]' : ''} ${isDark ? 'bg-zinc-900/95 border-zinc-700/80 shadow-none' : 'bg-white/95 border-zinc-200 shadow-sm'}`}
                            style={{
                                left: anchorX,
                                top: anchorY,
                                transform: 'translate(-50%, -50%)',
                                minWidth: CARD_MIN_WIDTH,
                                zIndex: collectionCardHostZIndex(isDragging, !nodeSelectionActive && frontGroupId === g.id),
                            }}
                            title={tUi("拖入节点收纳；点击展开恢复显示")}
                        >
                            <div
                                className={`
                                    flex items-center gap-2 px-3 py-2 cursor-grab active:cursor-grabbing
                                    ${isDark ? 'border-b border-zinc-800' : 'border-b border-zinc-100'}
                                `}
                                onMouseDown={e => handleDragStart(g.id, e, anchorX, anchorY, false)}
                            >
                                <GripVertical size={12} className={isDark ? 'text-zinc-500' : 'text-zinc-400'} />
                                <FolderOpen size={14} className={isDark ? 'text-zinc-400' : 'text-zinc-500'} />
                                <span className={`text-xs font-medium truncate flex-1 ${isDark ? 'text-zinc-300' : 'text-zinc-700'}`} title={g.name}>
                                    {g.name}
                                </span>
                                <span className={`text-[10px] shrink-0 ${isDark ? 'text-zinc-500' : 'text-zinc-400'}`}>
                                    {g.nodeIds.length}{tUi(" 个节点")}</span>
                            </div>
                            <div className="flex justify-end px-2 py-1.5">
                                <button
                                    onClick={() => onExpand(g.id)}
                                    className={`
                                        flex items-center gap-1 px-2 py-1 rounded text-[10px] font-medium pointer-events-auto
                                        ${isDark ? 'text-emerald-400 hover:bg-zinc-800' : 'text-emerald-600 hover:bg-zinc-100'}
                                    `}
                                    title={tUi("展开后节点重新显示")}
                                >
                                    <FolderOpen size={10} />
                                    {tUi("展开")}</button>
                            </div>
                        </div>
                    );
                })}

                {/* 叠卡（可拖动，组内节点不渲染；仅首图缩略图） */}
                {stackCollections.filter((g) => g.id !== stackAnim?.hideStackGroupId).map((g) => {
                    const pos = effectivePositions.get(g.id);
                    if (!pos) return null;
                    const isDragging = draggingGroupId === g.id;
                    const { width: cardW, height: cardH } = resolveStackCardSize(g, nodes);
                    const pileExpanded = hoveredStackId === g.id || hoveredGroupId === g.id;
                    const pileLayers = resolveStackPileLayers(
                        g.nodeIds,
                        nodes,
                        pileExpanded ? PILE_EXPANSION_HOVER : PILE_EXPANSION_COMPACT,
                    );
                    const showPileToolbar = hoveredStackId === g.id && !isDragging && !stackAnim;
                    const demoMemberIds = showPileToolbar && onDemoSelected ? new Set(g.nodeIds) : null;
                    const canDemoStack = !!demoMemberIds && collectDemoPlaylistFromNodes(nodes.filter(node => demoMemberIds.has(node.id))).length > 0;
                    const livePos = collectionDragLive?.groupId === g.id ? collectionDragLive : null;
                    const anchorX = livePos?.x ?? pos.x;
                    const anchorY = livePos?.y ?? pos.y;
                    return (
                        <div
                            key={g.id}
                            data-stack-card={g.id}
                            className={`stack-card-host absolute pointer-events-auto ${
                                isDragging ? 'stack-card-host--dragging' : ''
                            }`}
                            style={{
                                left: anchorX,
                                top: anchorY,
                                transform: 'translate(-50%, -50%)',
                                zIndex: collectionCardHostZIndex(isDragging, !nodeSelectionActive && frontGroupId === g.id),
                            }}
                            onMouseEnter={() => keepPileHover(g.id)}
                            onMouseLeave={(e) => {
                                const related = e.relatedTarget;
                                if (
                                    related instanceof HTMLElement &&
                                    related.closest(`[data-stack-card="${g.id}"]`)
                                ) {
                                    return;
                                }
                                clearPileHoverLater();
                            }}
                        >
                            <div
                                className="stack-card-body relative"
                                style={{ width: cardW, height: cardH }}
                            >
                                {showPileToolbar ? (
                                    <>
                                        <div
                                            aria-hidden
                                            className="absolute inset-x-0 z-10 pointer-events-auto nodrag nopan"
                                            style={{ top: -38, height: 38 }}
                                            onMouseEnter={() => keepPileHover(g.id)}
                                        />
                                        <div
                                            className="absolute left-1/2 z-20 pointer-events-auto nodrag nopan"
                                            style={{
                                                top: 0,
                                                transform: `translate(-50%, calc(-100% - ${FRAME_ABOVE_TOOLBAR_GAP}px))`,
                                                transformOrigin: '50% 100%',
                                            }}
                                            onMouseDown={(e) => e.stopPropagation()}
                                        >
                                            <div ref={pileToolbarScaleRef} style={{ transition: 'none' }}>
                                            <div
                                                className="canvas-top-toolbar-enter"
                                                onClick={(e) => e.stopPropagation()}
                                                onPointerDown={(e) => e.stopPropagation()}
                                                onMouseDown={(e) => e.stopPropagation()}
                                            >
                                            <div
                                                data-canvas-float-toolbar=""
                                                className={canvasFloatToolbarClass(isDark)}
                                            >
                                                <div className="flex items-center">
                                                <button
                                                    type="button"
                                                    className={floatLabelBtn()}
                                                    data-toolbar-active="false"
                                                    aria-label={tUi("取消折叠")}
                                                    onClick={(e) => {
                                                        e.stopPropagation();
                                                        handleExpandStack(g.id);
                                                    }}
                                                >
                                                    <Layers size={16} />
                                                    <span>{tUi("取消折叠")}</span>
                                                </button>
                                                <button
                                                    type="button"
                                                    className={floatLabelBtn()}
                                                    data-toolbar-active="false"
                                                    data-tip={toolbarTip("发到对话里")}
                                                    aria-label={tUi("发到对话里")}
                                                    onClick={(e) => {
                                                        e.stopPropagation();
                                                        handleAddToChat(g.nodeIds);
                                                    }}
                                                >
                                                    <MessageSquare size={16} />
                                                    <span>{tUi("对话")}</span>
                                                </button>
                                                {onSaveToMaterialLibrary && (
                                                    <button
                                                        type="button"
                                                        className={floatLabelBtn()}
                                                        data-toolbar-active="false"
                                                        data-tip={toolbarTip("存进素材库")}
                                                        aria-label={tUi("存进素材库")}
                                                        onClick={(e) => {
                                                            e.stopPropagation();
                                                            onSaveToMaterialLibrary(g.nodeIds);
                                                        }}
                                                    >
                                                        <ImagePlus size={16} />
                                                        <span>{tUi("素材")}</span>
                                                    </button>
                                                )}
                                                {(onDemoSelected || onDownloadSelected || onDeleteStack) && (
                                                    <div data-toolbar-divider="" className={dividerClass} aria-hidden />
                                                )}
                                                {onDemoSelected && (
                                                    <button
                                                        type="button"
                                                        className={floatBtn(false, !canDemoStack ? 'opacity-50 cursor-not-allowed' : '')}
                                                        data-tip={toolbarTip('全屏演示折叠组内的图片/视频（方向键或滚轮翻页）')}
                                                        data-toolbar-active="false"
                                                        aria-label={tUi("演示")}
                                                        disabled={!canDemoStack}
                                                        onClick={(e) => {
                                                            e.stopPropagation();
                                                            onDemoSelected(g.nodeIds);
                                                        }}
                                                    >
                                                        <Presentation size={16} />
                                                    </button>
                                                )}
                                                {onDownloadSelected && (
                                                    <button
                                                        type="button"
                                                        className={floatBtn(false, isDownloading ? 'opacity-50 cursor-not-allowed' : '')}
                                                        data-tip={toolbarTip('下载叠卡内图片/视频/音频')}
                                                        data-toolbar-active="false"
                                                        aria-label={tUi("下载")}
                                                        disabled={isDownloading}
                                                        onClick={(e) => {
                                                            e.stopPropagation();
                                                            onDownloadSelected(g.nodeIds);
                                                        }}
                                                    >
                                                        <Download size={16} className={isDownloading ? 'animate-pulse' : ''} />
                                                    </button>
                                                )}
                                                {onDeleteStack && (
                                                    <button
                                                        type="button"
                                                        className={floatBtn()}
                                                        data-tip={toolbarTip('删除叠卡及其中的节点')}
                                                        data-toolbar-active="false"
                                                        aria-label={tUi("删除")}
                                                        onClick={(e) => {
                                                            e.stopPropagation();
                                                            onDeleteStack(g.id);
                                                        }}
                                                    >
                                                        <Trash2 size={16} />
                                                    </button>
                                                )}
                                                </div>
                                            </div>
                                            </div>
                                            </div>
                                        </div>
                                    </>
                                ) : null}
                                <div
                                    className={`stack-card stack-card--pile ${isDark ? 'stack-card--dark' : 'stack-card--light'}`}
                                    style={{ width: cardW, height: cardH }}
                                    onMouseDown={(e) => handleDragStart(g.id, e, anchorX, anchorY, true)}
                                >
                                    {pileLayers.map((layer) => (
                                        <div
                                            key={layer.id}
                                            className={`stack-card-pile__item ${isDark ? 'stack-card-pile__item--dark' : 'stack-card-pile__item--light'}`}
                                            style={{
                                                width: layer.width,
                                                height: layer.height,
                                                zIndex: layer.zIndex,
                                                transform: `translate(-50%, -50%) translate(${layer.x}px, ${layer.y}px) rotate(${layer.rotate}deg)`,
                                            }}
                                        >
                                            <PileCardFace face={layer.face} isDark={isDark} />
                                        </div>
                                    ))}
                                </div>
                            </div>
                        </div>
                    );
                })}
                {stackAnim ? (
                    <BoxSelectStackAnimLayer
                        items={stackAnim.items}
                        kind={stackAnim.kind}
                        isDark={isDark}
                        onSettled={finishStackAnim}
                    />
                ) : null}
            </div>
        </div>
        </>
    );
};

export const CollectionFolderLayer = memo(CollectionFolderLayerComponent);
export default CollectionFolderLayer;
