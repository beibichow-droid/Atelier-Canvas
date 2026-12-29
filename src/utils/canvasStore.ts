/**
 * canvasStore - 画布核心状态模块级 store（阶段 3 分批迁移）。
 *
 * 批 A（当前）：视口 / 展示态 7 个字段（canvasViewPanning 因 startTransition 降优先级语义暂留 App state）。
 * 后续批 B（交互/工具态）、批 C（nodes/connections/groups 与画布计算层）将逐域并入；
 * App 壳层通过 useCanvasStore(selector) 订阅。
 *
 * 设计要点：
 * - state 快照单对象；每次 commit 新建快照（保持引用语义，useSyncExternalStore 不无限循环）。
 * - 内置 ref（canvasViewRef 等）随 commit 同步，异步路径（Agent 桥、拖拽热路径）直读直写，
 *   替换 App 原有的同名 useRef（迁移时 `const viewRef = canvasViewRef` 一行替换）。
 * - setter 引用永久稳定且兼容 React Dispatch 签名（支持值 / 函数式更新），
 *   迁移时 App 内所有 setXxx 调用点无需改动，仅替换声明行。
 * - useCanvasStore 带选择器缓存（引用不变则复用同一快照值），订阅者按需重渲染。
 */
import { useCallback, useRef, useSyncExternalStore } from 'react';
import type { CanvasNode, Connection, NodeGroup, ViewState } from '../types';
import { getDefaultCanvasView } from '../config/canvas';
import { getCanvasJsSuspendLevel, type CanvasJsSuspendLevel } from './canvasJsSuspend';
import type { FrameBudgetPressure } from './frameBudgetScheduler';
import type { CanvasDoodleStroke, CanvasTextBox, DoodleInputPoint } from '../app/canvasDoodle';
import type { DoodleSubTool } from '../components/Canvas/DoodleFloatingToolbars';
import type { CanvasAlignmentGuide } from '../components/Canvas/CanvasConnectionLayer';
import type { FocusEditAnalysis } from '../types/focusEdit';
import { loadFocusEditSettings } from './focusEditSettings';
import { syncMirroredCanvasSelectedNodeIds } from './canvasSelectionGuard';

export interface CanvasStoreState {
    // —— 批 A：视口 / 展示态 ——
    view: ViewState;
    viewportSize: { width: number; height: number };
    isPanning: boolean;
    isViewportZooming: boolean;
    jsSuspendLevel: CanvasJsSuspendLevel;
    nodeRenderStage: 'low' | 'medium' | 'high-inview';
    framePressure: FrameBudgetPressure;
    // —— 批 B-1：核心交互态 ——
    activeTool: string;
    selectedGroupId: string | null;
    selectedNodeId: string | null;
    selectedNodeIds: Set<string>;
    selectedConnectionId: string | null;
    focusRippleNodeId: string | null;
    focusRippleNonce: number;
    showCollectionForBoxSelect: boolean;
    showBoxSelectBounds: boolean;
    alignmentGuides: CanvasAlignmentGuide[];
    isDragging: boolean;
    dragNodeId: string | null;
    resizingNodeId: string | null;
    resizeDirection: {
        horizontal: 'left' | 'right' | 'none';
        vertical: 'top' | 'bottom' | 'none';
    } | null;
    connectingSource: string | null;
    connectingTarget: string | null;
    connectingInputType: 'default' | 'oref' | 'sref' | 'veo_start' | 'veo_end' | null;
    multiImageConnectionActive: boolean;
    reverseBatchConnectionActive: boolean;
    multiConnectingSourceIds: string[] | null;
    multiConnectingTargetIds: string[] | null;
    isSelecting: boolean;
    selectionBox: { startX: number; startY: number; endX: number; endY: number } | null;
    cropSelectModeNodeId: string | null;
    markerModeNodeId: string | null;
    doodleDrawingNodeId: string | null;
    connectionDial: {
        visible: boolean;
        nodeId: string | null;
        portDirection: 'output' | 'input' | null;
        x: number;
        y: number;
        options: Array<{ type: string; label: string; icon?: string }>;
    } | null;
    boxSelectDragMountTick: number;
    // —— 批 C：核心数据 ——
    nodes: CanvasNode[];
    connections: Connection[];
    groups: NodeGroup[];
    // —— 批 B-2：工具态 ——
    canvasTextBoxes: CanvasTextBox[];
    canvasDoodleStrokes: CanvasDoodleStroke[];
    doodleDraftPoints: Array<{ x: number; y: number }> | null;
    doodleDraftInputPoints: DoodleInputPoint[] | null;
    doodleSubTool: DoodleSubTool;
    doodleBrushColor: string;
    doodleBrushWidth: number;
    doodleEraserWidth: number;
    doodleEraserHudPos: { x: number; y: number } | null;
    selectedDoodleIds: string[];
    doodleMarqueeWorld: { x0: number; y0: number; x1: number; y1: number } | null;
    doodleSelCapsuleColor: string;
    editingCanvasTextId: string | null;
    selectedCanvasTextId: string | null;
    hoverCanvasTextId: string | null;
    isCanvasTextDragging: boolean;
    textDrawDraft: { startX: number; startY: number; endX: number; endY: number } | null;
    compactRefCanvasPickTargetGenNodeId: string | null;
    storyboardShotCanvasPick: {
        boardNodeId: string;
        shotId: string;
        pickKind: 'ref' | 'startFrame' | 'endFrame';
    } | null;
    clipboardPromptReplaceTip: { nodeId: string; nonce: number } | null;
    compactCanvasPickResumeSnap: { genNodeId: string; t: number } | null;
    focusEditPromptOpenSnap: { genNodeId: string; t: number } | null;
    focusEditTargetGenNodeId: string | null;
    focusEditAnalyzingNodeId: string | null;
    focusEditActiveSourceNodeId: string | null;
    focusEditAnalysesByNodeId: Record<string, FocusEditAnalysis[]>;
    focusEditVisionModelId: string;
    focusEditPlatformGroup: string;
}

