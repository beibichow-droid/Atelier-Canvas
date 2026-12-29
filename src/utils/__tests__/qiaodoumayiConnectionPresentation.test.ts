import { describe, expect, it } from 'vitest';
import {
    buildCubicBezierPathD,
    CONNECTION_BEZIER_TENSION,
    getCubicBezierControlOffset,
} from '../connectionPathConfig';
import {
    CONNECTION_ZOOM_HIDE_THRESHOLD,
    shouldHideConnectionsAtZoom,
    isConnectionInBufferedViewport,
    unionWorldRects,
} from '../connectionViewportFilter';
import {
    buildConnectionStrokeWidths,
    CONNECTION_STROKE_WIDTH_DEFAULT,
    getConnectionsRenderSignature,
    getConnectionIdleGroupOpacity,
    getConnectionZoomOpacityFactor,
    getQiaodoumayiEdgeStrokeColor,
    getQiaodoumayiEdgeLodKey,
    getQiaodoumayiLodStrokeWidth,
    formatConnectionLineStrokeLabel,
    clampConnectionLineStrokeWidth,
    shouldDisableQiaodoumayiEdgeGradient,
    shouldDisableQiaodoumayiEdgeTransition,
    shouldRenderQiaodoumayiEdgeHitPath,
    shouldSkipConnectionMountFade,
} from '../../components/Canvas/ConnectionsLayerDirect';

