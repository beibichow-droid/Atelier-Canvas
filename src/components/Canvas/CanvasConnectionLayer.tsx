import {
    memo,
    useLayoutEffect,
    useMemo,
    type RefObject,
} from 'react';
import type { CollectionEndpoints } from '../../hooks/useEdgeSystem';
import type { CanvasNode, Connection, NodeGroup, ViewState } from '../../types';
import type { ConnectionRenderTier } from '../../utils/connectionDensitySimplify';
import { getGroupOutputConnectAnchor } from '../../utils/groupHelpers';
import { SNAP_GUIDE_LINE } from '../../utils/snapToGrid';
import { ConnectingLinePreview, ConnectionsLayer } from './ConnectionsLayerDirect';
import { StaticConnectionsCanvas } from './StaticConnectionsCanvas';
import type { GenerationConnectionFlowMode } from '../../utils/generationConnectionFlowMode';
import { CONNECTION_FLOW_DEFAULTS, CONNECTION_FLOW_MAX_ACTIVE, normalizeConnectionFlowSettings, type ConnectionFlowSettings } from '../../utils/connectionFlowAppearance';
import { resolveConnectionLineColor } from '../../utils/connectionLineColor';
import { isCanvasConnectionSelectionChromeHidden } from '../../utils/immediateCanvasNodeSelection';
import { useCanvasStore } from '../../utils/canvasStore';

export interface CanvasAlignmentGuide {
    x1: number;
    y1: number;
    x2: number;
    y2: number;
    orientation?: 'horizontal' | 'vertical';
    label?: string;
    labelX?: number;
    labelY?: number;
    hideLine?: boolean;
}

export interface CanvasConnectionLayerProps {
    hideConnections: boolean;
    showAllConnections: boolean;
    staticConnections: Connection[];
    canvasVisualConnections: Connection[];
    visibleConnections: Connection[];
    nodes: CanvasNode[];
    nodesGeometryMap: ReadonlyMap<string, CanvasNode>;
    groups: NodeGroup[];
    view: ViewState;
    viewportWidth: number;
    viewportHeight: number;
    isDark: boolean;
    isPanning: boolean;
    isDenseGraph: boolean;
    selectedNodeId: string | null;
    selectedNodeIds: Set<string>;
    selectedConnectionId: string | null;
    connectionLineStrokeWidth: number;
    connectionLineOpacityPercent: number;
    connectionLineColor?: string;
    connectionHitWidth?: number;
    collectionEndpoints: CollectionEndpoints;
    intraGroupConnectionIds: ReadonlySet<string>;
    forceStraightConnectionIds: ReadonlySet<string>;
    highlightConnectionIds: ReadonlySet<string>;
    staticConnectionIds: ReadonlySet<string>;
    connectionLayoutSignature: string;
    connectionRenderTierById: Map<string, ConnectionRenderTier>;
    enableGenerationConnectionFlow: boolean;
    generationConnectionFlowMode?: GenerationConnectionFlowMode;
    connectionFlowSettings?: Readonly<ConnectionFlowSettings>;
    flowConnectionIds?: ReadonlySet<string>;
    /** 省略时由 AlignmentGuidesOverlay 直接订阅 canvasStore（拖动热路径不经 App） */
    alignmentGuides?: CanvasAlignmentGuide[];
    connectingSource: string | null;
    connectingTarget: string | null;
    connectingGroupOutputId: string | null;
    multiConnectingSourceIds: string[] | null;
    multiConnectingTargetIds: string[] | null;
    svgContainerRef: RefObject<SVGSVGElement>;
    connectingLineRef: RefObject<SVGGElement>;
    connectingLineReverseRef: RefObject<SVGGElement>;
    onSelectConnection: (connectionId: string | null) => void;
    onDeleteConnection: (connectionId: string) => void;
}

export function getConnectionPreviewAnchor(
    node: Pick<CanvasNode, 'x' | 'y' | 'width' | 'height'>,
    direction: 'output' | 'input',
): { x: number; y: number } {
    return {
        x: direction === 'output' ? node.x + node.width : node.x,
        y: node.y + node.height / 2,
    };
}

export function dedupeConnectionPreviewNodeIds(ids: readonly string[]): string[] {
    return [...new Set(ids)];
}