const initialWindowWidth = typeof window !== 'undefined' ? window.innerWidth : 1024;
const initialWindowHeight = typeof window !== 'undefined' ? window.innerHeight : 768;

let state: CanvasStoreState = {
    // 批 A
    view: getDefaultCanvasView(),
    viewportSize: { width: initialWindowWidth, height: initialWindowHeight },
    isPanning: false,
    isViewportZooming: false,
    jsSuspendLevel: getCanvasJsSuspendLevel(),
    nodeRenderStage: 'low',
    framePressure: 'idle',
    // 批 B-1
    activeTool: 'select',
    selectedGroupId: null,
    selectedNodeId: null,
    selectedNodeIds: new Set<string>(),
    selectedConnectionId: null,
    focusRippleNodeId: null,
    focusRippleNonce: 0,
    showCollectionForBoxSelect: false,
    showBoxSelectBounds: false,
    alignmentGuides: [],
    isDragging: false,
    dragNodeId: null,
    resizingNodeId: null,
    resizeDirection: null,
    connectingSource: null,
    connectingTarget: null,
    connectingInputType: null,
    multiImageConnectionActive: false,
    reverseBatchConnectionActive: false,
    multiConnectingSourceIds: null,
    multiConnectingTargetIds: null,
    isSelecting: false,
    selectionBox: null,
    cropSelectModeNodeId: null,
    markerModeNodeId: null,
    doodleDrawingNodeId: null,
    connectionDial: null,
    boxSelectDragMountTick: 0,
    // 批 C
    nodes: [],
    connections: [],
    groups: [],
    // 批 B-2
    canvasTextBoxes: [],
    canvasDoodleStrokes: [],
    doodleDraftPoints: null,
    doodleDraftInputPoints: null,
    doodleSubTool: 'brush',
    doodleBrushColor: '#171717',
    doodleBrushWidth: 2.75,
    doodleEraserWidth: 18,
    doodleEraserHudPos: null,
    selectedDoodleIds: [],
    doodleMarqueeWorld: null,
    doodleSelCapsuleColor: '#171717',
    editingCanvasTextId: null,
    selectedCanvasTextId: null,
    hoverCanvasTextId: null,
    isCanvasTextDragging: false,
    textDrawDraft: null,
    compactRefCanvasPickTargetGenNodeId: null,
    storyboardShotCanvasPick: null,
    clipboardPromptReplaceTip: null,
    compactCanvasPickResumeSnap: null,
    focusEditPromptOpenSnap: null,
    focusEditTargetGenNodeId: null,
    focusEditAnalyzingNodeId: null,
    focusEditActiveSourceNodeId: null,
    focusEditAnalysesByNodeId: {},
    focusEditVisionModelId: loadFocusEditSettings().modelId,
    focusEditPlatformGroup: loadFocusEditSettings().platformGroup,
};

