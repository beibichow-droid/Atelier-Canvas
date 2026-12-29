import {
    memo,
    type CSSProperties,
    type MouseEvent,
    type RefObject,
} from 'react';
import type { ArrangeAnchor, ArrangeMode } from '../../utils/canvasAlignment';
import { BOX_SELECT_MARQUEE_RECT_CLASS } from '../../utils/selectionFrameStyles';
import type { CanvasNode, NodeGroup, ViewState } from '../../types';
import { BoxSelectBoundsLayer } from './BoxSelectBoundsLayer';
import { CollectionFolderLayer } from './CollectionFolderLayer';
import { GroupBorderLayer } from './GroupBorderLayer';
import { GroupToolbarLayer } from './GroupToolbarLayer';

interface SelectionBoxState {
    startX: number;
    startY: number;
    endX: number;
    endY: number;
}

export interface CanvasSelectionOverlayLayerProps {
    nodes: CanvasNode[];
    nodesGeometryMap: ReadonlyMap<string, CanvasNode>;
    groups: NodeGroup[];
    selectedNodeIds: Set<string>;
    isSelecting: boolean;
    showBoxSelectBounds: boolean;
    showCollectionPopup: boolean;
    isDark: boolean;
    view: ViewState;
    batchConnectSourceIds: string[] | null;
    batchConnectionHandleHidden: boolean;
    groupConnectionBlocked: boolean;
    connectingGroupId: string | null;
    focusRippleNodeId: string | null;
    focusRippleNonce: number;
    collectedNodeIds: ReadonlySet<string>;
    isDownloading: boolean;
    canDemoSelected: boolean;
    onDragAreaMouseDown: (
        clientX: number,
        clientY: number,
        options?: { altKey?: boolean },
    ) => void;
    onStartBatchConnect: (
        sourceNodeIds: string[],
        anchor: { x: number; y: number },
        event: MouseEvent,
    ) => void;
    onCreateGroup: (nodeIds: string[]) => void;
    onStackCollapse: (
        nodeIds: string[],
        position?: { x: number; y: number },
    ) => void;
    onArrangeNodes: (mode: ArrangeMode, anchor: ArrangeAnchor) => void;
    onExpandCollection: (groupId: string) => void;
    onClearSelection: () => void;
    updateCollectionPosition: (groupId: string, x: number, y: number) => void;
    onCollectionDragFrame: (groupId: string, anchorX: number, anchorY: number) => void;
    onCollectionDragStart?: (groupId: string, anchorX: number, anchorY: number) => void;
    onCollectionDragEnd?: (groupId: string, anchorX?: number, anchorY?: number) => void;
    onDeleteStack?: (groupId: string) => void;
    onStartGroupConnect: (groupId: string, nodeIds: string[], event: MouseEvent) => void;
    onGroupSelect: (groupId: string | null) => void;
    onDownloadSelected: (nodeIds?: string[] | Set<string>) => void;
    onDemoSelected: (nodeIds?: string[]) => void;
    onSaveToMaterialLibrary: (nodeIds?: string[] | Set<string>) => void;
    onRunSelected?: (nodeIds: string[]) => void;
    onUpdateNode?: (id: string, updates: Partial<CanvasNode>) => void;
}

export interface CanvasGroupChromeLayerProps {
    groups: NodeGroup[];
    nodes: CanvasNode[];
    view: ViewState;
    selectedGroupId: string | null;
    isDark: boolean;
    isDownloading: boolean;
    connectingGroupId: string | null;
    groupConnectionBlocked: boolean;
    selectionBox: SelectionBoxState | null;
    selectionBoxDivRef: RefObject<HTMLDivElement>;
    isSelecting: boolean;
    onGroupSelect: (groupId: string | null) => void;
    onGroupResize: (
        groupId: string,
        bounds: { x: number; y: number; width: number; height: number },
    ) => void;
    onGroupNameChange: (groupId: string, name: string) => void;
    onGroupResizeStart: (groupId: string) => void;
    onGroupResizeEnd: () => void;
    onStartGroupConnect: (groupId: string, nodeIds: string[], event: MouseEvent) => void;
    onGroupColorChange: (groupId: string, color: string) => void;
    onGroupDelete: (groupId: string) => void;
    onGroupExecute: (groupId: string) => void;
    onArrangeGroup: (groupId: string, mode: ArrangeMode) => void;
    onDownloadGroup: (groupId: string) => void;
    onDemoGroup: (groupId: string) => void;
}

export function getCanvasFocusRippleGeometry(
    node: Pick<CanvasNode, 'x' | 'y' | 'width' | 'height'>,
): { left: number; top: number; size: number } {
    const width = node.width || 320;
    const height = node.height || 200;
    return {
        left: node.x + width / 2,
        top: node.y + height / 2,
        size: Math.max(140, Math.min(600, Math.max(width, height) * 1.35)),
    };
}

export function getCanvasSelectionMarqueeStyle(
    selectionBox: SelectionBoxState,
    isSelecting: boolean,
): CSSProperties | undefined {
    if (isSelecting) return undefined;
    return {
        left: Math.min(selectionBox.startX, selectionBox.endX),
        top: Math.min(selectionBox.startY, selectionBox.endY),
        width: Math.abs(selectionBox.endX - selectionBox.startX),
        height: Math.abs(selectionBox.endY - selectionBox.startY),
    };
}

