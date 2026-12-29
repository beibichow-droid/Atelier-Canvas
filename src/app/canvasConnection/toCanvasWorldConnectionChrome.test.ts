import { expect, it, vi } from 'vitest';
import { toCanvasWorldConnectionChrome, toCanvasWorldConnectionCommands } from './toCanvasWorldConnectionChrome';

it('aliases camera/session owners onto the world connection layer without plan fields', () => {
    const nodes: never[] = [];
    const nodesGeometryMap = new Map();
    const groups: never[] = [];
    const selectedNodeIds = new Set(['n1']);
    const effectiveView = { x: 3, y: 4, zoom: 2 };
    const mergedConnectionEndpoints = { byNodeId: new Map() };
    const intraGroupConnectionIds = new Set(['c1']);
    const alignmentGuides = [{ x1: 0, y1: 0, x2: 1, y2: 1 }];
    const svgContainerRef = { current: null };
    const connectingLineRef = { current: null };
    const connectingLineReverseRef = { current: null };
    const chrome = toCanvasWorldConnectionChrome({
        hideConnections: true,
        showAllCanvasConnections: false,
        nodes,
        nodesGeometryMap,
        groups,
        effectiveView,
        canvasInnerViewport: { width: 800, height: 600 },
        isDark: true,
        isCanvasPanningActive: true,
        isDenseGraph: true,
        selectedNodeId: 'n1',
        selectedNodeIds,
        selectedConnectionId: 'c1',
        connectionLineStrokeWidth: 1.5,
        connectionLineOpacityPercent: 80,
        connectionLineColor: '#3b82f6',
        mergedConnectionEndpoints: mergedConnectionEndpoints as never,
        intraGroupConnectionIds,
        enableGenerationConnectionFlow: true,
        generationConnectionFlowMode: 'default',
        alignmentGuides,
        connectingSource: 'a',
        connectingTarget: 'b',
        connectingGroupOutputId: 'g1',
        multiConnectingSourceIds: ['a'],
        multiConnectingTargetIds: ['b'],
        svgContainerRef: svgContainerRef as never,
        connectingLineRef: connectingLineRef as never,
        connectingLineReverseRef: connectingLineReverseRef as never,
    });
    expect(chrome.showAllConnections).toBe(false);
    expect(chrome.view).toBe(effectiveView);
    expect(chrome.viewportWidth).toBe(800);
    expect(chrome.viewportHeight).toBe(600);
    expect(chrome.isPanning).toBe(true);
    expect(chrome.collectionEndpoints).toBe(mergedConnectionEndpoints);
    expect(chrome.intraGroupConnectionIds).toBe(intraGroupConnectionIds);
    expect(chrome.alignmentGuides).toBe(alignmentGuides);
    expect(chrome.connectingGroupOutputId).toBe('g1');
    expect(chrome.generationConnectionFlowMode).toBe('default');
    expect(chrome.multiConnectingSourceIds).toEqual(['a']);
    expect('showAllCanvasConnections' in chrome).toBe(false);
    expect('visibleConnections' in chrome).toBe(false);
    expect('highlightConnectionIds' in chrome).toBe(false);
    expect('onSelectConnection' in chrome).toBe(false);
    expect('getCanvasPanning' in chrome).toBe(false);
});

it('binds connection select/delete without leaking plan or overlay group-select', () => {
    const setSelectedConnectionId = vi.fn();
    const handleDeleteConnection = vi.fn();
    const commands = toCanvasWorldConnectionCommands({
        setSelectedConnectionId,
        handleDeleteConnection,
    });
    expect(commands.onSelectConnection).toBe(setSelectedConnectionId);
    expect(commands.onDeleteConnection).toBe(handleDeleteConnection);
    expect(Object.keys(commands).sort()).toEqual(['onDeleteConnection', 'onSelectConnection']);
    expect('onGroupSelect' in commands).toBe(false);
});
