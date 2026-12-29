import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, it } from 'vitest';
import {
    resolveCanvasNodeLayerCamera,
    toCanvasNodeLayerInvalidation,
    toCanvasNodeLayerPromptLibrary,
    toCanvasNodeLayerSession,
    toCanvasNodeLayerViewport,
} from './toCanvasNodeLayerBindings';

const live = { x: 10, y: 20, zoom: 1.2 };
const frozen = { x: 1, y: 2, zoom: 0.5 };

it('冻结时裁切停在可视相机，变换或冻结都扩媒体缓冲', () => {
    expect(resolveCanvasNodeLayerCamera({
        frozen: true, visibilityView: frozen, liveView: live, transforming: false,
    })).toEqual({ view: frozen, useExpandedMediaBuffer: true });
    expect(resolveCanvasNodeLayerCamera({
        frozen: false, visibilityView: frozen, liveView: live, transforming: false,
    })).toEqual({ view: live, useExpandedMediaBuffer: false });
    expect(resolveCanvasNodeLayerCamera({
        frozen: false, visibilityView: frozen, liveView: live, transforming: true,
    })).toEqual({ view: live, useExpandedMediaBuffer: true });
});

it('图层相机策略不写文档、不进 Context、不碰生成', () => {
    const source = readFileSync(resolve(__dirname, 'toCanvasNodeLayerBindings.ts'), 'utf8');
    const app = readFileSync(resolve(__dirname, '../../App.tsx'), 'utf8');
    expect(source).toContain('resolveCanvasNodeLayerCamera');
    expect(source).not.toContain('createContext');
    expect(source).not.toContain('setNodes');
    expect(source).not.toContain("from '../../App'");
    expect(app).toContain('resolveCanvasNodeLayerCamera');
    expect(app).not.toContain('canvasViewportFrozen ? nodesVisibilityView : effectiveView');
});

it('forwards invalidation epochs without leaking tool-mode ids', () => {
    const modelConfigState = {};
    const defaultEpoch = {};
    const downloadAwareEpoch = {};
    const toolTargets = { cropSelectModeNodeId: 'c' };
    const wireEndpoints = { connectingSource: 'a', connectingTarget: 'b' };
    const layer = toCanvasNodeLayerInvalidation({
        modelConfigState,
        defaultEpoch,
        downloadAwareEpoch,
        toolTargets,
        wireEndpoints,
    });
    expect(layer.modelConfigState).toBe(modelConfigState);
    expect(layer.defaultEpoch).toBe(defaultEpoch);
    expect(layer.downloadAwareEpoch).toBe(downloadAwareEpoch);
    expect(layer.toolTargets).toBe(toolTargets);
    expect(layer.wireEndpoints).toBe(wireEndpoints);
    expect(Object.keys(layer).sort()).toEqual([
        'defaultEpoch',
        'downloadAwareEpoch',
        'modelConfigState',
        'toolTargets',
        'wireEndpoints',
    ]);
    expect('cropSelectModeNodeId' in layer).toBe(false);
    expect('canvasNodeSlotEpoch' in layer).toBe(false);
});

it('aliases rendered ids and document projection onto the layer without leaking collected ids', () => {
    const renderedNodeIds = ['n1'];
    const nodeDocument = { subscribeNode: () => () => undefined, getNode: () => undefined };
    const nodeQualityMap = new Map([['n1', 'high' as const]]);
    const visibleNodeIds = new Set(['n1']);
    const canvasNodeViewportStates = new Map([['n1', { inView: true }]]);
    const layer = toCanvasNodeLayerViewport({
        renderedNodeIds,
        nodeDocument,
        nodeQualityMap,
        visibleNodeIds,
        canvasNodeViewportStates: canvasNodeViewportStates as never,
    });
    expect(layer.nodeIds).toBe(renderedNodeIds);
    expect(layer.nodeDocument).toBe(nodeDocument);
    expect(layer.nodeQualityMap).toBe(nodeQualityMap);
    expect(layer.visibleNodeIds).toBe(visibleNodeIds);
    expect(layer.viewportStates).toBe(canvasNodeViewportStates);
    expect('renderedNodes' in layer).toBe(false);
    expect('nodes' in layer).toBe(false);
    expect('collectedNodeIds' in layer).toBe(false);
    expect('nodesGeometryMap' in layer).toBe(false);
});

it('aliases prompt snapshots onto layer names without leaking setters', () => {
    const promptLibrary = [{ name: 'a', prompt: 'p' }];
    const promptLibraryForm = { name: '', prompt: '' };
    const layer = toCanvasNodeLayerPromptLibrary({
        promptLibrary: promptLibrary as never,
        promptLibraryCollapsed: true,
        promptLibraryForm,
    });
    expect(layer.promptLibraryState).toBe(promptLibrary);
    expect(layer.promptLibraryCollapsedState).toBe(true);
    expect(layer.promptLibraryFormState).toBe(promptLibraryForm);
    expect(Object.keys(layer).sort()).toEqual([
        'promptLibraryCollapsedState',
        'promptLibraryFormState',
        'promptLibraryState',
    ]);
    expect('setPromptLibrary' in layer).toBe(false);
    expect('setPromptLibraryForm' in layer).toBe(false);
});

it('forwards slot session chrome without leaking pick start or generate', () => {
    const nodeDirtyVersionMap = new Map([['n1', 3]]);
    const selectedNodeIds = new Set(['n1']);
    const connectionDial = { visible: true, nodeId: 'n1', portDirection: 'output' as const, x: 1, y: 2, options: [] };
    const clipboardPromptReplaceTip = { nodeId: 'n1', nonce: 4 };
    const focusEditAnalysesByNodeId = { n1: [] };
    const session = toCanvasNodeLayerSession({
        nodeDirtyVersionMap,
        selectedNodeId: 'n1',
        selectedNodeIds,
        connectionDial,
        clipboardPromptReplaceTip,
        focusEditAnalysesByNodeId,
    });
    expect(session.nodeDirtyVersionMap).toBe(nodeDirtyVersionMap);
    expect(session.selectedNodeId).toBe('n1');
    expect(session.selectedNodeIds).toBe(selectedNodeIds);
    expect(session.connectionDial).toBe(connectionDial);
    expect(session.clipboardPromptReplaceTip).toBe(clipboardPromptReplaceTip);
    expect(session.focusEditAnalysesByNodeId).toBe(focusEditAnalysesByNodeId);
    expect(Object.keys(session).sort()).toEqual([
        'clipboardPromptReplaceTip',
        'connectionDial',
        'focusEditAnalysesByNodeId',
        'nodeDirtyVersionMap',
        'selectedNodeId',
        'selectedNodeIds',
    ]);
    expect('rendererRuntimeRef' in session).toBe(false);
    expect('generate' in session).toBe(false);
    expect('startCompactRefCanvasPick' in session).toBe(false);
    expect('dismissCompactRefCanvasPick' in session).toBe(false);
});