// StaticConnectionsCanvas is internally effect-driven but is not exported memoized.
// Keep it asleep when unrelated App state changes while its geometry inputs are stable.
const MemoizedStaticConnectionsCanvas = memo(StaticConnectionsCanvas);

/**
 * Owns every connection visual that shares the canvas-world coordinate system.
 * DOM order and data attributes are intentionally kept compatible with the
 * direct-DOM edge updater used by pan, zoom, node drag and batch connection.
 */
function CanvasConnectionLayerComponent({
    hideConnections,
    showAllConnections,
    staticConnections,
    canvasVisualConnections,
    visibleConnections,
    nodes,
    nodesGeometryMap,
    groups,
    view,
    viewportWidth,
    viewportHeight,
    isDark,
    isPanning,
    isDenseGraph,
    selectedNodeId,
    selectedNodeIds,
    selectedConnectionId,
    connectionLineStrokeWidth,
    connectionLineOpacityPercent,
    connectionLineColor,
    connectionHitWidth,
    collectionEndpoints,
    intraGroupConnectionIds,
    forceStraightConnectionIds,
    highlightConnectionIds,
    staticConnectionIds,
    connectionLayoutSignature,
    connectionRenderTierById,
    enableGenerationConnectionFlow,
    generationConnectionFlowMode = 'default',
    connectionFlowSettings,
    alignmentGuides,
    connectingSource,
    connectingTarget,
    connectingGroupOutputId,
    multiConnectingSourceIds,
    multiConnectingTargetIds,
    svgContainerRef,
    connectingLineRef,
    connectingLineReverseRef,
    onSelectConnection,
    onDeleteConnection,
}: CanvasConnectionLayerProps) {
    useLayoutEffect(() => {
        if (!isCanvasConnectionSelectionChromeHidden()) {
            document.getElementById('canvas-bg')?.removeAttribute('data-connection-selection-hidden');
        }
    });
    const showConnectionLines = !hideConnections || visibleConnections.length > 0;
    const geometryNodes = useMemo(
        () => Array.from(nodesGeometryMap.values()),
        [nodesGeometryMap],
    );
    const uniqueMultiSourceIds = useMemo(
        () => dedupeConnectionPreviewNodeIds(multiConnectingSourceIds ?? []),
        [multiConnectingSourceIds],
    );
    const uniqueMultiTargetIds = useMemo(
        () => dedupeConnectionPreviewNodeIds(multiConnectingTargetIds ?? []),
        [multiConnectingTargetIds],
    );
    const svgFlowOn = enableGenerationConnectionFlow && generationConnectionFlowMode !== 'off';
    const flowSettings = useMemo(() => generationConnectionFlowMode === 'custom'
        ? normalizeConnectionFlowSettings(connectionFlowSettings) : CONNECTION_FLOW_DEFAULTS,
    [generationConnectionFlowMode, connectionFlowSettings]);
    // 旧版默认白/黑色也跟随流光；用户另选的连线颜色继续生效。
    const useFlowBase = svgFlowOn && (!connectionLineColor || connectionLineColor === resolveConnectionLineColor(isDark));
    const baseLineColor = useFlowBase ? flowSettings.startColor : connectionLineColor;

    return (
        <>
            {!hideConnections && (
                <MemoizedStaticConnectionsCanvas
                    connections={staticConnections}
                    allConnections={canvasVisualConnections}
                    skipFocusReveal={showAllConnections}
                    nodesGeometryMap={nodesGeometryMap}
                    view={view}
                    viewportWidth={viewportWidth}
                    viewportHeight={viewportHeight}
                    isDark={isDark}
                    connectionLineStrokeWidth={connectionLineStrokeWidth}
                    connectionLineOpacityPercent={connectionLineOpacityPercent}
                    connectionLineColor={baseLineColor}
                    connectionLineEndColor={useFlowBase ? flowSettings.endColor : undefined}
                    connectionHitWidth={connectionHitWidth}
                    collectionEndpoints={collectionEndpoints}
                    intraGroupConnectionIds={intraGroupConnectionIds}
                    forceStraightConnectionIds={forceStraightConnectionIds}
                    highlightConnectionIds={highlightConnectionIds}
                    onSelectConnection={onSelectConnection}
                    onDeleteConnection={onDeleteConnection}
                />
            )}

            <svg
                ref={svgContainerRef}
                data-canvas-connections-layer="true"
                className="absolute inset-0 overflow-visible"
                style={{ zIndex: 5, pointerEvents: 'none' }}
            >
                {showConnectionLines && (
                    <ConnectionsLayer
                        connections={visibleConnections}
                        nodes={nodes}
                        view={view}
                        viewportWidth={viewportWidth}
                        viewportHeight={viewportHeight}
                        selectedNodeId={selectedNodeId}
                        selectedNodeIds={selectedNodeIds}
                        selectedConnectionId={selectedConnectionId}
                        onSelectConnection={onSelectConnection}
                        isDark={isDark}
                        isPanning={isPanning}
                        onDeleteConnection={onDeleteConnection}
                        collectionEndpoints={collectionEndpoints}
                        intraGroupConnectionIds={intraGroupConnectionIds}
                        enableGenerationConnectionFlow={svgFlowOn}
                        generationConnectionFlowMode={generationConnectionFlowMode}
                        connectionFlowSettings={flowSettings}
                        connectionLineStrokeWidth={connectionLineStrokeWidth}
                        connectionLineOpacityPercent={connectionLineOpacityPercent}
                        connectionLineColor={baseLineColor}
                        connectionHitWidth={connectionHitWidth}
                        connectionLayoutSignature={connectionLayoutSignature}
                        connectionRenderTierById={connectionRenderTierById}
                        isDenseMode={isDenseGraph}
                        staticConnectionIds={staticConnectionIds}
                        forceStraightConnectionIds={forceStraightConnectionIds}
                        skipConnectionMountFade={showAllConnections || hideConnections}
                    />
                )}

                {alignmentGuides
                    ? <AlignmentGuideMarks guides={alignmentGuides} zoom={view.zoom} />
                    : <AlignmentGuidesOverlay zoom={view.zoom} />}

                {connectingSource && (() => {
                    const node = nodesGeometryMap.get(connectingSource);
                    if (!node) return null;
                    const anchor = getConnectionPreviewAnchor(node, 'output');
                    return (
                        <ConnectingLinePreview
                            key={`wire-out-${connectingSource}`}
                            groupRef={connectingLineRef}
                            enableConnectionFlow={svgFlowOn}
                            connectionFlowSettings={flowSettings}
                            fromX={anchor.x}
                            fromY={anchor.y}
                            isDark={isDark}
                            zoom={view.zoom}
                            strokeWidth={connectionLineStrokeWidth}
                            opacityPercent={connectionLineOpacityPercent}
                        />
                    );
                })()}

                {connectingTarget && (() => {
                    const node = nodesGeometryMap.get(connectingTarget);
                    if (!node) return null;
                    const anchor = getConnectionPreviewAnchor(node, 'input');
                    return (
                        <ConnectingLinePreview
                            key={`wire-in-${connectingTarget}`}
                            groupRef={connectingLineReverseRef}
                            enableConnectionFlow={svgFlowOn}
                            connectionFlowSettings={flowSettings}
                            fromX={anchor.x}
                            fromY={anchor.y}
                            isDark={isDark}
                            isReverse
                            zoom={view.zoom}
                            strokeWidth={connectionLineStrokeWidth}
                            opacityPercent={connectionLineOpacityPercent}
                        />
                    );
                })()}

                {connectingGroupOutputId && multiConnectingSourceIds ? (() => {
                    const group = groups.find((candidate) => candidate.id === connectingGroupOutputId);
                    if (!group) return null;
                    const anchor = getGroupOutputConnectAnchor(group, geometryNodes);
                    return (
                        <ConnectingLinePreview
                            key={`wire-group-out-${connectingGroupOutputId}`}
                            groupRef={connectingLineRef}
                            enableConnectionFlow={svgFlowOn}
                            connectionFlowSettings={flowSettings}
                            fromX={anchor.x}
                            fromY={anchor.y}
                            isDark={isDark}
                            zoom={view.zoom}
                            strokeWidth={connectionLineStrokeWidth}
                            opacityPercent={connectionLineOpacityPercent}
                        />
                    );
                })() : (
                    uniqueMultiSourceIds.length > 0 ? (
                        <g key="wire-multi-out-layer" data-wire-preview-layer="multi-out">
                            {uniqueMultiSourceIds.map((sourceId, index) => {
                                const node = nodesGeometryMap.get(sourceId);
                                if (!node) return null;
                                const anchor = getConnectionPreviewAnchor(node, 'output');
                                return (
                                    <ConnectingLinePreview
                                        key={`wire-multi-out-${sourceId}-${index}`}
                                        lineId={sourceId}
                                        enableConnectionFlow={svgFlowOn && index < CONNECTION_FLOW_MAX_ACTIVE}
                                        connectionFlowSettings={flowSettings}
                                        fromX={anchor.x}
                                        fromY={anchor.y}
                                        isDark={isDark}
                                        zoom={view.zoom}
                                        strokeWidth={connectionLineStrokeWidth}
                                        opacityPercent={connectionLineOpacityPercent}
                                    />
                                );
                            })}
                        </g>
                    ) : null
                )}

                {uniqueMultiTargetIds.length > 0 ? (
                    <g key="wire-multi-in-layer" data-wire-preview-layer="multi-in">
                        {uniqueMultiTargetIds.map((targetId, index) => {
                            const node = nodesGeometryMap.get(targetId);
                            if (!node) return null;
                            const anchor = getConnectionPreviewAnchor(node, 'input');
                            return (
                                <ConnectingLinePreview
                                    key={`wire-multi-in-${targetId}-${index}`}
                                    lineId={targetId}
                                    enableConnectionFlow={svgFlowOn && index < CONNECTION_FLOW_MAX_ACTIVE}
                                    connectionFlowSettings={flowSettings}
                                    fromX={anchor.x}
                                    fromY={anchor.y}
                                    isDark={isDark}
                                    zoom={view.zoom}
                                    strokeWidth={connectionLineStrokeWidth}
                                    opacityPercent={connectionLineOpacityPercent}
                                />
                            );
                        })}
                    </g>
                ) : null}
            </svg>
        </>
    );
}