/** 视口快照 ref：commit(view) 时同步；异步/热路径直读直写（替换 App 原 viewRef） */
export const canvasViewRef: { current: ViewState } = { current: state.view };

// —— 批 C 伴生 ref（commit 时同步；替换 App 同名 useRef）——
export const canvasNodesRef: { current: CanvasNode[] } = { current: state.nodes };
export const canvasConnectionsRef: { current: Connection[] } = { current: state.connections };

// —— 批 B-1 伴生 ref（commit 时同步；替换 App 同名 useRef）——
export const selectedNodeIdRef: { current: string | null } = { current: state.selectedNodeId };
export const selectedNodeIdsRef: { current: Set<string> } = { current: state.selectedNodeIds };
export const selectedGroupIdRef: { current: string | null } = { current: state.selectedGroupId };
export const selectedConnectionIdRef: { current: string | null } = { current: state.selectedConnectionId };
export const cropSelectModeNodeIdRef: { current: string | null } = { current: state.cropSelectModeNodeId };
export const isSelectingRef: { current: boolean } = { current: state.isSelecting };

// —— 批 B-1b 交互状态伴生 ref（commit 时同步；替代 useCanvasEvents 内生命周期同步，App 壳层不重渲染时仍实时）——
export const isPanningRef: { current: boolean } = { current: state.isPanning };
export const isDraggingRef: { current: boolean } = { current: state.isDragging };
export const dragNodeIdRef: { current: string | null } = { current: state.dragNodeId };
export const resizingNodeIdRef: { current: string | null } = { current: state.resizingNodeId };
export const resizeDirectionRef: { current: CanvasStoreState['resizeDirection'] } = { current: state.resizeDirection };
export const connectingSourceRef: { current: string | null } = { current: state.connectingSource };
export const connectingTargetRef: { current: string | null } = { current: state.connectingTarget };
export const connectingInputTypeRef: { current: string | null } = { current: state.connectingInputType };
export const multiConnectingSourceIdsRef: { current: string[] | null } = { current: state.multiConnectingSourceIds };
export const multiConnectingTargetIdsRef: { current: string[] | null } = { current: state.multiConnectingTargetIds };
export const selectionBoxRef: { current: CanvasStoreState['selectionBox'] } = { current: state.selectionBox };

/** 节点 Map 伴生 ref：commit(nodes) 时重建；事件热路径 O(1) 查节点（替代 useCanvasEvents 内 [nodes] effect 同步） */
export const canvasNodeMapRef: { current: Map<string, CanvasNode> } = {
    current: new Map(state.nodes.map((n) => [n.id, n])),
};

const listeners = new Set<() => void>();

function emit(): void {
    listeners.forEach((l) => l());
}

/**
 * 全局提交版本号：每次 commit 递增。供「画布 JSX 段 useMemo 缓存」等粗粒度消费方使用，
 * 避免逐一列举几十个 store 字段依赖（store 字段变化必然重算，非画布状态变化时缓存命中）。
 */
let storeVersion = 0;

export function getCanvasStoreVersion(): number {
    return storeVersion;
}

export function getCanvasStoreState(): CanvasStoreState {
    return state;
}

export function subscribeCanvasStore(listener: () => void): () => void {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
}

