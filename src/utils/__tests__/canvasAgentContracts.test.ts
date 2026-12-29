import { describe, expect, it } from 'vitest';
import builtinCapabilities from '../../config/builtin-canvas-agent-capabilities.json';
import {
  LOCAL_BRIDGE_ACTION_WHITELIST,
  buildCanvasAgentCapabilities,
  getCanvasAgentConnectionRule,
} from '../../config/canvasAgentCapabilities';
import type { CanvasNode, Connection } from '../../types';
import { validateCanvasAgentAction } from '../canvasAgentActionValidation';
import type { SafeCanvasAgentState } from '../canvasAgentBridgeState';
import { queryCanvasAgentState } from '../canvasAgentStateQuery';
import {
  captureCanvasAgentRevision,
  createCanvasAgentRevisionTracker,
} from '../canvasAgentStateRevision';

function node(id: string, type: CanvasNode['type'], overrides: Partial<CanvasNode> = {}): CanvasNode {
  return {
    id,
    type,
    nodeName: id,
    x: 0,
    y: 0,
    width: 220,
    height: 220,
    settings: {},
    ...overrides,
  } as CanvasNode;
}

describe('Canvas Agent capability contracts', () => {
  it('only advertises executable actions and known node types', () => {
    const caps = buildCanvasAgentCapabilities();
    const nodeTypes = new Set(caps.nodes.map((item) => item.type));
    const actions = new Set(LOCAL_BRIDGE_ACTION_WHITELIST);

    for (const mode of caps.generationModes ?? []) {
      expect(mode.actions.every((action) => actions.has(action))).toBe(true);
      expect(mode.nodes.every((type) => nodeTypes.has(type))).toBe(true);
    }
    for (const connection of caps.connections) {
      expect(nodeTypes.has(connection.from)).toBe(true);
      expect(nodeTypes.has(connection.to)).toBe(true);
      const rule = getCanvasAgentConnectionRule(connection.to);
      if (rule) expect(rule.allowedFrom).toContain(connection.from);
    }
    expect(builtinCapabilities.version).toBe('1.2');
  });

  it('allows undo and redo without a payload', () => {
    expect(LOCAL_BRIDGE_ACTION_WHITELIST).toEqual(expect.arrayContaining(['undo', 'redo']));
    expect(validateCanvasAgentAction('undo', { action: 'undo' })).toEqual({ ok: true });
    expect(validateCanvasAgentAction('redo', { action: 'redo' })).toEqual({ ok: true });
  });

  it('uses the same connection policy in validation', () => {
    const nodeTypesById = new Map([
      ['ref', 'input-image'],
      ['source-gen', 'gen-image'],
      ['target-gen', 'gen-image'],
    ]);
    const incomingFromByNodeId = new Map<string, string[]>();

    expect(
      validateCanvasAgentAction(
        'connect_nodes',
        { action: 'connect_nodes', payload: { from: 'ref', to: 'target-gen' } },
        { nodeTypesById, incomingFromByNodeId },
      ),
    ).toEqual({ ok: true });

    // A finished image already on the canvas is wired in directly instead of being re-uploaded.
    expect(
      validateCanvasAgentAction(
        'connect_nodes',
        { action: 'connect_nodes', payload: { from: 'source-gen', to: 'target-gen' } },
        { nodeTypesById, incomingFromByNodeId },
      ),
    ).toEqual({ ok: true });
  });

  it('allows annotating an existing reference without bypassing new-edge limits', () => {
    const nodeTypesById = new Map([
      ['ref-a', 'input-image'],
      ['ref-b', 'input-image'],
      ['ref-c', 'input-image'],
      ['ref-d', 'input-image'],
      ['new-ref', 'input-image'],
      ['target-gen', 'gen-image'],
    ]);
    const incomingFromByNodeId = new Map([['target-gen', ['ref-a', 'ref-b']]]);
    const connections: Connection[] = [
      { id: 'edge-a', from: 'ref-a', to: 'target-gen' },
      { id: 'edge-b', from: 'ref-b', to: 'target-gen' },
    ];

    expect(
      validateCanvasAgentAction(
        'connect_nodes',
        { action: 'connect_nodes', payload: { from: 'ref-a', to: 'target-gen', referenceRole: 'primary' } },
        { nodeTypesById, incomingFromByNodeId, connections },
      ),
    ).toEqual({ ok: true });

    expect(
      validateCanvasAgentAction(
        'connect_nodes',
        { action: 'connect_nodes', payload: { from: 'new-ref', to: 'target-gen', referenceRole: 'style' } },
        { nodeTypesById, incomingFromByNodeId, connections },
      ).ok,
    ).toBe(true);

    // gen-image 参考上限见 builtin-canvas-agent-capabilities.json 的 maxReferenceIncoming（当前 50）。
    const atCapRefs = Array.from({ length: 50 }, (_, i) => `cap-ref-${i}`);
    for (const id of atCapRefs) nodeTypesById.set(id, 'input-image');
    const atCapIncoming = new Map([['target-gen', atCapRefs]]);
    expect(
      validateCanvasAgentAction(
        'connect_nodes',
        { action: 'connect_nodes', payload: { from: 'new-ref', to: 'target-gen', referenceRole: 'style' } },
        { nodeTypesById, incomingFromByNodeId: atCapIncoming, connections },
      ).ok,
    ).toBe(false);
  });

  it('allows project asset metadata in update settings for legacy Agent payloads', () => {
    expect(
      validateCanvasAgentAction('update_node', {
        action: 'update_node',
        payload: {
          nodeId: 'image-1',
          settings: {
            projectAssetRole: 'selected_output',
            projectVersionGroup: '方案 A',
            projectAssetNote: '用户选定候选',
          },
        },
      }),
    ).toEqual({ ok: true });
  });

  it('allows GPT Image 2 settings keys in update_node (gptImage2Resolution etc.)', () => {
    expect(
      validateCanvasAgentAction('update_node', {
        action: 'update_node',
        payload: {
          nodeId: 'image-1',
          settings: {
            gptImage2Resolution: '2k',
            gptImage2AspectRatio: '16:9',
            gptImage2CustomSize: undefined,
            gptImageQuality: 'high',
            gptImageBackground: 'auto',
            gptImageOutputFormat: 'png',
          },
        },
      }),
    ).toEqual({ ok: true });
  });

  it('allows video/speech model settings keys in create_node (Seedance/Kling/语音)', () => {
    expect(
      validateCanvasAgentAction('create_node', {
        action: 'create_node',
        payload: {
          type: 'gen-video',
          settings: {
            seedanceOutputFormat: 'mp4',
            seedanceVolcCameraFixed: false,
            klingV3Sound: 'on',
            klingMotionControlMode: 'std',
            wan27ThinkingMode: false,
            promptExtend: true,
          },
        },
      }),
    ).toEqual({ ok: true });
    expect(
      validateCanvasAgentAction('update_node', {
        action: 'update_node',
        payload: {
          nodeId: 'voice-1',
          settings: {
            voiceId: 'male-qn-qingse',
            speechTaskMode: 'tts',
            speechSpeed: 1,
            seedAudioFormat: 'wav',
          },
        },
      }),
    ).toEqual({ ok: true });
  });
});

