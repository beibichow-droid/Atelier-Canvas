import { describe, expect, it } from 'vitest';
import {
  coerceBatchActionItem,
  healAgentBatchActionsPayload,
  healAgentConnectNodesPayload,
  sanitizeBatchActionsList,
} from '../canvasAgentConnectHeal';
import {
  createAgentNodeIdContext,
  resolveAgentNodeIdRef,
  resolveAgentPayloadNodeIds,
  rememberAgentNodePrompt,
  updateAgentNodeIdContext,
} from '../canvasAgentNodeIdResolve';
import { validateCanvasAgentAction } from '../canvasAgentActionValidation';

describe('canvasAgentConnectHeal', () => {
  it('rewrites input-image → input-image to input-image → unbound gen-image', () => {
    const nodes = [
      { id: 'ref-a', type: 'input-image' },
      { id: 'ref-b', type: 'input-image' },
      { id: 'gen-1', type: 'gen-image' },
    ];
    const healed = healAgentConnectNodesPayload(
      { from: 'ref-a', to: 'ref-b' },
      nodes,
      [],
    );
    expect(healed.from).toBe('ref-a');
    expect(healed.to).toBe('gen-1');
  });

  it('keeps gen-image → gen-image so a finished canvas image is wired in directly', () => {
    const nodes = [
      { id: 'ref-a', type: 'input-image' },
      { id: 'gen-1', type: 'gen-image' },
      { id: 'gen-2', type: 'gen-image' },
    ];
    const payload = { from: 'gen-1', to: 'gen-2' };
    expect(healAgentConnectNodesPayload(payload, nodes, [])).toBe(payload);
  });

  it('coerces bare action string and JSON string batch items', () => {
    expect(coerceBatchActionItem('run_generation')).toEqual({ action: 'run_generation' });
    expect(coerceBatchActionItem('{"action":"connect_nodes","from":"a","to":"b"}')).toMatchObject({
      action: 'connect_nodes',
      from: 'a',
      to: 'b',
    });
    expect(coerceBatchActionItem({ type: 'gen-image', prompt: 'hi' })).toMatchObject({
      action: 'create_node',
      type: 'gen-image',
    });
    expect(coerceBatchActionItem(null)).toBeNull();
    expect(coerceBatchActionItem('not-an-action')).toBeNull();
  });

  it('sanitizes batch_actions so non-object slot does not fail whole batch', () => {
    const cleaned = sanitizeBatchActionsList([
      { action: 'create_node', type: 'input-image' },
      { action: 'create_node', type: 'gen-image' },
      null,
      'run_generation',
    ]);
    expect(cleaned).toHaveLength(3);
    expect(cleaned[2]).toEqual({ action: 'run_generation' });

    const healed = healAgentBatchActionsPayload(
      {
        actions: [
          { action: 'create_node', type: 'gen-image' },
          'bogus',
          { action: 'run_generation' },
        ],
      },
      [{ id: 'gen-1', type: 'gen-image' }],
      [],
    );
    expect(Array.isArray(healed.actions)).toBe(true);
    expect((healed.actions as unknown[]).length).toBe(2);

    const validation = validateCanvasAgentAction('batch_actions', {
      action: 'batch_actions',
      actions: [
        { action: 'create_node', type: 'gen-image', prompt: 'x' },
        null,
        { action: 'run_generation' },
      ],
    });
    expect(validation.ok).toBe(true);
  });
});

describe('canvasAgentNodeIdResolve NEW_NODE order', () => {
  it('maps NEW_NODE_n by creation order, not gen-first', () => {
    const ctx = createAgentNodeIdContext();
    updateAgentNodeIdContext(
      ctx,
      'execute_canvas_action',
      { action: 'create_node', payload: { type: 'input-image' } },
      { ok: true, nodeId: 'input-1' },
      (args) => (args.payload as Record<string, unknown>) || {},
    );
    updateAgentNodeIdContext(
      ctx,
      'execute_canvas_action',
      { action: 'create_node', payload: { type: 'gen-image' } },
      { ok: true, nodeId: 'gen-1' },
      (args) => (args.payload as Record<string, unknown>) || {},
    );

    expect(resolveAgentNodeIdRef('NEW_NODE_1', ctx)).toBe('input-1');
    expect(resolveAgentNodeIdRef('NEW_NODE_2', ctx)).toBe('gen-1');
    expect(resolveAgentNodeIdRef('GEN_NODE_1', ctx)).toBe('gen-1');
  });

  it('keeps the real node id mapped to its attachment imageIndex', () => {
    const ctx = createAgentNodeIdContext();
    updateAgentNodeIdContext(
      ctx,
      'execute_canvas_action',
      { action: 'create_node', payload: { type: 'input-image', imageIndex: 2 } },
      { ok: true, nodeId: 'character-ref' },
      (args) => (args.payload as Record<string, unknown>) || {},
    );
    updateAgentNodeIdContext(
      ctx,
      'execute_canvas_action',
      { action: 'create_node', payload: { type: 'input-image', imageIndex: 1 } },
      { ok: true, nodeId: 'ui-ref' },
      (args) => (args.payload as Record<string, unknown>) || {},
    );

    expect(ctx.inputImageNodeIdByIndex).toEqual({ 1: 'ui-ref', 2: 'character-ref' });
  });

  it('separates prompts written this turn from the restored cross-turn cache', () => {
    const ctx = createAgentNodeIdContext();
    ctx.promptByNodeId['old-gen'] = '旧任务提示词';
    rememberAgentNodePrompt(ctx, 'new-gen', '本轮新附件提示词');
    expect(ctx.promptNodeIdsThisTurn).toEqual(['new-gen']);
    expect(ctx.promptByNodeId['old-gen']).toBe('旧任务提示词');
  });

  it('resolves connect_nodes from/to with role preference on miss', () => {
    const ctx = createAgentNodeIdContext();
    ctx.lastInputNodeId = 'input-1';
    ctx.lastGenNodeId = 'gen-1';
    const resolved = resolveAgentPayloadNodeIds(
      { from: '{{lastNodeId}}', to: '{{lastGenNodeId}}' },
      ctx,
      {
        nodes: [
          { id: 'input-1', type: 'input-image', x: 0, y: 0, width: 1, height: 1 },
          { id: 'gen-1', type: 'gen-image', x: 0, y: 0, width: 1, height: 1 },
        ],
      },
    );
    expect(resolved.payload.from).toBe('input-1');
    expect(resolved.payload.to).toBe('gen-1');
  });

  it('resolves Chinese nodeName used as nodeId (下班封面生成)', () => {
    const ctx = createAgentNodeIdContext();
    ctx.lastGenNodeId = 'gen-real';
    const nodes = [
      {
        id: 'gen-real',
        type: 'gen-image',
        nodeName: '下班封面生成',
        x: 0,
        y: 0,
        width: 1,
        height: 1,
      },
    ];
    expect(resolveAgentNodeIdRef('下班封面生成', ctx, { nodes }, 'gen')).toBe('gen-real');
    const resolved = resolveAgentPayloadNodeIds({ nodeId: '下班封面生成' }, ctx, { nodes });
    expect(resolved.payload.nodeId).toBe('gen-real');
  });
});