/** 内部统一提交：更新快照 + 同步内置 ref + notify；值未变（Object.is）时跳过，对齐 useState 语义 */
function commit<K extends keyof CanvasStoreState>(key: K, value: CanvasStoreState[K]): void {
    if (Object.is(state[key], value)) return;
    state = { ...state, [key]: value };
    storeVersion += 1;
    switch (key) {
        case 'view':
            canvasViewRef.current = value as ViewState;
            break;
        case 'selectedNodeId':
            selectedNodeIdRef.current = value as string | null;
            break;
        case 'selectedNodeIds':
            selectedNodeIdsRef.current = value as Set<string>;
            // 镜像选中视图同步下沉到 commit（原 App 快照回写 effect 已删除）
            syncMirroredCanvasSelectedNodeIds(value as Set<string>);
            break;
        case 'selectedGroupId':
            selectedGroupIdRef.current = value as string | null;
            break;
        case 'selectedConnectionId':
            selectedConnectionIdRef.current = value as string | null;
            break;
        case 'cropSelectModeNodeId':
            cropSelectModeNodeIdRef.current = value as string | null;
            break;
        case 'nodes':
            canvasNodesRef.current = value as CanvasNode[];
            canvasNodeMapRef.current = new Map((value as CanvasNode[]).map((n) => [n.id, n]));
            break;
        case 'connections':
            canvasConnectionsRef.current = value as Connection[];
            break;
        case 'isPanning':
            isPanningRef.current = value as boolean;
            break;
        case 'isDragging':
            isDraggingRef.current = value as boolean;
            break;
        case 'dragNodeId':
            dragNodeIdRef.current = value as string | null;
            break;
        case 'resizingNodeId':
            resizingNodeIdRef.current = value as string | null;
            break;
        case 'resizeDirection':
            resizeDirectionRef.current = value as CanvasStoreState['resizeDirection'];
            break;
        case 'connectingSource':
            connectingSourceRef.current = value as string | null;
            break;
        case 'connectingTarget':
            connectingTargetRef.current = value as string | null;
            break;
        case 'connectingInputType':
            connectingInputTypeRef.current = value as string | null;
            break;
        case 'multiConnectingSourceIds':
            multiConnectingSourceIdsRef.current = value as string[] | null;
            break;
        case 'multiConnectingTargetIds':
            multiConnectingTargetIdsRef.current = value as string[] | null;
            break;
        case 'selectionBox':
            selectionBoxRef.current = value as CanvasStoreState['selectionBox'];
            break;
        // 注意：isSelecting 不做 ref 自动同步——isSelectingRef 原语义仅由交互热路径
        // （useCanvasEvents 内 mousedown/mouseup）直写，state 是渲染镜像；若随 commit 覆盖，
        // 会破坏「esc 中断框选」等路径的收尾判断。
        default:
            break;
    }
    emit();
}

export type CanvasStoreSetter<T> = (value: T | ((prev: T) => T)) => void;

/** Dispatch 兼容的稳定 setter（支持函数式更新，引用永久稳定） */
function makeSetter<K extends keyof CanvasStoreState>(key: K): CanvasStoreSetter<CanvasStoreState[K]> {
    return (value) => {
        const next =
            typeof value === 'function'
                ? (value as (prev: CanvasStoreState[K]) => CanvasStoreState[K])(state[key])
                : value;
        commit(key, next);
    };
}

export const setCanvasView: CanvasStoreSetter<ViewState> = makeSetter('view');
export const setCanvasViewportSize: CanvasStoreSetter<CanvasStoreState['viewportSize']> =
    makeSetter('viewportSize');
export const setIsCanvasPanning: CanvasStoreSetter<boolean> = makeSetter('isPanning');
export const setIsCanvasViewportZooming: CanvasStoreSetter<boolean> = makeSetter('isViewportZooming');
export const setCanvasJsSuspendLevel: CanvasStoreSetter<CanvasJsSuspendLevel> =
    makeSetter('jsSuspendLevel');
export const setCanvasNodeRenderStage: CanvasStoreSetter<CanvasStoreState['nodeRenderStage']> =
    makeSetter('nodeRenderStage');
export const setCanvasFramePressure: CanvasStoreSetter<FrameBudgetPressure> =
    makeSetter('framePressure');
// —— 批 B-1 setters ——
export const setCanvasActiveTool: CanvasStoreSetter<string> = makeSetter('activeTool');
export const setCanvasSelectedGroupId: CanvasStoreSetter<string | null> = makeSetter('selectedGroupId');
export const setCanvasSelectedNodeId: CanvasStoreSetter<string | null> = makeSetter('selectedNodeId');
export const setCanvasSelectedNodeIds: CanvasStoreSetter<Set<string>> = makeSetter('selectedNodeIds');
export const setCanvasSelectedConnectionId: CanvasStoreSetter<string | null> =
    makeSetter('selectedConnectionId');
export const setCanvasFocusRippleNodeId: CanvasStoreSetter<string | null> =
    makeSetter('focusRippleNodeId');
