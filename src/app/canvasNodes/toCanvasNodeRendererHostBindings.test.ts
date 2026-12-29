import { expect, it, vi } from 'vitest';
import {
    toCanvasNodeRendererCallbacks,
    toCanvasNodeRendererContentServices,
    toCanvasNodeRendererHostSession,
} from './toCanvasNodeRendererHostBindings';
import { toCanvasNodeRendererHost } from './toCanvasNodeRendererHost';
import type { CanvasNodeContentServices } from '../../components/nodes/CanvasNodeContentServices';

it('keeps callbacks and dirty versions off the graph/gesture/content slots', () => {
    const getNodeCallbacks = vi.fn();
    const nodeDirtyVersionMap = new Map<string, number>();
    const updateNodeSettings = vi.fn();
    const callbacks = toCanvasNodeRendererCallbacks({
        getNodeCallbacks,
        nodeDirtyVersionMap,
        updateNodeSettings,
    });
    expect(callbacks.getNodeCallbacks).toBe(getNodeCallbacks);
    expect(callbacks.nodeDirtyVersionMap).toBe(nodeDirtyVersionMap);
    expect(callbacks.updateNodeSettings).toBe(updateNodeSettings);
    expect(Object.keys(callbacks).sort()).toEqual([
        'getNodeCallbacks',
        'nodeDirtyVersionMap',
        'updateNodeSettings',
    ]);
    expect('generate' in callbacks).toBe(false);
    expect('contentServices' in callbacks).toBe(false);
    expect('connectionSignatures' in callbacks).toBe(false);
    expect('isCanvasPanningActive' in callbacks).toBe(false);
});

it('keeps boot/suspend/stage/batch-wire flags off React isPanning and overlay select', () => {
    const session = toCanvasNodeRendererHostSession({
        canvasProjectBootActive: true,
        jsSuspendLevel: 'none',
        nodeRenderStage: 'high-inview',
        multiConnectingSourceIds: ['a'],
        multiConnectingTargetIds: null,
        showNodeDeleteButton: true,
        showCanvasGenerationTimer: false,
        enableConnectWireTilt: true,
        enableConnectWireMarquee: true,
    });
    expect(session.canvasProjectBootActive).toBe(true);
    expect(session.multiConnectingSourceIds).toEqual(['a']);
    expect(session.enableConnectWireTilt).toBe(true);
    expect(session.enableConnectWireMarquee).toBe(true);
    expect('isPanning' in session).toBe(false);
    expect('isCanvasPanningActive' in session).toBe(false);
    expect('getNodeCallbacks' in session).toBe(false);
    expect('onGroupSelect' in session).toBe(false);
    expect('generate' in session).toBe(false);
});

it('keeps node runtime content as seven domains and does not flatten generate/Chat onto the slot', () => {
    const document = { generateId: 'doc' } as unknown as CanvasNodeContentServices['document'];
    const connections = { hasMultiImageSource: 'conn' } as unknown as CanvasNodeContentServices['connections'];
    const generation = { generate: vi.fn() } as unknown as CanvasNodeContentServices['generation'];
    const storyboard = { updateShot: 'sb' } as unknown as CanvasNodeContentServices['storyboard'];
    const libraries = { promptLibrary: 'lib' } as unknown as CanvasNodeContentServices['libraries'];
    const media = { setLightboxOpen: 'media' } as unknown as CanvasNodeContentServices['media'];
    const presentation = { isDark: true } as unknown as CanvasNodeContentServices['presentation'];
    const interaction = { selectedNodeId: 'n1' } as unknown as CanvasNodeContentServices['interaction'];
    const services = toCanvasNodeRendererContentServices({
        document,
        connections,
        generation,
        storyboard,
        libraries,
        media,
        presentation,
        interaction,
    });
    expect(Object.keys(services).sort()).toEqual([
        'connections',
        'document',
        'generation',
        'interaction',
        'libraries',
        'media',
        'presentation',
        'storyboard',
    ]);
    expect(services.document).toBe(document);
    expect(services.generation).toBe(generation);
    expect(services.interaction).toBe(interaction);
    expect('generate' in services).toBe(false);
    expect('nodes' in services).toBe(false);
    expect('isChatOpen' in services).toBe(false);
    expect('getNodeCallbacks' in services).toBe(false);
    expect('isCanvasPanningActive' in services).toBe(false);
});

it('assembles node-shell host without merging drag flags, pan bags, or graph/content', () => {
    const getNodeCallbacks = vi.fn();
    const finalizeCompactRefCanvasPick = vi.fn();
    const toggle = vi.fn();
    const box = { startX: 0, startY: 0, endX: 10, endY: 10 };
    const host = toCanvasNodeRendererHost({
        callbacks: {
            getNodeCallbacks,
            nodeDirtyVersionMap: new Map(),
            updateNodeSettings: vi.fn(),
        },
        pick: {
            compactRefCanvasPickTargetNode: null,
            compactRefPickInputType: 'oref',
            clipboardPromptReplaceTip: null,
            finalizeCompactRefCanvasPick,
            finalizeStoryboardShotCanvasPick: vi.fn(),
            dismissStoryboardShotCanvasPick: vi.fn(),
        },
        focusDial: {
            dial: {
                connectionDial: null,
                handleShowConnectionDial: vi.fn(),
                handleHideConnectionDial: vi.fn(),
                handleConnectionDialSelect: vi.fn(),
            },
            focusEdit: {
                state: {
                    targetId: 'gen-1',
                    activeSourceId: null,
                    analyzingId: null,
                    analyses: {},
                },
                toggle,
                selectSource: vi.fn(),
                openTargetPrompt: vi.fn(),
                pointPick: vi.fn(),
                changeLevel: vi.fn(),
                remove: vi.fn(),
            },
        },
        shell: {
            marquee: { isSelecting: true, selectionBox: box, isSelectingLive: true },
            showBoxSelectBounds: true,
            cropSelectModeNodeId: null,
            markerModeNodeId: null,
            doodleDrawingNodeId: null,
            canvasDoodleBrushOrEraserPassthrough: false,
            isCanvasPanningActive: true,
            localCacheMode: true,
            isDragging: false,
            dragNodeId: 'n1',
        },
        session: {
            canvasProjectBootActive: false,
            jsSuspendLevel: 'none',
            nodeRenderStage: 'high-inview',
            multiConnectingSourceIds: null,
            multiConnectingTargetIds: null,
            showNodeDeleteButton: true,
            showCanvasGenerationTimer: false,
            enableConnectWireTilt: true,
            enableConnectWireMarquee: true,
        },
    });

    expect(host.getNodeCallbacks).toBe(getNodeCallbacks);
    expect(host.finalizeCompactRefCanvasPick).toBe(finalizeCompactRefCanvasPick);
    expect(host.toggleFocusEdit).toBe(toggle);
    expect(host.focusEditTargetGenNodeId).toBe('gen-1');
    expect(host.disableNodeDrag).toBe(true);
    expect(host.isCanvasPanningActive).toBe(true);
    expect(host.localCacheNodeDragActive).toBe(true);
    expect(host.localCacheAnyNodeDragging).toBe(false);
    expect(host.enableConnectWireTilt).toBe(true);
    expect('isPanning' in host).toBe(false);
    expect('contentServices' in host).toBe(false);
    expect('connectionSignatures' in host).toBe(false);
    expect('generate' in host).toBe(false);
    expect('startCompactRefCanvasPick' in host).toBe(false);
    expect('onGroupSelect' in host).toBe(false);
    expect('isChatOpen' in host).toBe(false);
});
