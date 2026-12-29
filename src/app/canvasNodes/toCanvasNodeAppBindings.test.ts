import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, it, vi } from 'vitest';
import { toCanvasNodeAppContent, toCanvasNodeAppHost, toCanvasNodeAppLayer } from './toCanvasNodeAppBindings';

it('把 App 名映射到内容 binder，三分镜分析合并且回调身份不变', () => {
    const generateId = vi.fn();
    const startCompactRefCanvasPick = vi.fn();
    const startStoryboardShotCanvasPick = vi.fn();
    const registerGenInlineDirectorUi = vi.fn();
    const registerGenPromptPanelUi = vi.fn();
    const setDoodleDrawingNodeId = vi.fn();
    const handleGeneratePrompts = vi.fn();
    const handleShotBreakdown = vi.fn();
    const handleScriptParse = vi.fn();
    const importShotsFromAnalysis = vi.fn();
    const generateChartBatch = vi.fn();
    const effectiveView = { x: 3, y: 4, zoom: 1.2 };
    const canvasContentRef = { current: null };
    const connections = { getConnectedInputImages: vi.fn() };
    const resumeSnap = { genNodeId: 'g1', t: 2 };
    const storyboardShotCanvasPick = { boardNodeId: 'b', shotId: 's', pickKind: 'ref' as const };
    const content = toCanvasNodeAppContent({
        document: {
            generationDocument: { lease: vi.fn() } as never,
            nodes: [],
            connections: [],
            dataVersion: 1,
            updateNode: vi.fn(),
            setNodes: vi.fn(),
            setConnections: vi.fn(),
            setHistory: vi.fn(),
            generateId,
            deleteNode: vi.fn(),
        },
        connections: connections as never,
        generation: { chatApiConfigs: [], generate: vi.fn() } as never,
        storyboard: {
            videoAnalysis: { handleGeneratePrompts, extraVideo: 1 } as never,
            shotBreakdown: { handleShotBreakdown, extraShot: 2 } as never,
            scriptParse: { handleScriptParse, extraParse: 3 } as never,
            storyboard: { importShotsFromAnalysis } as never,
            generateChartBatch,
            chartArtStyles: ['ink'] as never,
        },
        libraries: { rh: { onSaveToRhLibrary: vi.fn() }, prompt: { promptLibrary: [] } } as never,
        media: { setLightboxOpen: vi.fn() } as never,
        presentation: {
            isDark: true,
            effectiveView,
            enableGenerationNodeAnimation: false,
            hideAllInputImagePreviews: false,
            canvasRef: { current: null },
            canvasContentRef,
            setIsCanvasFullscreen: vi.fn(),
            notifyCanvas: vi.fn(),
        },
        interaction: {
            connectingSource: 'src',
            connectingTarget: 'dst',
            connectingInputType: 'oref',
            setConnectingSource: vi.fn(),
            setConnectingTarget: vi.fn(),
            setConnectingInputType: vi.fn(),
            selectedNodeId: 'n1',
            selectedNodeIds: new Set(['n1']),
            setSelectedNodeId: vi.fn(),
            setSelectedNodeIds: vi.fn(),
            setMousePos: vi.fn(),
            startCompactRefCanvasPick,
            compactRefCanvasPickTargetGenNodeId: 'g1',
            dismissCompactRefCanvasPick: vi.fn(),
            compactCanvasPickResumeSnap: resumeSnap,
            storyboardShotCanvasPick,
            startStoryboardShotCanvasPick,
            focusEditPromptOpenSnap: null,
            registerGenInlineDirectorUi,
            registerGenPromptPanelUi,
            setDoodleDrawingNodeId,
        },
    });
    expect(content.presentation.view).toBe(effectiveView);
    expect(content.presentation.canvasPortalRef).toBe(canvasContentRef);
    expect(content.connections).toBe(connections);
    expect(content.storyboard.analysis.handleGeneratePrompts).toBe(handleGeneratePrompts);
    expect(content.storyboard.analysis.handleShotBreakdown).toBe(handleShotBreakdown);
    expect(content.storyboard.analysis.handleScriptParse).toBe(handleScriptParse);
    expect(content.storyboard.storyboard.importShotsFromAnalysis).toBe(importShotsFromAnalysis);
    expect(content.storyboard.chart.generateChartBatch).toBe(generateChartBatch);
    expect(content.interaction.pick.compactRefCanvasPickTargetId).toBe('g1');
    expect(content.interaction.pick.storyboardCanvasPickTarget).toBe(storyboardShotCanvasPick);
    expect(content.interaction.pick.startStoryboardCanvasPick).toBe(startStoryboardShotCanvasPick);
    expect(content.interaction.onGenInlineDirectorUiChange).toBe(registerGenInlineDirectorUi);
    expect(content.interaction.onGenPromptPanelUiChange).toBe(registerGenPromptPanelUi);
    expect(content.interaction.onDoodleDrawingChange).toBe(setDoodleDrawingNodeId);
    expect('effectiveView' in content.presentation).toBe(false);
    expect('canvasContentRef' in content.presentation).toBe(false);
});

