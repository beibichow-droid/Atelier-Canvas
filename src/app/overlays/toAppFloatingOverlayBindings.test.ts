import { expect, it, vi } from 'vitest';
import {
    toAppFloatingLightbox,
    toAppFloatingMinimap,
    toAppFloatingOverlaySession,
    toAppFloatingViewportChrome,
} from './toAppFloatingOverlayBindings';

it('aliases lightbox navigate/send without world or generate', () => {
    const handleLightboxClose = vi.fn();
    const handleFloatingLightboxNavigate = vi.fn();
    const handleSendToCanvas = vi.fn();
    const canvasContainerRef = { current: null } as never;
    const item = { id: 'lb1' } as never;
    const lightbox = toAppFloatingLightbox({
        enrichedLightboxItem: item,
        handleLightboxClose,
        handleFloatingLightboxNavigate,
        handleSendToCanvas,
        isCanvasFullscreen: false,
        canvasContainerRef,
        lightboxOpen: true,
    });
    expect(lightbox.enrichedLightboxItem).toBe(item);
    expect(lightbox.onLightboxClose).toBe(handleLightboxClose);
    expect(lightbox.onLightboxNavigate).toBe(handleFloatingLightboxNavigate);
    expect(lightbox.onSendToCanvas).toBe(handleSendToCanvas);
    expect(lightbox.lightboxOpen).toBe(true);
    expect('generate' in lightbox).toBe(false);
    expect('nodes' in lightbox).toBe(false);
});

it('maps minimap camera to effectiveView and dependency connections', () => {
    const handleCanvasMinimapToggle = vi.fn();
    const handleMinimapViewChange = vi.fn();
    const centerViewToNode = vi.fn();
    const centerViewToGroup = vi.fn();
    const effectiveView = { x: 8, y: 16, zoom: 1.25 };
    const view = { x: 0, y: 0, zoom: 1 };
    const canvasDependencyConnections = [{ id: 'c1' }] as never;
    const groups = [{ id: 'g1' }] as never;
    const minimap = toAppFloatingMinimap({
        showCanvasMinimap: true,
        handleCanvasMinimapToggle,
        effectiveView,
        viewportSize: { width: 1280, height: 720 },
        canvasDependencyConnections,
        groups,
        handleMinimapViewChange,
        handleMinimapViewDragStart: vi.fn(),
        handleMinimapViewDragEnd: vi.fn(),
        centerViewToNode,
        centerViewToGroup,
    });
    expect(minimap.canvasMinimapView).toBe(effectiveView);
    expect(minimap.canvasMinimapView).not.toBe(view);
    expect(minimap.canvasMinimapViewportWidth).toBe(1280);
    expect(minimap.canvasMinimapViewportHeight).toBe(720);
    expect(minimap.canvasMinimapConnections).toBe(canvasDependencyConnections);
    expect(minimap.canvasMinimapGroups).toBe(groups);
    expect(minimap.onCanvasMinimapNodeFocus).toBe(centerViewToNode);
    expect(minimap.onCanvasMinimapGroupFocus).toBe(centerViewToGroup);
    expect('view' in minimap).toBe(false);
    expect('connections' in minimap).toBe(false);
});

it('hides viewport bar for split modals and prefers saved project name', () => {
    const handleViewportBarZoomChange = vi.fn();
    const handleToggleMaterialLibraryFromOverlay = vi.fn();
    const handleToggleConnections = vi.fn();
    const view = { x: 1, y: 2, zoom: 1 };
    const chrome = toAppFloatingViewportChrome({
        freeSplitModalOpen: true,
        gridSplitModalOpen: false,
        isDark: true,
        theme: 'dark' as never,
        setTheme: vi.fn(),
        canvasViewportBarLeftPx: 72,
        view,
        setView: vi.fn(),
        handleViewportBarZoomChange,
        isZoomLocked: false,
        setIsZoomLocked: vi.fn(),
        canvasBgColorDark: '#111',
        canvasBgColorLight: '#eee',
        setCanvasBgColorDark: vi.fn(),
        setCanvasBgColorLight: vi.fn(),
        showCanvasHelpPanel: true,
        leftToolbarDock: 'side',
        handleAlign: vi.fn(),
        alignPanelOpen: false,
        setAlignPanelOpen: vi.fn(),
        materialLibraryOpen: true,
        handleToggleMaterialLibraryFromOverlay,
        hideConnections: false,
        handleToggleConnections,
        canvasSuspendedForOverlay: false,
        currentProjectId: 'p1',
        currentProjectName: 'Saved',
        projectName: 'Draft',
        currentChatId: 'c1',
    });
    expect(chrome.hideCanvasViewportBar).toBe(true);
    expect(chrome.view).toBe(view);
    expect(chrome.onViewportZoomChange).toBe(handleViewportBarZoomChange);
    expect(chrome.onToggleMaterialLibrary).toBe(handleToggleMaterialLibraryFromOverlay);
    expect(chrome.onToggleConnections).toBe(handleToggleConnections);
    expect(chrome.projectName).toBe('Saved');
    expect('effectiveView' in chrome).toBe(false);
    expect('freeSplitModalOpen' in chrome).toBe(false);
});

it('counts visible nodes and keeps React isPanning', () => {
    const nodes = [{ id: 'n1' }] as never;
    const session = toAppFloatingOverlaySession({
        nodes,
        selectedNodeIds: new Set(['n1']),
        visibleNodes: [{ id: 'n1' }, { id: 'n2' }],
        nodeQualityMap: new Map(),
        framePressure: 'ok' as never,
        dragNodeId: null,
        resizingNodeId: null,
        connectingSource: null,
        connectingTarget: null,
        isDragging: false,
        isPanning: true,
        history: [],
    });
    expect(session.visibleNodesCount).toBe(2);
    expect(session.isPanning).toBe(true);
    expect(session.nodes).toBe(nodes);
    expect('isCanvasPanningActive' in session).toBe(false);
    expect('visibleNodes' in session).toBe(false);
});
