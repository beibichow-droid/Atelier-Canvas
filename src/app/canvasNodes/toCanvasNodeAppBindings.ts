import type { CanvasNodeViewportStatesInput } from '../../components/Canvas/useCanvasNodeViewportStates';
import type { useScriptParse } from '../../hooks/useScriptParse';
import type { useShotBreakdown } from '../../hooks/useShotBreakdown';
import type { useStoryboard } from '../../hooks/useStoryboard';
import type { useVideoAnalysis } from '../../hooks/useVideoAnalysis';
import type { CanvasNodeDocumentPort } from '../nodeServices/canvasNodeDocumentProjection';
import { bindCanvasNodeRendererContentServices } from './toCanvasNodeContentBindings';
import {
    resolveCanvasNodeLayerCamera,
    toCanvasNodeLayerPromptLibrary,
    toCanvasNodeLayerSession,
    toCanvasNodeLayerViewport,
} from './toCanvasNodeLayerBindings';
import { toCanvasNodeRendererHost } from './toCanvasNodeRendererHost';

type ContentBind = Parameters<typeof bindCanvasNodeRendererContentServices>[0];
type HostBind = Parameters<typeof toCanvasNodeRendererHost>[0];
type InteractionBind = ContentBind['interaction'];
type PresentationBind = ContentBind['presentation'];

/** App 名 → 内容 binder 输入。别名与三分镜分析合并停在这里，不进 Context。 */
export function toCanvasNodeAppContent(p: {
    document: ContentBind['document'];
    connections: ContentBind['connections'];
    generation: ContentBind['generation'];
    storyboard: {
        videoAnalysis: ReturnType<typeof useVideoAnalysis>;
        shotBreakdown: ReturnType<typeof useShotBreakdown>;
        scriptParse: ReturnType<typeof useScriptParse>;
        storyboard: ReturnType<typeof useStoryboard>;
        generateChartBatch: ContentBind['storyboard']['chart']['generateChartBatch'];
        chartArtStyles: ContentBind['storyboard']['chart']['chartArtStyles'];
    };
    libraries: ContentBind['libraries'];
    media: ContentBind['media'];
    presentation: Omit<PresentationBind, 'view' | 'canvasPortalRef'> & {
        effectiveView: PresentationBind['view'];
        canvasContentRef: PresentationBind['canvasPortalRef'];
    };
    interaction: InteractionBind['connection'] &
        InteractionBind['selection'] &
        Omit<
            InteractionBind['pick'],
            'compactRefCanvasPickTargetId' | 'storyboardCanvasPickTarget' | 'startStoryboardCanvasPick'
        > &
        Pick<InteractionBind, 'setMousePos' | 'focusEditPromptOpenSnap'> & {
            compactRefCanvasPickTargetGenNodeId: InteractionBind['pick']['compactRefCanvasPickTargetId'];
            storyboardShotCanvasPick: InteractionBind['pick']['storyboardCanvasPickTarget'];
            startStoryboardShotCanvasPick: InteractionBind['pick']['startStoryboardCanvasPick'];
            registerGenInlineDirectorUi: InteractionBind['onGenInlineDirectorUiChange'];
            registerGenPromptPanelUi: InteractionBind['onGenPromptPanelUiChange'];
            setDoodleDrawingNodeId: InteractionBind['onDoodleDrawingChange'];
        };
}): ContentBind {
    const { presentation: ui, interaction: gesture, storyboard } = p;
    return {
        document: p.document,
        connections: p.connections,
        generation: p.generation,
        storyboard: {
            analysis: {
                ...storyboard.videoAnalysis,
                ...storyboard.shotBreakdown,
                ...storyboard.scriptParse,
            },
            storyboard: storyboard.storyboard,
            chart: {
                generateChartBatch: storyboard.generateChartBatch,
                chartArtStyles: storyboard.chartArtStyles,
            },
        },
        libraries: p.libraries,
        media: p.media,
        presentation: {
            isDark: ui.isDark,
            view: ui.effectiveView,
            enableGenerationNodeAnimation: ui.enableGenerationNodeAnimation,
            hideAllInputImagePreviews: ui.hideAllInputImagePreviews,
            canvasRef: ui.canvasRef,
            canvasPortalRef: ui.canvasContentRef,
            setIsCanvasFullscreen: ui.setIsCanvasFullscreen,
            notifyCanvas: ui.notifyCanvas,
        },
        interaction: {
            connection: {
                connectingSource: gesture.connectingSource,
                connectingTarget: gesture.connectingTarget,
                connectingInputType: gesture.connectingInputType,
                setConnectingSource: gesture.setConnectingSource,
                setConnectingTarget: gesture.setConnectingTarget,
                setConnectingInputType: gesture.setConnectingInputType,
            },
            selection: {
                selectedNodeId: gesture.selectedNodeId,
                selectedNodeIds: gesture.selectedNodeIds,
                setSelectedNodeId: gesture.setSelectedNodeId,
                setSelectedNodeIds: gesture.setSelectedNodeIds,
            },
            setMousePos: gesture.setMousePos,
            pick: {
                startCompactRefCanvasPick: gesture.startCompactRefCanvasPick,
                compactRefCanvasPickTargetId: gesture.compactRefCanvasPickTargetGenNodeId,
                dismissCompactRefCanvasPick: gesture.dismissCompactRefCanvasPick,
                compactCanvasPickResumeSnap: gesture.compactCanvasPickResumeSnap,
                storyboardCanvasPickTarget: gesture.storyboardShotCanvasPick,
                startStoryboardCanvasPick: gesture.startStoryboardShotCanvasPick,
            },
            focusEditPromptOpenSnap: gesture.focusEditPromptOpenSnap,
            onGenInlineDirectorUiChange: gesture.registerGenInlineDirectorUi,
            onGenPromptPanelUiChange: gesture.registerGenPromptPanelUi,
            onDoodleDrawingChange: gesture.setDoodleDrawingNodeId,
        },
    };
}

