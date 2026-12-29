import { describe, expect, it, vi } from 'vitest';
import {
    buildNodeCreationConnections,
    loadCanvasNodeDefaultSettings,
    resolveCanvasCenterNodePosition,
    resolveCanvasNodeCreationDescriptor,
    resolveNodeCreationInputType,
} from '../canvasNodes/canvasNodeCreationPolicy';

describe('canvas node creation policy', () => {
    it('loads model defaults and keeps the text composer closed', () => {
        const readSettings = vi.fn(() => ({ model: 'saved-model' }));
        expect(loadCanvasNodeDefaultSettings('gen-image', readSettings)).toEqual({
            model: 'saved-model',
        });
        expect(readSettings).toHaveBeenCalledWith('Image');
        expect(loadCanvasNodeDefaultSettings('text-node', readSettings)).toEqual({
            textNodeComposerOpen: false,
        });
    });

    it('maps the MiniMax preset to a named RunningHub node', () => {
        expect(resolveCanvasNodeCreationDescriptor('rh-comfy-minimax-h3', vi.fn()))
            .toMatchObject({
                createType: 'rh-comfy',
                name: 'MiniMax H3',
                defaultSettings: {
                    workflowId: '2084608321469898754',
                    rhUseOverseas: true,
                },
            });
    });

    it('centers a node in world coordinates and guards invalid zoom', () => {
        expect(resolveCanvasCenterNodePosition(
            { x: 100, y: 50, zoom: 2 },
            { width: 1000, height: 700 },
            { w: 200, h: 100 },
        )).toEqual({ x: 100, y: 100 });
        expect(resolveCanvasCenterNodePosition(
            { x: 0, y: 0, zoom: 0 },
            { width: 1000, height: 700 },
            { w: 200, h: 100 },
        )).toEqual({ x: 400, y: 300 });
    });

    it('uses the custom-agent user input only for text-like sources', () => {
        expect(resolveNodeCreationInputType('custom-agent', 'text-node'))
            .toBe('agent_user_input');
        expect(resolveNodeCreationInputType('custom-agent', 'gen-image')).toBeUndefined();
        expect(resolveNodeCreationInputType('gen-image', 'text-node')).toBeUndefined();
    });

    it('builds batch incoming edges before the optional outgoing edge', () => {
        let sequence = 0;
        const result = buildNodeCreationConnections({
            nodeId: 'created',
            requestedType: 'custom-agent',
            sourceNodeIds: ['text', 'image'],
            sourceNodeId: 'ignored-single',
            targetNodeId: 'target',
            sourceNodes: [
                { id: 'text', type: 'text-node' },
                { id: 'image', type: 'gen-image' },
            ],
            generateId: () => `edge-${++sequence}`,
        });
        expect(result).toEqual({
            incoming: [
                {
                    id: 'edge-1',
                    from: 'text',
                    to: 'created',
                    inputType: 'agent_user_input',
                },
                { id: 'edge-2', from: 'image', to: 'created' },
            ],
            outgoing: [{ id: 'edge-3', from: 'created', to: 'target' }],
        });
    });

    it('falls back to the legacy single source when the batch is empty', () => {
        const result = buildNodeCreationConnections({
            nodeId: 'created',
            requestedType: 'gen-image',
            sourceNodeIds: [],
            sourceNodeId: 'legacy-source',
            sourceNodes: [{ id: 'legacy-source', type: 'input-image' }],
            generateId: () => 'edge-single',
        });
        expect(result).toEqual({
            incoming: [{
                id: 'edge-single',
                from: 'legacy-source',
                to: 'created',
            }],
            outgoing: [],
        });
    });
});
