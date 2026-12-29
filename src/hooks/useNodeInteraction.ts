// 节点交互逻辑 Hook
// 提取节点鼠标事件处理函数

import { useCallback } from 'react';
import { flushSync } from 'react-dom';
import { showImmediateCanvasNodeSelection } from '../utils/immediateCanvasNodeSelection';
import type { CanvasNode, Connection, ViewState } from '../types';
import { computeInheritedDuplicateNames } from '../utils/nodeCopyNaming';
import {
    prepareNodeForDuplicate,
    remapDuplicatedGenReferenceBindings,
} from '../utils/nodeDuplicate';
import { finalizeConnectionMountAnimations } from '../components/Canvas/ConnectionsLayerDirect';
import { skipCanvasNodeMountFade } from '../utils/canvasViewportMountPolicy';
import {
    beginCanvasInteracting,
    getActiveNodeDragIds,
    isCanvasViewInteracting,
    notifyCanvasViewInteracting,
    resetCanvasInteracting,
    setActiveNodeDragIds,
} from '../utils/canvasDragState';
import { isCanvasAgentWriting } from '../app/canvasAgent/canvasAgentWriteLock';
import { isCanvasLocalCacheMode } from '../utils/canvasStorageMode';
import { clearCanvasNodeDragLivePositions, setCanvasNodeDragLivePosition } from '../utils/canvasNodeDragLive';
import { resolveNodeWorldPosition } from '../utils/boxSelectDragChrome';
import { syncMirroredCanvasSelectedNodeIds } from '../utils/canvasSelectionGuard';
import { updateNodePositionCache } from './useEdgeSystem';
import { interruptZoomSettleForGesture } from './useCanvasZoom';
import { hasSamePortConnection } from '../utils/connectionDuplicate';
import {
    isFullMediaEditorShellCandidate,
    shouldBeginNodeDrag,
} from '../utils/canvasLightThumbPolicy';
import { markCanvasNodePressed } from '../utils/canvasNodeEditorMount';

function nodeDragNeedsReactDragFlag(node: CanvasNode): boolean {
    // 与 CanvasNodeRenderer defer / lite shell 候选对齐，拖动时才有 isNodeDragging 可卸完整壳
    return isFullMediaEditorShellCandidate(node);
}

let releaseArmedNodeDrag: (() => void) | null = null;

function resetStaleNodeDrag(): void {
    // 正常缩放接拖动时不能强制复位，否则会向所有缩略图和视口订阅者发一次空闲通知。
    if (isCanvasViewInteracting() || getActiveNodeDragIds().size > 0) {
        resetCanvasInteracting({ force: true });
    }
}