describe('qiaodomayi connection presentation', () => {
    it('places forward-edge control points at the horizontal midpoint', () => {
        expect(CONNECTION_BEZIER_TENSION).toBe(0.5);
        expect(getCubicBezierControlOffset(400)).toBe(200);
        expect(buildCubicBezierPathD(100, 20, 500, 80)).toBe(
            'M 100 20 C 300 20, 300 80, 500 80',
        );
    });

    it('keeps connections mounted at and below the normal minimum zoom', () => {
        expect(CONNECTION_ZOOM_HIDE_THRESHOLD).toBe(0);
        expect(shouldHideConnectionsAtZoom(0.15)).toBe(false);
        expect(shouldHideConnectionsAtZoom(0.05)).toBe(false);
    });

    it('uses qiaodomayi LOD line width and keeps opacity stable while zooming', () => {
        expect(CONNECTION_STROKE_WIDTH_DEFAULT).toBe(1);
        expect(getQiaodoumayiLodStrokeWidth(0.4)).toBe(2);
        expect(getQiaodoumayiLodStrokeWidth(0.8)).toBe(2.5);
        expect(getQiaodoumayiLodStrokeWidth(1)).toBe(3);
        expect(clampConnectionLineStrokeWidth(0.25)).toBe(0.25);
        expect(clampConnectionLineStrokeWidth(0.61)).toBe(0.61);
        expect(clampConnectionLineStrokeWidth(1)).toBe(1);
        expect(clampConnectionLineStrokeWidth(1.5)).toBe(1.5);
        expect(clampConnectionLineStrokeWidth(6)).toBe(6);
        expect(buildConnectionStrokeWidths(clampConnectionLineStrokeWidth(1)).main).toBe(1);
        expect(formatConnectionLineStrokeLabel(1)).toBe('1px');
        expect(formatConnectionLineStrokeLabel(1.25)).toBe('1.25px');
        expect(getConnectionIdleGroupOpacity(true, 100)).toBe(1);
        expect(getConnectionZoomOpacityFactor(1)).toBe(1);
        expect(getConnectionZoomOpacityFactor(0.15)).toBe(1);
        expect(shouldDisableQiaodoumayiEdgeGradient(10, 0.15)).toBe(true);
        expect(shouldDisableQiaodoumayiEdgeGradient(10, 1)).toBe(false);
        expect(shouldDisableQiaodoumayiEdgeGradient(51, 1)).toBe(false);
        expect(shouldDisableQiaodoumayiEdgeGradient(1000, 0.67)).toBe(false);
        expect(shouldDisableQiaodoumayiEdgeGradient(1000, 0.2)).toBe(true);
        expect(shouldDisableQiaodoumayiEdgeTransition(10, 0.15)).toBe(true);
        expect(shouldDisableQiaodoumayiEdgeTransition(10, 1)).toBe(false);
        expect(shouldRenderQiaodoumayiEdgeHitPath(10, 1)).toBe(true);
        expect(shouldRenderQiaodoumayiEdgeHitPath(10, 0.64)).toBe(true);
        expect(shouldRenderQiaodoumayiEdgeHitPath(51, 1)).toBe(true);
    });

    it('mounts edges only when an endpoint intersects the viewport', () => {
        const nodesMap = new Map([
            ['a', { id: 'a', type: 'gen-image', x: 0, y: 0, width: 100, height: 80 }],
            ['b', { id: 'b', type: 'gen-image', x: 400, y: 0, width: 100, height: 80 }],
        ]);
        const conn = { id: 'e1', from: 'a', to: 'b' };
        expect(unionWorldRects(
            { left: 0, top: 0, right: 100, bottom: 80 },
            { left: 400, top: 0, right: 500, bottom: 80 },
        )).toEqual({ left: 0, top: 0, right: 500, bottom: 80 });
        expect(isConnectionInBufferedViewport(
            conn as never,
            { left: 150, top: 0, right: 250, bottom: 200 },
            nodesMap as never,
        )).toBe(false);
        expect(isConnectionInBufferedViewport(
            conn as never,
            { left: 0, top: 0, right: 80, bottom: 200 },
            nodesMap as never,
        )).toBe(true);
        expect(isConnectionInBufferedViewport(
            conn as never,
            { left: 2000, top: 2000, right: 2100, bottom: 2100 },
            nodesMap as never,
        )).toBe(false);
    });

    it('uses qiaodomayi idle / hover / selected stroke colors', () => {
        expect(getQiaodoumayiEdgeStrokeColor(true, 'idle')).toBe('#ffffff90');
        expect(getQiaodoumayiEdgeStrokeColor(true, 'active')).toBe('#ffffff90');
        expect(getQiaodoumayiEdgeStrokeColor(true, 'selected')).toBe('#ffffff');
        expect(getQiaodoumayiEdgeStrokeColor(false, 'idle')).toBe('#18181b90');
        expect(getQiaodoumayiEdgeStrokeColor(false, 'selected')).toBe('#18181b');
        expect(getQiaodoumayiEdgeStrokeColor(true, 'idle', '#3b82f6')).toBe('#3b82f690');
        expect(getQiaodoumayiEdgeStrokeColor(true, 'active', '#3b82f6')).toBe('#3b82f690');
        expect(getQiaodoumayiEdgeStrokeColor(true, 'selected', '#3b82f6')).toBe('#3b82f6');
    });

    it('rerenders the edge layer when node or edge selection changes', () => {
        const baseProps = {
            connections: [],
            nodes: [],
            view: { x: 0, y: 0, zoom: 1 },
            viewportWidth: 1000,
            viewportHeight: 800,
            selectedNodeId: null,
            selectedNodeIds: new Set<string>(),
            selectedConnectionId: null,
            onSelectConnection: () => undefined,
            isDark: true,
            isPanning: false,
            onDeleteConnection: () => undefined,
        };

        const idle = getConnectionsRenderSignature(baseProps);
        const nodeSelected = getConnectionsRenderSignature({
            ...baseProps,
            selectedNodeId: 'node-a',
            selectedNodeIds: new Set(['node-a']),
        });
        const edgeSelected = getConnectionsRenderSignature({
            ...baseProps,
            selectedConnectionId: 'edge-a',
        });

        expect(nodeSelected).not.toBe(idle);
        expect(edgeSelected).not.toBe(idle);

        expect(getQiaodoumayiEdgeLodKey(10, 1)).toBe(getQiaodoumayiEdgeLodKey(10, 1.4));
        expect(getConnectionsRenderSignature({
            ...baseProps,
            view: { x: 0, y: 0, zoom: 1.4 },
        })).toBe(idle);
        expect(getConnectionsRenderSignature({
            ...baseProps,
            view: { x: 0, y: 0, zoom: 0.4 },
        })).not.toBe(idle);
        expect(getConnectionsRenderSignature({
            ...baseProps,
            connectionLineColor: '#3b82f6',
        })).not.toBe(idle);
    });

    it('skips mount fade when a node selection promotes idle edges to SVG', () => {
        expect(shouldSkipConnectionMountFade({
            introDone: false,
            isHighlight: true,
            isVisualPromotion: false,
        })).toBe(true);
        expect(shouldSkipConnectionMountFade({
            introDone: false,
            isHighlight: false,
            isVisualPromotion: true,
        })).toBe(true);
        expect(shouldSkipConnectionMountFade({
            introDone: false,
            isHighlight: false,
            isVisualPromotion: false,
        })).toBe(false);
        expect(shouldSkipConnectionMountFade({
            introDone: false,
            isHighlight: false,
            isVisualPromotion: false,
            skipAlways: true,
        })).toBe(true);
        expect(shouldSkipConnectionMountFade({
            introDone: false,
            isHighlight: false,
            isVisualPromotion: false,
            isStaticVisual: true,
        })).toBe(true);
    });
});