function CanvasSelectionOverlayLayerComponent({
    nodes,
    nodesGeometryMap,
    groups,
    selectedNodeIds,
    isSelecting,
    showBoxSelectBounds,
    showCollectionPopup,
    isDark,
    view,
    batchConnectSourceIds,
    batchConnectionHandleHidden,
    groupConnectionBlocked,
    connectingGroupId,
    focusRippleNodeId,
    focusRippleNonce,
    collectedNodeIds,
    isDownloading,
    canDemoSelected,
    onDragAreaMouseDown,
    onStartBatchConnect,
    onCreateGroup,
    onStackCollapse,
    onArrangeNodes,
    onExpandCollection,
    onClearSelection,
    updateCollectionPosition,
    onCollectionDragFrame,
    onCollectionDragStart,
    onCollectionDragEnd,
    onDeleteStack,
    onStartGroupConnect,
    onGroupSelect,
    onDownloadSelected,
    onDemoSelected,
    onSaveToMaterialLibrary,
    onRunSelected,
    onUpdateNode,
}: CanvasSelectionOverlayLayerProps) {
    const focusNode = focusRippleNodeId && !collectedNodeIds.has(focusRippleNodeId)
        ? nodesGeometryMap.get(focusRippleNodeId)
        : null;
    const focusGeometry = focusNode ? getCanvasFocusRippleGeometry(focusNode) : null;

    return (
        <>
            <BoxSelectBoundsLayer
                nodes={nodes}
                selectedNodeIds={selectedNodeIds}
                isSelecting={isSelecting}
                visible={showBoxSelectBounds}
                isDark={isDark}
                onDragAreaMouseDown={onDragAreaMouseDown}
                batchConnectSourceIds={batchConnectSourceIds}
                hideBatchConnectPlus={batchConnectionHandleHidden}
                zoom={view.zoom}
                onStartBatchConnect={onStartBatchConnect}
            />

            {focusRippleNodeId && focusGeometry && (
                <div
                    key={`node-focus-ripple-${focusRippleNodeId}-${focusRippleNonce}`}
                    className="node-focus-ripple"
                    style={{
                        left: focusGeometry.left,
                        top: focusGeometry.top,
                        width: focusGeometry.size,
                        height: focusGeometry.size,
                        zIndex: 80,
                        transform: 'translate(-50%, -50%)',
                    }}
                />
            )}

            <CollectionFolderLayer
                view={view}
                nodes={nodes}
                groups={groups}
                selectedNodeIds={selectedNodeIds}
                isSelecting={isSelecting}
                showCollectionPopup={showCollectionPopup}
                onCreateGroup={onCreateGroup}
                onStackCollapse={onStackCollapse}
                onArrangeNodes={onArrangeNodes}
                onExpand={onExpandCollection}
                onClearSelection={onClearSelection}
                updateCollectionPosition={updateCollectionPosition}
                onCollectionDragFrame={onCollectionDragFrame}
                onCollectionDragStart={onCollectionDragStart}
                onCollectionDragEnd={onCollectionDragEnd}
                onDeleteStack={onDeleteStack}
                onStartGroupConnect={onStartGroupConnect}
                connectingGroupId={connectingGroupId}
                onGroupSelect={onGroupSelect}
                blockGroupConnect={groupConnectionBlocked}
                isDark={isDark}
                onDownloadSelected={onDownloadSelected}
                isDownloading={isDownloading}
                onDemoSelected={onDemoSelected}
                canDemoSelected={canDemoSelected}
                onSaveToMaterialLibrary={onSaveToMaterialLibrary}
                onRunSelected={onRunSelected}
                onUpdateNode={onUpdateNode}
            />
        </>
    );
}

function CanvasGroupChromeLayerComponent({
    groups,
    nodes,
    view,
    selectedGroupId,
    isDark,
    isDownloading,
    connectingGroupId,
    groupConnectionBlocked,
    selectionBox,
    selectionBoxDivRef,
    isSelecting,
    onGroupSelect,
    onGroupResize,
    onGroupNameChange,
    onGroupResizeStart,
    onGroupResizeEnd,
    onStartGroupConnect,
    onGroupColorChange,
    onGroupDelete,
    onGroupExecute,
    onArrangeGroup,
    onDownloadGroup,
    onDemoGroup,
}: CanvasGroupChromeLayerProps) {
    return (
        <>
            <GroupBorderLayer
                groups={groups}
                nodes={nodes}
                view={view}
                selectedGroupId={selectedGroupId}
                onGroupSelect={onGroupSelect}
                isDark={isDark}
                onGroupResize={onGroupResize}
                onGroupNameChange={onGroupNameChange}
                onGroupResizeStart={onGroupResizeStart}
                onGroupResizeEnd={onGroupResizeEnd}
                onStartGroupConnect={onStartGroupConnect}
                connectingGroupId={connectingGroupId}
                blockGroupConnect={groupConnectionBlocked}
            />

            <GroupToolbarLayer
                key={`group-toolbar-${isDark ? 'dark' : 'light'}`}
                groups={groups}
                nodes={nodes}
                view={view}
                selectedGroupId={selectedGroupId}
                onGroupNameChange={onGroupNameChange}
                onGroupColorChange={onGroupColorChange}
                onGroupDelete={onGroupDelete}
                onGroupExecute={onGroupExecute}
                onArrangeGroup={onArrangeGroup}
                onDownloadGroup={onDownloadGroup}
                onDemoGroup={onDemoGroup}
                isDark={isDark}
                isDownloading={isDownloading}
            />

            {selectionBox && (
                <div
                    ref={selectionBoxDivRef}
                    className={`absolute pointer-events-none z-[4] ${BOX_SELECT_MARQUEE_RECT_CLASS}`}
                    data-box-select-marquee
                    style={getCanvasSelectionMarqueeStyle(selectionBox, isSelecting)}
                />
            )}
        </>
    );
}

export const CanvasSelectionOverlayLayer = memo(CanvasSelectionOverlayLayerComponent);
export const CanvasGroupChromeLayer = memo(CanvasGroupChromeLayerComponent);
