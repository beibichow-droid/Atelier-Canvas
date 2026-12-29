import { describe, it, expect, vi, afterEach } from 'vitest';
import { buildCanvasAgentCapabilities } from '../../config/canvasAgentCapabilities';
import { executeAgentTool } from '../../services/canvasChatAgent.service';
import { createAgentNodeIdContext } from '../canvasAgentNodeIdResolve';
import { createCanvasAgentMutationRuntime } from '../../app/canvasAgent/canvasAgentMutationRuntime';
import { executeCanvasAgentConnectNodes } from '../../app/canvasAgent/canvasAgentConnectionActions';
const prefs = { auto: true, mediaType: 'image' as const };
const caps = buildCanvasAgentCapabilities();
const refs = ['r1', 'r2', 'r3', 'r4'].map(nodeId => ({ nodeId, role: 'primary' as const }));
const node = (id: string, type = 'input-image') => ({ id, type, nodeName: id, x: 0, y: 0, width: 100, height: 100, hasMedia: type === 'input-image' });
const state = () => ({ ok: true as const, version: 1 as const, projectId: 'audit', projectName: 'audit', updatedAt: 1, stateVersion: 1, view: { zoom: 1, centerX: 0, centerY: 0 }, selectedNodeId: null, selectedNodeIds: [], nodes: refs.map(r => node(r.nodeId)), connections: [], visibleModels: [], availableWorkflows: [], projectIntelligence: { assetAnchors: [], currentPhase: { label: '收集参考' }, nextStep: '先看参考', risks: [] } as any });

afterEach(() => vi.unstubAllGlobals());
describe('reference repair regression', () => {
  it('keeps both already-correct references when preparing run_generation', async () => {
    vi.stubGlobal('window', { setTimeout });
    const prompt = '暖黄色竖版海报，蓝色水晶蝎举起双螯，粗黑轮廓、白色贴纸边缘，底部标题“这岛有幻兽”，大字与主体错落排列。';
    const nodesRef = { current: [node('r1'), node('r2'), { ...node('g','gen-image'), prompt, promptPreview: prompt }] as any[] };
    const connectionsRef = { current: [{ id: 'e1', from: 'r1', to: 'g', referenceRole: 'primary' }, { id: 'e2', from: 'r2', to: 'g', referenceRole: 'primary' }] as any[] };
    const mutations = createCanvasAgentMutationRuntime({ nodesRef, connectionsRef, deferredNodeCommitQueuedRef: { current: false }, deferredConnectionCommitQueuedRef: { current: false }, setNodes: vi.fn(), setConnections: vi.fn(), deferFlush: true, isInteracting: () => false, deferUntilIdle: f => f(), resolveNode: id => nodesRef.current.find(n => n.id === id), generateId: () => 'audit-edge' });
    const getState = () => ({ ...state(), nodes: nodesRef.current.map(n => ({ ...n })), connections: connectionsRef.current.map(c => ({ ...c })) });
    const context = createAgentNodeIdContext();
    context.createdGenNodeIds = ['g']; context.createdInputImageNodeIds = ['r1','r2']; context.inputImageNodeIdByIndex = { 1: 'r1', 2: 'r2' }; context.promptByNodeId.g = prompt;
    const plan = { current: [1,2].map(imageIndex => ({ imageIndex, nodeId: 'r'+imageIndex, role: 'primary' as const, note: '' })), singleOutputByDefault: true, needsPreviousCharacter: false, reason: 'audit' };
    const executeAction = vi.fn(async (message: any) => message.action === 'connect_nodes' ? executeCanvasAgentConnectNodes(message.payload, mutations)! : { ok: true, nodeId: 'g', submittedNodeIds: message.action === 'run_generation' ? ['g'] : [] });
    const result = await executeAgentTool({ getState, getCapabilities: () => caps, executeAction }, 'execute_canvas_action', { action: 'run_generation', payload: { nodeId: 'g', prompt } }, prefs, '', '', undefined, 'audit-run', undefined, context, undefined, undefined, { loopMode: 'execute', referencePlan: plan, userText: '参考两张图设计一张海报', referenceAnalysisComplete: () => true } as any);
    expect(connectionsRef.current.map(c => c.from)).toEqual(['r1', 'r2']);
    expect(result.ok).toBe(true);
    expect(executeAction.mock.calls.some(([m]) => m.action === 'run_generation')).toBe(true);
  });

});