it('外壳把拨盘/焦点编辑整袋交给 host binder，不拆 runtime 字段', () => {
    const getNodeCallbacks = vi.fn();
    const canvasConnectionDial = {
        connectionDial: null,
        handleShowConnectionDial: vi.fn(),
        handleHideConnectionDial: vi.fn(),
        handleConnectionDialSelect: vi.fn(),
    };
    const canvasFocusEdit = {
        state: { targetId: 'g1', activeSourceId: null, analyzingId: null, analyses: {} },
        toggle: vi.fn(),
        selectSource: vi.fn(),
        openTargetPrompt: vi.fn(),
        pointPick: vi.fn(),
        changeLevel: vi.fn(),
        remove: vi.fn(),
    };
    const host = toCanvasNodeAppHost({
        callbacks: {
            getNodeCallbacks,
            nodeDirtyVersionMap: new Map(),
            updateNodeSettings: vi.fn(),
        },
        pick: {
            compactRefCanvasPickTargetNode: null,
            compactRefPickInputType: 'sref',
            clipboardPromptReplaceTip: null,
            finalizeCompactRefCanvasPick: vi.fn(),
            finalizeStoryboardShotCanvasPick: vi.fn(),
            dismissStoryboardShotCanvasPick: vi.fn(),
        },
        canvasConnectionDial,
        canvasFocusEdit,
        shell: {
            marquee: { isSelecting: false, selectionBox: null, isSelectingLive: true },
            showBoxSelectBounds: false,
            cropSelectModeNodeId: null,
            markerModeNodeId: null,
            doodleDrawingNodeId: null,
            canvasDoodleBrushOrEraserPassthrough: false,
            isCanvasPanningActive: false,
            localCacheMode: false,
            isDragging: false,
            dragNodeId: null,
        },
        session: {
            canvasProjectBootActive: false,
            jsSuspendLevel: 'none',
            nodeRenderStage: 'high-inview',
            multiConnectingSourceIds: null,
            multiConnectingTargetIds: null,
            showNodeDeleteButton: true,
            showCanvasGenerationTimer: false,
            enableConnectWireTilt: false,
            enableConnectWireMarquee: false,
        },
    });
    expect(host.focusDial.dial).toBe(canvasConnectionDial);
    expect(host.focusDial.focusEdit).toBe(canvasFocusEdit);
    expect(host.callbacks.getNodeCallbacks).toBe(getNodeCallbacks);
    expect(host.shell.marquee.isSelectingLive).toBe(true);
    expect(host.pick.compactRefPickInputType).toBe('sref');
    expect('connectionDial' in host).toBe(false);
    expect('toggleFocusEdit' in host).toBe(false);
});

it('图层装配用 layerCamera 做裁切，不把 live view 接到 viewport', () => {
    const frozen = { x: 1, y: 2, zoom: 0.4 };
    const live = { x: 9, y: 8, zoom: 2 };
    const renderedNodes = [{ id: 'n1' }];
    const nodeDocument = { subscribeNode: () => () => undefined };
    const nodeQualityMap = new Map();
    const visibleNodeIds = new Set(['n1']);
    const selectedNodeIds = new Set(['n1']);
    const promptLibrary = { promptLibrary: [], promptLibraryCollapsed: false, promptLibraryForm: { name: '', prompt: '' } };
    const session = {
        nodeDirtyVersionMap: new Map(),
        selectedNodeId: 'n1',
        selectedNodeIds,
        connectionDial: null,
        clipboardPromptReplaceTip: null,
        focusEditAnalysesByNodeId: {},
    };
    const layer = toCanvasNodeAppLayer({
        renderedNodes: renderedNodes as never,
        layerCamera: { view: frozen, useExpandedMediaBuffer: true },
        canvasInnerViewport: { width: 1200, height: 800 },
        denseMediaOverviewActive: true,
        dragNodeId: 'n1',
        resizingNodeId: null,
        selectedNodeId: 'n1',
        selectedNodeIds,
        isDragging: true,
        selectionBoundsDragging: false,
        nodeQualityMap: nodeQualityMap as never,
        visibleNodeIds,
        nodeDocument: nodeDocument as never,
        promptLibrary,
        session,
    });
    expect(layer.viewport.view).toBe(frozen);
    expect(layer.viewport.view).not.toBe(live);
    expect(layer.viewport.nodes).toBe(renderedNodes);
    expect(layer.viewport.viewportWidth).toBe(1200);
    expect(layer.viewport.useExpandedMediaBuffer).toBe(true);
    expect(layer.viewport.denseOverviewActive).toBe(true);
    expect(layer.nodeDocument).toBe(nodeDocument);
    expect(layer.promptLibrary).toBe(promptLibrary);
    expect(layer.session).toBe(session);
    expect('effectiveView' in layer.viewport).toBe(false);
});

it('App 装配适配不进 Context、不引用 App 根', () => {
    const source = readFileSync(resolve(__dirname, './toCanvasNodeAppBindings.ts'), 'utf8');
    const app = readFileSync(resolve(__dirname, '../../App.tsx'), 'utf8');
    expect(app).toContain('toCanvasNodeAppContent');
    expect(app).toContain('toCanvasNodeAppHost');
    expect(app).toContain('toCanvasNodeAppLayer');
    expect(source).toContain('view: p.layerCamera.view');
    expect(source).not.toContain('createContext');
    expect(source).not.toContain("from '../../App'");
    expect(source).not.toContain('useCanvasNodeRuntimeAssembly');
});
