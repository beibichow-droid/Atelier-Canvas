import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CanvasNode, Connection } from '../../../types';

const compactOpen = vi.hoisted(() => vi.fn());

vi.mock('../../../utils/compactGenPromptAutoOpen', () => ({
    requestCompactGenPromptAutoOpen: compactOpen,
}));
vi.mock('../composite', () => ({ compositeSmartEditImage: vi.fn() }));
vi.mock('../../../utils/contentStore', () => ({ contentStore: { storeImageUrlAsRef: vi.fn().mockResolvedValue('content-ref:annotated') } }));
vi.mock('../../../utils/inputImageReplaceLocalCache', () => ({ persistReplacedInputImageToLocalCache: vi.fn().mockResolvedValue(null) }));
vi.mock('../../../utils/globalOssMaterial', () => ({ isGlobalOssUploadEnabled: () => false }));

import { compositeSmartEditImage } from '../composite';
import { submitSmartEdit } from '../submit';
import { syncSmartEditDocumentLease } from '../canvasLease';

function sourceNode(): CanvasNode {
    return {
        id: 'src-1',
        type: 'input-image',
        x: 40,
        y: 80,
        width: 200,
        height: 200,
        nodeName: 'Upload',
        settings: { ratio: '1:1' },
    } as CanvasNode;
}