function disarmNodeDrag(): void {
    releaseArmedNodeDrag?.();
    releaseArmedNodeDrag = null;
}
interface UseNodeInteractionProps {
    selectedNodeIds: Set<string>;
    connectingSource: string | null;
    connectingTarget: string | null;
    connectingInputType: 'default' | 'oref' | 'sref' | 'veo_start' | 'veo_end' | null;
    // 【多选图片连接功能】批量连接源节点
    multiConnectingSourceIds?: string[] | null;
    // 【反向批量连接功能】批量连接目标节点
    multiConnectingTargetIds?: string[] | null;
    viewRef: React.MutableRefObject<ViewState>;
    dragStartPos: React.MutableRefObject<{ x: number; y: number; view: ViewState }>;
    nodeStartPos: React.MutableRefObject<{ x: number; y: number }>;
    dragElementRef: React.MutableRefObject<HTMLElement | null>;
    dragNodeIdRef: React.MutableRefObject<string | null>;
    setSelectedNodeId: (id: string | null) => void;
    setSelectedNodeIds: React.Dispatch<React.SetStateAction<Set<string>>>;
    /** 【收纳】非框选导致的选区变化时调用，用于隐藏收纳入口 */
    onSelectionNotFromBoxSelect?: () => void;
    /** 点击节点时取消分组选中（隐藏打组工具条） */
    onClearGroupSelection?: () => void;
    setDragNodeId: (id: string | null) => void;
    setResizingNodeId: (id: string | null) => void;
    setResizeDirection: (direction: { horizontal: 'left' | 'right' | 'none'; vertical: 'top' | 'bottom' | 'none' } | null) => void;
    setConnections: React.Dispatch<React.SetStateAction<Connection[]>>;
    setConnectingSource: (id: string | null) => void;
    setConnectingTarget: (id: string | null) => void;
    setConnectingInputType: React.Dispatch<React.SetStateAction<'default' | 'oref' | 'sref' | 'veo_start' | 'veo_end' | null>>;
    // 【多选图片连接功能】批量连接处理
    setMultiConnectingSourceIds?: React.Dispatch<React.SetStateAction<string[] | null>>;
    // 【反向批量连接功能】批量连接处理
    setMultiConnectingTargetIds?: React.Dispatch<React.SetStateAction<string[] | null>>;
    generateId: () => string;
    setNodes: React.Dispatch<React.SetStateAction<CanvasNode[]>>;
    nodesRef: React.MutableRefObject<CanvasNode[]>;
    /** Alt+复制时用来判断「提示词由上游提供」，避免把上游正文写进新节点提示词框 */
    connectionsRef?: React.MutableRefObject<Connection[]>;
    /** 用于 Alt+复制时同步选中 ref，确保拖拽的是复制节点 */
    selectedNodeIdsRef?: React.MutableRefObject<Set<string>>;
    /**
     * Box-selected nodes share the lightweight bounds-drag pipeline.
     * Returning true means that pipeline owns the gesture.
     */
    onMultiSelectionDragStart?: (
        clientX: number,
        clientY: number,
        options?: { altKey?: boolean },
    ) => boolean;
    /** 画布全局涂鸦笔/橡皮：事件需冒泡到画布以在节点区域落笔，且不应启动节点拖拽 */
    canvasDoodleBrushOrEraserPassthrough?: boolean;
    /** 节点拖拽手势起手（dragNodeIdRef 已写入）时立刻挂 window 指针会话，不必等 React commit */
    onNodeDragGestureStart?: () => void;
}

