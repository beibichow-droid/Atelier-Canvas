import { expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
    toAppCanvasChatParams,
    toAppCanvasHeaderParams,
    toAppCanvasOverlayParams,
    toAppCanvasShellClassName,
    toAppCanvasShellVisual,
    toAppCanvasViewportHosts,
} from './toAppCanvasChromeBindings';

it('keeps root shell class flags without generate or world writes', () => {
    const className = toAppCanvasShellClassName({
        isDark: true,
        isPerfMode: true,
        isInteracting: true,
        zoomClassName: 'zoom-far',
    });
    expect(className).toContain('bg-[#09090b]');
    expect(className).toContain('perf-mode');
    expect(className).toContain('interacting');
    expect(className).toContain('zoom-far');
    expect(className).not.toContain('generate');
});

it('shell visual is not the generate path', () => {
    const shell = toAppCanvasShellVisual({
        zoneMap: new Map(),
        progress: {
            isDark: true,
            ioProgressSource: { subscribe: () => () => undefined, getSnapshot: () => ({ visible: false, progress: 0, status: '', type: '' }) } as never,
            projectSaving: false,
            projectLoading: false,
            projectReceipt: null,
            projectProgressStore: {} as never,
        },
        isDark: true,
        isPerfMode: false,
        isInteracting: false,
        zoomClassName: '',
        canvasBgColorDark: '#09090b',
        canvasBgColorLight: '#f4f4f5',
        generationRunner: null,
    });
    expect(shell.generationRunner).toBeNull();
    expect('generate' in shell).toBe(false);
    expect('setNodes' in shell).toBe(false);
});

it('header / hosts / chat / overlays stay off generate()', () => {
    const header = toAppCanvasHeaderParams({
        focusEditBanner: null,
        isDark: true,
        projectName: 'demo',
        isEditingProjectName: false,
        isDownloading: false,
        downloadProgress: 0,
        canvasSidePanelOpen: false,
        canvasLeftToolbarInsetPx: 0,
        showCanvasHelpPanel: false,
        showCanvasGrid: false,
        effectiveCanvasGridSpacing: 40,
        effectiveCanvasGridDotSize: 1,
        showCanvasSnap: false,
        followDownstreamOnDrag: false,
        showCanvasMinimap: false,
        hideAllInputImagePreviews: false,
        showAllCanvasConnections: false,
        connectionHitWidth: 16,
        showAlignmentGuides: true,
        locateAnimationMaxNodes: 100,
        showCanvasBgGlow: false,
        showNodeDeleteButton: false,
        projectNameInputRef: { current: null },
        showNewProjectSaveHint: false,
        leftToolbarDock: 'side',
        enableConnectWireTilt: false,
        enableConnectWireMarquee: false,
        enableGenerationConnectionFlow: false,
        generationConnectionFlowMode: 'particles',
        enableGenerationNodeAnimation: false,
        generationNodeAnimationMode: 'starfield',
        showCanvasGenerationTimer: false,
        connectionLineStrokeWidth: 1,
        connectionLineOpacityPercent: 100,
        projects: [],
        currentProjectId: null,
        projectLoading: false,
    } as never);
    expect('generate' in header).toBe(false);
    expect('onGenerate' in header).toBe(false);

    const hosts = toAppCanvasViewportHosts({
        fadedIn: true,
        isDark: true,
    } as never);
    expect('generate' in hosts).toBe(false);

    const chat = toAppCanvasChatParams({
        chrome: { closeChatPanel: () => undefined } as never,
        session: {} as never,
        canvasBridge: {} as never,
    });
    expect('generate' in chat.chrome).toBe(false);
    expect('generate' in chat.session).toBe(false);
    expect('generate' in chat.canvasBridge).toBe(false);

    const overlays = toAppCanvasOverlayParams({
        lightbox: {} as never,
        minimap: {} as never,
        viewport: {} as never,
        session: { nodes: [] } as never,
    });
    expect('generate' in overlays.lightbox).toBe(false);
    expect('generate' in overlays.viewport).toBe(false);
});

it('AppCanvas composition root renders AppCanvasChrome instead of the old inline tree', () => {
    const source = fs.readFileSync(path.resolve('src/App.tsx'), 'utf8');
    expect(source).toContain('<AppCanvasChrome');
    expect(source).toContain('toAppCanvasWorldStage');
    expect(source).not.toMatch(/return \(\s*<OssThumbViewportProvider/);
    expect(source).not.toMatch(/<CanvasStage[\s\S]*visualState=\{canvasStageVisualState\}/);
});