export const CanvasConnectionLayer = memo(CanvasConnectionLayerComponent);

function AlignmentGuidesOverlay({ zoom }: { zoom: number }) {
    const guides = useCanvasStore((s) => s.alignmentGuides);
    return <AlignmentGuideMarks guides={guides} zoom={zoom} />;
}

function AlignmentGuideMarks({ guides, zoom }: { guides: CanvasAlignmentGuide[]; zoom: number }) {
    if (guides.length === 0) return null;
    return (
        <>
            {guides.map((guide, index) => {
                const z = Math.max(zoom, 0.01);
                const font = 11 / z;
                const dot = 3 / z;
                const labelX = guide.labelX ?? (guide.x1 + guide.x2) / 2;
                const labelY = guide.labelY ?? (guide.y1 + guide.y2) / 2;
                const labelDy = guide.hideLine
                    ? -14 / z
                    : guide.orientation === 'vertical'
                      ? 0
                      : -8 / z;
                const labelDx = !guide.hideLine && guide.orientation === 'vertical' ? 8 / z : 0;
                return (
                    <g key={index} pointerEvents="none">
                        {!guide.hideLine && (
                            <>
                                <line
                                    x1={guide.x1}
                                    y1={guide.y1}
                                    x2={guide.x2}
                                    y2={guide.y2}
                                    stroke={SNAP_GUIDE_LINE}
                                    strokeWidth={1}
                                    vectorEffect="non-scaling-stroke"
                                    opacity={0.95}
                                />
                                <circle
                                    cx={guide.x1}
                                    cy={guide.y1}
                                    r={dot}
                                    fill={SNAP_GUIDE_LINE}
                                    opacity={0.95}
                                />
                                <circle
                                    cx={guide.x2}
                                    cy={guide.y2}
                                    r={dot}
                                    fill={SNAP_GUIDE_LINE}
                                    opacity={0.95}
                                />
                            </>
                        )}
                        {guide.label && (
                            <text
                                x={labelX + labelDx}
                                y={labelY + labelDy}
                                fill="#f3f4f6"
                                stroke="#111111"
                                strokeWidth={3 / z}
                                paintOrder="stroke"
                                fontSize={font}
                                fontFamily="system-ui, sans-serif"
                                fontWeight={500}
                                textAnchor="middle"
                                dominantBaseline="middle"
                            >
                                {guide.label}
                            </text>
                        )}
                    </g>
                );
            })}
        </>
    );
}