export function useNodeInteraction({
    selectedNodeIds,
    connectingSource,
    connectingTarget,
    connectingInputType,
    multiConnectingSourceIds,
    multiConnectingTargetIds,
    viewRef,
    dragStartPos,
    nodeStartPos,
    dragElementRef,
    dragNodeIdRef,
    setSelectedNodeId,
    setSelectedNodeIds,
    onSelectionNotFromBoxSelect,
    onClearGroupSelection,
    setDragNodeId,
    setResizingNodeId,
    setResizeDirection,
    setConnections,
    setConnectingSource,
    setConnectingTarget,
    setConnectingInputType,
    setMultiConnectingSourceIds,
    setMultiConnectingTargetIds,
    generateId,
    setNodes,
    nodesRef,
    connectionsRef,
    selectedNodeIdsRef,
    onMultiSelectionDragStart,
    canvasDoodleBrushOrEraserPassthrough = false,
    onNodeDragGestureStart,
}: UseNodeInteractionProps) {
    
    // 节点鼠标按下
    const handleNodeMouseDown = useCallback((e: React.MouseEvent, node: CanvasNode) => {
        if (e.button !== 0) return;
        const target = e.target as HTMLElement;
        // 文本节点非编辑态（含透明拖拽层）：允许直接拖动节点
        const isPassiveTextNodeTextarea =
            node.type === 'text-node' &&
            (target.closest('[data-text-node-drag-overlay]') != null ||
                (() => {
                    const textTa = target.closest('textarea[data-node-type="text-node"]');
                    return (
                        textTa instanceof HTMLTextAreaElement &&
                        textTa.getAttribute('data-node-text-editing') !== '1'
                    );
                })());
        if (
            !isPassiveTextNodeTextarea &&
            (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.tagName === 'BUTTON' ||
            target.classList.contains('connector') || target.closest('.connector'))
        ) {
            return;
        }
        if (canvasDoodleBrushOrEraserPassthrough) {
            const t = e.target as HTMLElement;
            if (
                t.closest(
                    'button, input, textarea, select, [contenteditable="true"], .node-dropdown-button, .node-dropdown-menu'
                )
            ) {
                return;
            }
            return;
        }
        if (isCanvasAgentWriting()) {
            e.stopPropagation();
            if (e.ctrlKey || e.metaKey) return;
            onClearGroupSelection?.();
            onSelectionNotFromBoxSelect?.();
            showImmediateCanvasNodeSelection(node.id);
            setSelectedNodeId(node.id);
            setSelectedNodeIds(prev => prev.size === 1 && prev.has(node.id) ? prev : new Set([node.id]));
            if (selectedNodeIdsRef) selectedNodeIdsRef.current = new Set([node.id]);
            syncMirroredCanvasSelectedNodeIds(new Set([node.id]));
            return;
        }
        e.stopPropagation();

        // 缩放后立刻拖节点：打断 settle 的 flush / invalidate / settled，避免起手粘帧
        interruptZoomSettleForGesture();
        // 按下时一起记录指针和视口，首个 move 之前也可能发生滚轮或边缘平移。
        const press = { x: e.clientX, y: e.clientY, view: { ...viewRef.current } };
        markCanvasNodePressed(node.id);

        // ref 可能刚被框选清空且尚未回填（空 Set 仍 truthy）；优先用非空 ref，否则回退 state
        const fromRef = selectedNodeIdsRef?.current;
        const currentSelectedIds =
            fromRef && fromRef.size > 0 ? fromRef : selectedNodeIds;
        const isAlreadySelected = currentSelectedIds.has(node.id);
        // Reuse the RAF-coalesced bounds-drag path when a gesture starts on a
        // member of an existing box selection. The legacy node path processed
        // every raw mousemove and repeatedly rebuilt node/edge maps.
        if (
            !(e.ctrlKey || e.metaKey) &&
            isAlreadySelected &&
            currentSelectedIds.size > 1 &&
            onMultiSelectionDragStart?.(e.clientX, e.clientY, { altKey: e.altKey })
        ) {
            e.preventDefault();
            return;
        }
        const seedIds =
            isAlreadySelected && currentSelectedIds.size > 1
                ? currentSelectedIds
                : new Set([node.id]);
        // 先按 DOM/旧 live 记下视觉锚点，再清会话；避免 API 回传后用 React 旧 x/y 当原点。
        const visualSeed = new Map<string, { x: number; y: number }>();
        seedIds.forEach((id) => {
            const n =
                id === node.id
                    ? node
                    : nodesRef.current.find((item) => item.id === id);
            if (!n) return;
            visualSeed.set(id, resolveNodeWorldPosition(id, { x: n.x, y: n.y }));
        });
        clearCanvasNodeDragLivePositions();
        
        if (e.ctrlKey || e.metaKey) {
            onSelectionNotFromBoxSelect?.();
            setSelectedNodeIds(prev => {
                const newSet = new Set(prev);
                if (newSet.has(node.id)) {
                    newSet.delete(node.id);
                } else {
                    newSet.add(node.id);
                }
                if (selectedNodeIdsRef) {
                    selectedNodeIdsRef.current = newSet;
                }
                if (newSet.size === 1) {
                    setSelectedNodeId(Array.from(newSet)[0]);
                } else {
                    setSelectedNodeId(null);
                }
                return newSet;
            });
            return;
        } else {
            onClearGroupSelection?.();
            const isMultiBoxDrag = isAlreadySelected && currentSelectedIds.size > 1;
            // 框选多选后拖动节点：保持包围框，不退出框选模式
            if (!isMultiBoxDrag) {
                onSelectionNotFromBoxSelect?.();
            }
            const nodesToDrag = isMultiBoxDrag ? new Set(currentSelectedIds) : new Set([node.id]);
            if (isAlreadySelected && currentSelectedIds.size > 1) {
                // 框选多选拖动：保持无主选中，避免单个节点升完整壳；并回填热路径 ref
                setSelectedNodeId(null);
                if (selectedNodeIdsRef) {
                    selectedNodeIdsRef.current = currentSelectedIds;
                }
                syncMirroredCanvasSelectedNodeIds(currentSelectedIds);
            } else {
                showImmediateCanvasNodeSelection(node.id);
                setSelectedNodeId(node.id);
                // 重按当前单选节点不创建新选区，否则打开提示词/准备拖动都会重跑 App。
                setSelectedNodeIds(prev => prev.size === 1 && prev.has(node.id) ? prev : new Set([node.id]));
                if (selectedNodeIdsRef) {
                    selectedNodeIdsRef.current = new Set([node.id]);
                }
                syncMirroredCanvasSelectedNodeIds(new Set([node.id]));
            }
            // 【Alt+拖拽复制】复制节点与“选中节点之间”的连线，拖拽的就是复制出的节点，原节点保持不动
            // 复制时清除运行时状态（如生成中描边、进度等），复制节点应为默认空闲状态
            if (e.altKey) {
                const currentNodes = nodesRef.current;
                const toDuplicate = currentNodes.filter(n => nodesToDrag.has(n.id));
                if (toDuplicate.length > 0) {
                    const toDuplicateIds = new Set(toDuplicate.map(n => n.id));
                    const newNodesRaw = toDuplicate.map((n) => {
                        const origin = visualSeed.get(n.id) ?? { x: n.x, y: n.y };
                        const newNode = prepareNodeForDuplicate({
                            ...n,
                            id: generateId(),
                            x: origin.x,
                            y: origin.y,
                            isGenerating: false,
                            extractingFrames: false,
                            isMasking: false,
                            errorMsg: undefined,
                            markers: n.markers ? n.markers.map(m => ({ ...m, id: generateId() })) : undefined,
                        }, {
                            connections: connectionsRef?.current,
                            nodes: currentNodes,
                            sourceId: n.id,
                        });
                        return newNode;
                    });
                    const inheritedNames = computeInheritedDuplicateNames(newNodesRaw, currentNodes);
                    // oldId -> newId 映射，用于同步复制连线 / 参考条顺序重写
                    const idMap = new Map<string, string>();
                    toDuplicate.forEach((orig, i) => {
                        idMap.set(orig.id, newNodesRaw[i].id);
                    });
                    const newNodes = remapDuplicatedGenReferenceBindings(
                        newNodesRaw.map((n, i) => ({ ...n, nodeName: inheritedNames[i] })),
                        toDuplicate,
                        idMap,
                    );
                    const oldToNew = new Map<string, CanvasNode>();
                    toDuplicate.forEach((orig, i) => {
                        oldToNew.set(orig.id, newNodes[i]);
                    });
                    const primaryCopy = oldToNew.get(node.id)!;
                    const copyIds = new Set(newNodes.map(n => n.id));
                    skipCanvasNodeMountFade(copyIds);

                    // 副本 DOM 必须在首帧 mousemove 前存在。拖动标记和选中放进同一次提交，
                    // 这样首次挂载就是轻壳。连线仍晚一帧，不影响跟手。
                    flushSync(() => {
                        setNodes((prev) => {
                            const next = [...prev, ...newNodes];
                            nodesRef.current = next;
                            return next;
                        });
                        // 同一帧就标成拖动中，副本首次挂载走轻壳，避免先装上完整内容再卸。
                        setDragNodeId(primaryCopy.id);
                        setSelectedNodeId(primaryCopy.id);
                        setSelectedNodeIds(copyIds);
                    });
                    // 【修复】Alt+复制后选中态应落在新副本上，并同步镜像集合，避免「旧节点仍显示选中」。
                    syncMirroredCanvasSelectedNodeIds(copyIds);
                    setConnections((prev) => {
                        const relatedConnections = prev.filter(
                            (c) => toDuplicateIds.has(c.from) || toDuplicateIds.has(c.to),
                        );
                        if (relatedConnections.length === 0) return prev;
                        const createdConnections: Connection[] = relatedConnections.map((c) => ({
                            ...c,
                            id: generateId(),
                            from: idMap.get(c.from) || c.from,
                            to: idMap.get(c.to) || c.to,
                        }));
                        return [...prev, ...createdConnections];
                    });
                    // 副本 DOM 已挂载：把即时选中高亮从旧节点移到新节点（避免旧节点仍呈选中态）
                    showImmediateCanvasNodeSelection(primaryCopy.id);
                    if (selectedNodeIdsRef) {
                        selectedNodeIdsRef.current = copyIds;
                    }

                    dragNodeIdRef.current = primaryCopy.id;
                    nodeStartPos.current = { x: primaryCopy.x, y: primaryCopy.y };
                    dragStartPos.current = press;
                    dragElementRef.current = null; // 复制节点尚未渲染，mousemove 时会 querySelector 获取
                    copyIds.forEach((id) => {
                        const n = newNodes.find((item) => item.id === id);
                        if (n) setCanvasNodeDragLivePosition(id, n.x, n.y);
                    });
                    // 【防卡死】Alt+复制拖拽同样先归一化残留 interacting 计数（见下方普通拖拽注释）
                    resetStaleNodeDrag();
                    beginCanvasInteracting({ skipBodyClass: true });
                    if (!isCanvasLocalCacheMode()) {
                        document.body.classList.add('canvas-node-dragging');
                    }
                    setActiveNodeDragIds(Array.from(copyIds));
                    onNodeDragGestureStart?.();
                    requestAnimationFrame(() => finalizeConnectionMountAnimations());
                    return;
                }
            }
        }
        // 点选不要在按下时进入拖动态。canvas-node-dragging 和松手 settle
        // 会让整页后代重算样式，再叠上完整壳和提示词面板，点击就会掉帧。
        // 超过点击阈值才提交拖动；原点仍是按下坐标，节点会一下跟到手。
        const dragElement = e.currentTarget.closest('[data-node-id]') as HTMLElement | null;
        disarmNodeDrag();
        const commitNodeDrag = () => {
            // 按下到越过拖动阈值之间也可能收到滚轮，不能把这段缩放当作残留拖动复位。
            interruptZoomSettleForGesture();
            dragStartPos.current = press;
            const primarySeed = visualSeed.get(node.id) ?? { x: node.x, y: node.y };
            nodeStartPos.current = primarySeed;
            // 首帧 mousemove 前若有重渲染，外壳读取 live 坐标，避免用旧 x/y 覆盖。
            // 同步写入 nodeSizeCache，保证 beginGroupEdgeDrag 快照与拖动原点一致。
            visualSeed.forEach((pos, id) => {
                setCanvasNodeDragLivePosition(id, pos.x, pos.y);
                updateNodePositionCache(id, pos.x, pos.y);
            });
            // 同步标记当前节点的浮层/光标；命中拦截由专用挡板承担，不改其它节点子树。
            dragElementRef.current = dragElement;
            dragElement?.classList.add('node-dragging-self');
            // 【防卡死】起手前归一化历史残留的 interacting 引用计数：若上一次拖拽的
            // mouseup/pointerup 丢失，body.canvas-interacting 会一直 pointer-events:none，
            // 表现为新建节点/所有节点无法点击、拖动、选中、删除。force 复位后再重新计数。
            resetStaleNodeDrag();
            // 起手只占引用计数 + DOM class；setDragNodeId / interacting 订阅推到下一帧，
            // 避免 92 节点整树提交与跟手首帧抢同一张显示帧（CDP：起手 worst≈50ms，跟手≈16.8ms）。
            beginCanvasInteracting({ skipBodyClass: true, skipNotify: true });
            if (!isCanvasLocalCacheMode()) {
                document.body.classList.add('canvas-node-dragging');
                document.getElementById('canvas-bg')?.classList.add('canvas-node-dragging');
            }
            setActiveNodeDragIds(Array.from(seedIds));
            dragNodeIdRef.current = node.id;
            onNodeDragGestureStart?.();
            const armedId = node.id;
            const conns = connectionsRef?.current;
            const hasDraggedConnections = !conns || conns.some(
                (c) => seedIds.has(c.from) || seedIds.has(c.to),
            );
            const needsReactDragFlag = hasDraggedConnections || nodeDragNeedsReactDragFlag(node);
            // 双 rAF：先让跟手 transform 上屏。
            // 无连线的文字等非轻壳：不 setDragNodeId、不 notify（CDP：二者都会拉起 App 整树 ≈50ms）。
            // 有连线必须提交：连线渲染计划靠 React dragNodeId 把相关线从静态 canvas 挪到跟手 SVG，
            // 否则线冻在原位（低缩放走静态 canvas 时最明显）。
            // 媒体轻壳仍要 React flag 卸编辑器，并在下一帧 notify 冻结视频。
            requestAnimationFrame(() => {
                if (dragNodeIdRef.current !== armedId) return;
                if (!needsReactDragFlag) {
                    requestAnimationFrame(() => finalizeConnectionMountAnimations());
                    return;
                }
                setDragNodeId(armedId);
                requestAnimationFrame(() => {
                    if (dragNodeIdRef.current !== armedId) return;
                    notifyCanvasViewInteracting();
                    finalizeConnectionMountAnimations();
                });
            });
        };
        const onArmMove = (ev: MouseEvent) => {
            if (!shouldBeginNodeDrag(ev.clientX - press.x, ev.clientY - press.y)) return;
            disarmNodeDrag();
            commitNodeDrag();
        };
        const onArmUp = () => {
            disarmNodeDrag();
        };
        window.addEventListener('mousemove', onArmMove, true);
        window.addEventListener('mouseup', onArmUp, true);
        releaseArmedNodeDrag = () => {
            window.removeEventListener('mousemove', onArmMove, true);
            window.removeEventListener('mouseup', onArmUp, true);
        };
    }, [selectedNodeIds, setSelectedNodeId, setSelectedNodeIds, setDragNodeId, setNodes, nodesRef, connectionsRef, viewRef, dragStartPos, nodeStartPos, dragElementRef, dragNodeIdRef, generateId, onSelectionNotFromBoxSelect, selectedNodeIdsRef, onMultiSelectionDragStart, canvasDoodleBrushOrEraserPassthrough, onClearGroupSelection, setConnections, onNodeDragGestureStart]);

    // 节点鼠标释放
    const handleNodeMouseUp = useCallback((e: React.MouseEvent, node: CanvasNode) => {
        // 【反向批量连接功能】反向批量连接处理（一个源连接到多个目标）
        if (multiConnectingTargetIds && multiConnectingTargetIds.length > 0) {
            // 过滤掉源节点本身（避免自连接）
            const validTargetIds = multiConnectingTargetIds.filter(id => id !== node.id);
            let didConnect = false;
            if (validTargetIds.length > 0) {
                // 批量创建连接：从当前节点（源）到所有选中的目标节点
                setConnections((prev) => {
                    const additions = validTargetIds
                        .filter(
                            (toId) => !hasSamePortConnection(prev, node.id, toId, 'default'),
                        )
                        .map((toId) => ({
                            id: generateId(),
                            from: node.id,
                            to: toId,
                        }));
                    if (additions.length) didConnect = true;
                    return additions.length ? [...prev, ...additions] : prev;
                });
            }
            if (!didConnect) return;
            e.stopPropagation();
            // 清除反向批量连接状态
            if (setMultiConnectingTargetIds) {
                setMultiConnectingTargetIds(null);
            }
            return;
        }
        
        // 【多选图片连接功能】批量连接处理
        if (multiConnectingSourceIds && multiConnectingSourceIds.length > 0) {
            // 过滤掉目标节点本身（避免自连接）
            const validSourceIds = multiConnectingSourceIds.filter(id => id !== node.id);
            let didConnect = false;
            if (validSourceIds.length > 0) {
                // 批量创建连接
                setConnections((prev) => {
                    const additions = validSourceIds
                        .filter(
                            (fromId) => !hasSamePortConnection(prev, fromId, node.id, 'default'),
                        )
                        .map((fromId) => ({
                            id: generateId(),
                            from: fromId,
                            to: node.id,
                        }));
                    if (additions.length) didConnect = true;
                    return additions.length ? [...prev, ...additions] : prev;
                });
            }
            if (!didConnect) return;
            e.stopPropagation();
            // 清除批量连接状态
            if (setMultiConnectingSourceIds) {
                setMultiConnectingSourceIds(null);
            }
            if (setMultiConnectingTargetIds) {
                setMultiConnectingTargetIds(null);
            }
            return;
        }
        
        if (connectingSource && connectingSource !== node.id) {
            let didConnect = false;
            const newConnection = { id: generateId(), from: connectingSource, to: node.id };
            setConnections((prev) => {
                if (hasSamePortConnection(prev, connectingSource, node.id, 'default')) return prev;
                didConnect = true;
                return [...prev, newConnection];
            });
            // 同口重复：不吞事件、不清预览线，交给画布松手逻辑弹出拉线菜单
            if (!didConnect) return;
            e.stopPropagation();
            setConnectingSource(null);
            return;
        }
        if (connectingTarget && connectingTarget !== node.id) {
            let didConnect = false;
            // 反向连接时包含 inputType
            const newConnection: Connection = { 
                id: generateId(), 
                from: node.id, 
                to: connectingTarget,
                ...(connectingInputType && connectingInputType !== 'default' ? { inputType: connectingInputType } : {})
            };
            setConnections((prev) => {
                if (
                    hasSamePortConnection(
                        prev,
                        node.id,
                        connectingTarget,
                        connectingInputType,
                    )
                ) {
                    return prev;
                }
                didConnect = true;
                return [...prev, newConnection];
            });
            if (!didConnect) return;
            e.stopPropagation();
            setConnectingTarget(null);
            setConnectingInputType(null);
            return;
        }
    }, [connectingSource, connectingTarget, connectingInputType, multiConnectingSourceIds, multiConnectingTargetIds, generateId, setConnections, setConnectingSource, setConnectingTarget, setConnectingInputType, setMultiConnectingSourceIds, setMultiConnectingTargetIds]);

    // 开始调整节点大小
    const handleStartResize = useCallback((nodeId: string, direction: { horizontal: 'left' | 'right' | 'none'; vertical: 'top' | 'bottom' | 'none' }) => {
        // 多选（含框选）时禁止单节点缩放：四角手柄会抢走组拖事件，导致连线撕裂、拖动沉重
        const ids = selectedNodeIdsRef?.current ?? selectedNodeIds;
        if (ids.size >= 2 && ids.has(nodeId)) {
            return;
        }
        setResizingNodeId(nodeId);
        setResizeDirection(direction);
    }, [selectedNodeIds, selectedNodeIdsRef, setResizingNodeId, setResizeDirection]);

    return {
        handleNodeMouseDown,
        handleNodeMouseUp,
        handleStartResize,
    };
}
