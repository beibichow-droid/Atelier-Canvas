import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useGeneration } from '../../hooks/useGeneration/useGeneration';
import { runHunyuan3dFalGeneration } from '../../features/threeD/runHunyuan3dFal';
import { TaskRuntimeStore } from '../../stores/taskRuntimeStore';
import type { CanvasNode, HistoryItem } from '../../types';
import { hasCanvasGenerationOutput } from '../../utils/resolveNodeReferenceUrl';
import { createProductionGenerationDispatch } from '../generation/productionGenerationDispatch';
import { generationDispatchRuntime } from './generationDispatchTestRuntime';

vi.mock('../../features/threeD/runHunyuan3dFal', () => ({ runHunyuan3dFalGeneration: vi.fn() }));
vi.mock('../../features/threeD/threeDOss', () => ({ persistThreeDAssetsToOss: async () => null }));
vi.mock('../../utils/nodeApiKeyResolver', () => ({ resolveNodeApiKey: () => 'test-key' }));
vi.mock('../../config/api.manager', () => ({ apiConfigManager: { getGlobalBaseUrl: () => '' } }));
vi.mock('react', async importOriginal => {
    const react = await importOriginal<typeof import('react')>();
    return { ...react, useLayoutEffect: react.useEffect };
});

describe('3D production queue', () => {
    afterEach(() => vi.unstubAllGlobals());
    it('uses fresh image connections, publishes the GLB and completes the node history task', async () => {
        vi.stubGlobal('window', { setTimeout, dispatchEvent: vi.fn() });
        const { b, job } = generationDispatchRuntime();
        const tasks = new TaskRuntimeStore();
        const model = 'hunyuan-3d-pro-fal';
        const ref = { id: 'ref', type: 'gen-image', content: 'https://example.org/ref.png' } as CanvasNode;
        const mesh: CanvasNode = { ...b.nodesRef.current[0], type: 'gen-3d', prompt: '', isGenerating: true,
            settings: { model, threeDMaterial: 'pbr', isGenerating: true } };
        b.nodesRef.current = [mesh, ref];
        let history: HistoryItem[] = [];
        vi.mocked(runHunyuan3dFalGeneration).mockImplementationOnce(async (_request, options) => {
            options.onQueued?.({ requestId: 'remote-mesh', modelPath: 'fal-ai/hunyuan3d/v3/image-to-3d' });
            expect(tasks.getNodeSnapshot(mesh.id)).toMatchObject({ status: 'generating', taskId: 'mesh-task' });
            return { source_url: 'https://example.org/mesh.glb', source_format: 'glb', asset_source: 'generated' };
        });
        function Runner() {
            b.generate = useGeneration({
                apiConfigs: [{ id: model, type: '3D', key: '', provider: 'Fal', modelName: model, url: '' }],
                globalApiKey: '', canvasBackground: false, nodes: [mesh], nodesMap: new Map([[mesh.id, mesh]]), connections: [],
                liveNodesRef: b.nodesRef, liveConnectionsRef: { current: [{ id: 'edge', from: ref.id, to: mesh.id }] },
                setNodes: b.setNodes, updateNode: vi.fn(), getConnectedInputImages: () => [],
                getConnectedImageForInput: () => null, generateId: () => 'mesh-task',
                setHistory: action => {
                    history = typeof action === 'function' ? action(history) : action;
                    tasks.syncHistoryItem(history[0]);
                },
            }).generate;
            return null;
        }
        renderToString(createElement(Runner));
        await createProductionGenerationDispatch(() => b).dispatch({ ...job, preserveGenerationSettings: true });
        expect(runHunyuan3dFalGeneration).toHaveBeenCalledWith(expect.objectContaining({
            model, material: 'pbr', prompt: '', imageUrls: [ref.content],
        }), expect.anything());
        expect(history[0]).toMatchObject({ type: '3d', remoteTaskId: 'remote-mesh', status: 'completed' });
        expect(tasks.getNodeSnapshot(mesh.id)).toMatchObject({ taskId: 'mesh-task', status: 'completed' });
        await vi.waitFor(() => expect(hasCanvasGenerationOutput(b.nodesRef.current[0])).toBe(true));
        expect(b.nodesRef.current[0]).toMatchObject({ isGenerating: false, settings: { isGenerating: false } });
    });
});