export const setCanvasFocusRippleNonce: CanvasStoreSetter<number> = makeSetter('focusRippleNonce');
export const setCanvasShowCollectionForBoxSelect: CanvasStoreSetter<boolean> =
    makeSetter('showCollectionForBoxSelect');
export const setCanvasShowBoxSelectBounds: CanvasStoreSetter<boolean> =
    makeSetter('showBoxSelectBounds');
export const setCanvasAlignmentGuides: CanvasStoreSetter<CanvasStoreState['alignmentGuides']> =
    makeSetter('alignmentGuides');
export const setIsCanvasDragging: CanvasStoreSetter<boolean> = makeSetter('isDragging');
export const setCanvasDragNodeId: CanvasStoreSetter<string | null> = makeSetter('dragNodeId');
export const setCanvasResizingNodeId: CanvasStoreSetter<string | null> = makeSetter('resizingNodeId');
export const setCanvasResizeDirection: CanvasStoreSetter<CanvasStoreState['resizeDirection']> =
    makeSetter('resizeDirection');
export const setCanvasConnectingSource: CanvasStoreSetter<string | null> =
    makeSetter('connectingSource');
export const setCanvasConnectingTarget: CanvasStoreSetter<string | null> =
    makeSetter('connectingTarget');
export const setCanvasConnectingInputType: CanvasStoreSetter<CanvasStoreState['connectingInputType']> =
    makeSetter('connectingInputType');
export const setCanvasMultiImageConnectionActive: CanvasStoreSetter<boolean> =
    makeSetter('multiImageConnectionActive');
export const setCanvasReverseBatchConnectionActive: CanvasStoreSetter<boolean> =
    makeSetter('reverseBatchConnectionActive');
export const setCanvasMultiConnectingSourceIds: CanvasStoreSetter<string[] | null> =
    makeSetter('multiConnectingSourceIds');
export const setCanvasMultiConnectingTargetIds: CanvasStoreSetter<string[] | null> =
    makeSetter('multiConnectingTargetIds');
export const setIsCanvasSelecting: CanvasStoreSetter<boolean> = makeSetter('isSelecting');
export const setCanvasSelectionBox: CanvasStoreSetter<CanvasStoreState['selectionBox']> =
    makeSetter('selectionBox');
export const setCanvasCropSelectModeNodeId: CanvasStoreSetter<string | null> =
    makeSetter('cropSelectModeNodeId');
export const setCanvasMarkerModeNodeId: CanvasStoreSetter<string | null> =
    makeSetter('markerModeNodeId');
export const setCanvasDoodleDrawingNodeId: CanvasStoreSetter<string | null> =
    makeSetter('doodleDrawingNodeId');
export const setCanvasConnectionDial: CanvasStoreSetter<CanvasStoreState['connectionDial']> =
    makeSetter('connectionDial');
export const setCanvasBoxSelectDragMountTick: CanvasStoreSetter<number> =
    makeSetter('boxSelectDragMountTick');
// —— 批 C setters ——
export const setCanvasNodes: CanvasStoreSetter<CanvasNode[]> = makeSetter('nodes');
export const setCanvasConnections: CanvasStoreSetter<Connection[]> = makeSetter('connections');
export const setCanvasGroups: CanvasStoreSetter<NodeGroup[]> = makeSetter('groups');
// —— 批 B-2 setters ——
export const setCanvasCanvasTextBoxes: CanvasStoreSetter<CanvasTextBox[]> =
    makeSetter('canvasTextBoxes');
export const setCanvasCanvasDoodleStrokes: CanvasStoreSetter<CanvasDoodleStroke[]> =
    makeSetter('canvasDoodleStrokes');
export const setCanvasDoodleDraftPoints: CanvasStoreSetter<CanvasStoreState['doodleDraftPoints']> =
    makeSetter('doodleDraftPoints');
export const setCanvasDoodleDraftInputPoints: CanvasStoreSetter<DoodleInputPoint[] | null> =
    makeSetter('doodleDraftInputPoints');