/** App 名 → 外壳 binder 输入。拨盘/焦点编辑整袋传入，不拆成 runtime 字段。 */
export function toCanvasNodeAppHost(p: {
    callbacks: HostBind['callbacks'];
    pick: HostBind['pick'];
    canvasConnectionDial: HostBind['focusDial']['dial'];
    canvasFocusEdit: HostBind['focusDial']['focusEdit'];
    shell: HostBind['shell'];
    session: HostBind['session'];
}): HostBind {
    return {
        callbacks: p.callbacks,
        pick: p.pick,
        focusDial: {
            dial: p.canvasConnectionDial,
            focusEdit: p.canvasFocusEdit,
        },
        shell: p.shell,
        session: p.session,
    };
}

/** App 名 → 图层装配。裁切相机必须来自 layerCamera，不能误接 live effectiveView。 */
export function toCanvasNodeAppLayer(p: {
    renderedNodes: CanvasNodeViewportStatesInput['nodes'];
    layerCamera: ReturnType<typeof resolveCanvasNodeLayerCamera>;
    canvasInnerViewport: { width: number; height: number };
    denseMediaOverviewActive: CanvasNodeViewportStatesInput['denseOverviewActive'];
    dragNodeId: CanvasNodeViewportStatesInput['dragNodeId'];
    resizingNodeId: CanvasNodeViewportStatesInput['resizingNodeId'];
    selectedNodeId: CanvasNodeViewportStatesInput['selectedNodeId'];
    selectedNodeIds: CanvasNodeViewportStatesInput['selectedNodeIds'];
    isDragging: CanvasNodeViewportStatesInput['isDragging'];
    selectionBoundsDragging: CanvasNodeViewportStatesInput['selectionBoundsDragging'];
    nodeQualityMap: Parameters<typeof toCanvasNodeLayerViewport>[0]['nodeQualityMap'];
    visibleNodeIds: Parameters<typeof toCanvasNodeLayerViewport>[0]['visibleNodeIds'];
    nodeDocument: CanvasNodeDocumentPort;
    promptLibrary: Parameters<typeof toCanvasNodeLayerPromptLibrary>[0];
    session: Parameters<typeof toCanvasNodeLayerSession>[0];
}) {
    return {
        viewport: {
            nodes: p.renderedNodes,
            view: p.layerCamera.view,
            viewportWidth: p.canvasInnerViewport.width,
            viewportHeight: p.canvasInnerViewport.height,
            useExpandedMediaBuffer: p.layerCamera.useExpandedMediaBuffer,
            denseOverviewActive: p.denseMediaOverviewActive,
            dragNodeId: p.dragNodeId,
            resizingNodeId: p.resizingNodeId,
            selectedNodeId: p.selectedNodeId,
            selectedNodeIds: p.selectedNodeIds,
            isDragging: p.isDragging,
            selectionBoundsDragging: p.selectionBoundsDragging,
        },
        nodeQualityMap: p.nodeQualityMap,
        visibleNodeIds: p.visibleNodeIds,
        nodeDocument: p.nodeDocument,
        promptLibrary: p.promptLibrary,
        session: p.session,
    };
}