describe('Canvas Agent state revision and query', () => {
  it('keeps revision stable for identical state and increments for real changes', () => {
    const tracker = createCanvasAgentRevisionTracker();
    const nodes = [node('a', 'input-image')];
    const connections: Connection[] = [];

    expect(captureCanvasAgentRevision(tracker, nodes, connections).stateVersion).toBe(1);
    expect(captureCanvasAgentRevision(tracker, nodes, connections).stateVersion).toBe(1);

    const changed = captureCanvasAgentRevision(
      tracker,
      [...nodes, node('b', 'gen-image', { isGenerating: true })],
      [{ id: 'c1', from: 'a', to: 'b' }],
    );
    expect(changed.stateVersion).toBe(2);
    expect(changed.recentChanges.some((item) => item.type === 'node_added')).toBe(true);
    expect(changed.recentChanges.some((item) => item.type === 'connections_added')).toBe(true);
  });

  it('returns a compact overview and focused selection details', () => {
    const state: SafeCanvasAgentState = {
      ok: true,
      version: 1,
      stateVersion: 4,
      updatedAt: 1,
      projectName: 'demo',
      view: { zoom: 1, centerX: 0, centerY: 0 },
      selectedNodeId: 'b',
      selectedNodeIds: ['b'],
      nodes: [
        { id: 'a', type: 'input-image', x: 0, y: 0, width: 100, height: 100, isInViewport: true },
        { id: 'b', type: 'gen-image', x: 200, y: 0, width: 100, height: 100, isSelected: true },
      ],
      connections: [{ id: 'c1', from: 'a', to: 'b' }],
      visibleModels: [],
      availableWorkflows: [],
      generationTasks: [{ nodeId: 'b', mediaType: 'image', status: 'running' }],
      recentChanges: [
        { id: 'r4', type: 'node_added', nodeId: 'b', summary: '新增节点', revision: 4 },
      ],
    };

    const overview = queryCanvasAgentState(state, { scope: 'overview' });
    expect(overview).not.toHaveProperty('nodes');
    expect(overview.nodeCount).toBe(2);
    expect(overview.runningGenerationCount).toBe(1);

    const selection = queryCanvasAgentState(state, { scope: 'selection' });
    expect(selection.nodes).toEqual([expect.objectContaining({ id: 'b' })]);
    expect(selection.connections).toEqual([expect.objectContaining({ id: 'c1' })]);

    const lineage = queryCanvasAgentState(state, { scope: 'lineage', nodeIds: ['b'], maxHops: 1 });
    expect(lineage.nodes).toEqual([
      expect.objectContaining({ id: 'a' }),
      expect.objectContaining({ id: 'b' }),
    ]);
    expect(lineage.connections).toEqual([expect.objectContaining({ id: 'c1' })]);
    expect(lineage.lineageRoots).toEqual(['b']);
  });
});