export const setCanvasDoodleSubTool: CanvasStoreSetter<DoodleSubTool> = makeSetter('doodleSubTool');
export const setCanvasDoodleBrushColor: CanvasStoreSetter<string> = makeSetter('doodleBrushColor');
export const setCanvasDoodleBrushWidth: CanvasStoreSetter<number> = makeSetter('doodleBrushWidth');
export const setCanvasDoodleEraserWidth: CanvasStoreSetter<number> = makeSetter('doodleEraserWidth');
export const setCanvasDoodleEraserHudPos: CanvasStoreSetter<CanvasStoreState['doodleEraserHudPos']> =
    makeSetter('doodleEraserHudPos');
export const setCanvasSelectedDoodleIds: CanvasStoreSetter<string[]> =
    makeSetter('selectedDoodleIds');
export const setCanvasDoodleMarqueeWorld: CanvasStoreSetter<CanvasStoreState['doodleMarqueeWorld']> =
    makeSetter('doodleMarqueeWorld');
export const setCanvasDoodleSelCapsuleColor: CanvasStoreSetter<string> =
    makeSetter('doodleSelCapsuleColor');
export const setCanvasEditingCanvasTextId: CanvasStoreSetter<string | null> =
    makeSetter('editingCanvasTextId');
export const setCanvasSelectedCanvasTextId: CanvasStoreSetter<string | null> =
    makeSetter('selectedCanvasTextId');
export const setCanvasHoverCanvasTextId: CanvasStoreSetter<string | null> =
    makeSetter('hoverCanvasTextId');
export const setIsCanvasCanvasTextDragging: CanvasStoreSetter<boolean> =
    makeSetter('isCanvasTextDragging');
export const setCanvasTextDrawDraft: CanvasStoreSetter<CanvasStoreState['textDrawDraft']> =
    makeSetter('textDrawDraft');
export const setCanvasCompactRefCanvasPickTargetGenNodeId: CanvasStoreSetter<string | null> =
    makeSetter('compactRefCanvasPickTargetGenNodeId');
export const setCanvasStoryboardShotCanvasPick: CanvasStoreSetter<CanvasStoreState['storyboardShotCanvasPick']> =
    makeSetter('storyboardShotCanvasPick');
export const setCanvasClipboardPromptReplaceTip: CanvasStoreSetter<CanvasStoreState['clipboardPromptReplaceTip']> =
    makeSetter('clipboardPromptReplaceTip');
export const setCanvasCompactCanvasPickResumeSnap: CanvasStoreSetter<CanvasStoreState['compactCanvasPickResumeSnap']> =
    makeSetter('compactCanvasPickResumeSnap');
export const setCanvasFocusEditPromptOpenSnap: CanvasStoreSetter<CanvasStoreState['focusEditPromptOpenSnap']> =
    makeSetter('focusEditPromptOpenSnap');
export const setCanvasFocusEditTargetGenNodeId: CanvasStoreSetter<string | null> =
    makeSetter('focusEditTargetGenNodeId');
export const setCanvasFocusEditAnalyzingNodeId: CanvasStoreSetter<string | null> =
    makeSetter('focusEditAnalyzingNodeId');
export const setCanvasFocusEditActiveSourceNodeId: CanvasStoreSetter<string | null> =
    makeSetter('focusEditActiveSourceNodeId');
export const setCanvasFocusEditAnalysesByNodeId: CanvasStoreSetter<Record<string, FocusEditAnalysis[]>> =
    makeSetter('focusEditAnalysesByNodeId');
export const setCanvasFocusEditVisionModelId: CanvasStoreSetter<string> =
    makeSetter('focusEditVisionModelId');
export const setCanvasFocusEditPlatformGroup: CanvasStoreSetter<string> =
    makeSetter('focusEditPlatformGroup');

/**
 * 选择器订阅（带缓存）：selector 结果引用不变时复用缓存值，避免父组件多余重渲染。
 * 仅在画布相关子树使用；App 壳层如需快照读请用 getCanvasStoreState()（不订阅）。
 */
export function useCanvasStore<T>(selector: (s: CanvasStoreState) => T): T {
    const selectorRef = useRef(selector);
    selectorRef.current = selector;
    const cacheRef = useRef<{ value: T } | null>(null);
    const getSnapshot = useCallback(() => {
        const next = selectorRef.current(state);
        const cached = cacheRef.current;
        if (!cached || cached.value !== next) {
            cacheRef.current = { value: next };
        }
        return cacheRef.current!.value;
    }, []);
    return useSyncExternalStore(subscribeCanvasStore, getSnapshot, getSnapshot);
}