describe('submitSmartEdit', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        vi.mocked(compositeSmartEditImage).mockResolvedValue(new Blob(['annotated'], { type: 'image/png' }));
    });

    it.each([false, true])('publishes the annotated image and automatic prompt (Studio: %s)', async (studio) => {
        let nodes: CanvasNode[] = [sourceNode()];
        let connections: Connection[] = [];
        let id = 0;
        const lease = { getNodes: () => nodes, getConnections: () => connections,
            setNodes: (action: React.SetStateAction<CanvasNode[]>) => { nodes = typeof action === 'function' ? action(nodes) : action; },
            setConnections: (action: React.SetStateAction<Connection[]>) => { connections = typeof action === 'function' ? action(connections) : action; },
            generateId: () => `marked-${++id}`, apiConfigs: [], generate: vi.fn() };
        syncSmartEditDocumentLease(lease);
        const elements = [{ id: 'text', type: 'text' as const, color: '#e51739', x: 300, y: 200,
            text: '把帽子改成蓝色', fontSize: 35 }];
        const gen = await submitSmartEdit({ source: { nodeId: 'src-1', imageUrl: 'https://example.com/original.png', title: '原图', width: 1000, height: 1000 },
            elements, segments: [{ type: 'text', text: '' }], sourceWidth: 1000, sourceHeight: 1000,
            modelId: 'nano-banana-2', resolution: '2K', documentLease: studio ? lease : undefined });
        expect(compositeSmartEditImage).toHaveBeenCalledWith({ imageUrl: 'https://example.com/original.png', elements, sourceWidth: 1000, sourceHeight: 1000 });
        expect(nodes.map(node => node.type)).toEqual(['input-image', 'input-image', 'gen-image']);
        expect(nodes[1]).toMatchObject({ content: 'content-ref:annotated', settings: { blockUpstreamPassthrough: true } });
        expect(connections.map(({ from, to }) => [from, to])).toEqual([['src-1', nodes[1].id], [nodes[1].id, gen.id]]);
        expect(gen.prompt).toContain('把帽子改成蓝色');
        expect(gen.prompt).toContain('Do NOT render annotation artifacts');
        expect(gen.settings).toMatchObject({ model: 'nano-banana-2', resolution: '2K', ratio: '1:1', smartEditMode: true });
        expect(lease.generate).not.toHaveBeenCalled();
        expect(compactOpen).toHaveBeenCalledTimes(studio ? 0 : 1);
    });

    it('does not publish partial nodes when image compositing fails', async () => {
        const write = vi.fn();
        vi.mocked(compositeSmartEditImage).mockRejectedValueOnce(new Error('合成失败'));
        syncSmartEditDocumentLease({ getNodes: () => [sourceNode()], getConnections: () => [], setNodes: write,
            setConnections: write, generateId: () => 'unused', apiConfigs: [], generate: vi.fn() });
        await expect(submitSmartEdit({ source: { nodeId: 'src-1', imageUrl: 'broken', title: '原图', width: 100, height: 100 },
            sourceWidth: 100, sourceHeight: 100, segments: [{ type: 'text', text: '修改' }],
            elements: [{ id: 'b1', type: 'brush', color: '#e51739', width: 5, points: [{ x: 10, y: 10 }] }] })).rejects.toThrow('合成失败');
        expect(write).not.toHaveBeenCalled();
    });

    it('uses an explicit Studio document without writing to the active Canvas lease', async () => {
        compactOpen.mockClear();
        const canvasWrites = vi.fn();
        syncSmartEditDocumentLease({ getNodes: () => [sourceNode()], getConnections: () => [], setNodes: canvasWrites,
            setConnections: canvasWrites, generateId: () => 'canvas-node', apiConfigs: [], generate: vi.fn() });
        let nodes = [{ ...sourceNode(), id: 'studio-slot-2' }];
        let connections: Connection[] = [];
        let id = 0;
        await submitSmartEdit({ source: { nodeId: 'studio-slot-2', imageUrl: 'https://example.com/slot-2.png', title: '第二张原图', width: 1000, height: 1000 },
            sourceWidth: 1000, sourceHeight: 1000, elements: [], segments: [{ type: 'text', text: '调整第二张图' }],
            documentLease: { getNodes: () => nodes, getConnections: () => connections,
                setNodes: action => { nodes = typeof action === 'function' ? action(nodes) : action; },
                setConnections: action => { connections = typeof action === 'function' ? action(connections) : action; },
                generateId: () => `studio-${++id}`, apiConfigs: [], generate: vi.fn() } });
        expect(canvasWrites).not.toHaveBeenCalled();
        expect(compactOpen).not.toHaveBeenCalled();
        expect(nodes.map(node => node.id)).toEqual(['studio-slot-2', 'studio-1']);
        expect(connections[0]).toMatchObject({ from: 'studio-slot-2', to: 'studio-1' });
    });
    it('connects original image to a gen-image and does not auto generate', async () => {
        const generate = vi.fn();
        let nodes: CanvasNode[] = [sourceNode()];
        let connections: Connection[] = [];
        let selected: string | null = null;
        let nextId = 1;

        syncSmartEditDocumentLease({
            getNodes: () => nodes,
            getConnections: () => connections,
            setNodes: (updater) => {
                nodes = typeof updater === 'function' ? updater(nodes) : updater;
            },
            setConnections: (updater) => {
                connections = typeof updater === 'function' ? updater(connections) : updater;
            },
            generateId: () => `id-${nextId++}`,
            setSelectedNodeId: (updater) => {
                selected = typeof updater === 'function' ? updater(selected) : updater;
            },
            apiConfigs: [],
            generate,
        });

        const gen = await submitSmartEdit({
            source: {
                nodeId: 'src-1',
                imageUrl: 'https://example.com/a.png',
                title: 'Upload',
                width: 1000,
                height: 1000,
            },
            elements: [
                {
                    id: 'm1',
                    type: 'marker',
                    mode: 'point',
                    markerIndex: 1,
                    x: 310,
                    y: 200,
                    width: 0,
                    height: 0,
                },
            ],
            segments: [
                { type: 'text', text: '把' },
                { type: 'marker', markerId: 'm1' },
                { type: 'text', text: '换成帽子' },
            ],
            modelId: 'grok-imagine-2',
            resolution: '1K',
            sourceWidth: 1000,
            sourceHeight: 1000,
        });

        expect(nodes.map((node) => node.type)).toEqual(['input-image', 'gen-image']);
        expect(connections).toEqual([{ id: 'id-2', from: 'src-1', to: gen.id }]);
        expect(gen.prompt).toBe('把<point>310 200</point>换成帽子');
        expect(gen.settings?.model).toBe('grok-imagine-2');
        expect(generate).not.toHaveBeenCalled();
        expect(compactOpen).toHaveBeenCalledWith(gen.id);
        expect(selected).toBe(gen.id);
    });
});
