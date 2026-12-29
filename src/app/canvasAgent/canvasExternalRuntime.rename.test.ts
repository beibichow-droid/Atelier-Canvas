import { describe, expect, it, vi } from 'vitest';
import { createCanvasExternalRuntime, type ExternalRuntimeBindings } from './canvasExternalRuntime';
import type { SafeCanvasAgentState } from '../../utils/canvasAgentBridgeState';

function makeState(projectName: string, projectId: string | null = 'proj-1'): SafeCanvasAgentState {
  return {
    ok: true,
    version: 1,
    projectId,
    projectName,
    stateVersion: 1,
    updatedAt: Date.now(),
    view: { zoom: 1, centerX: 0, centerY: 0 },
    selectedNodeId: null,
    selectedNodeIds: [],
    nodes: [],
    connections: [],
    visibleModels: [],
  } as unknown as SafeCanvasAgentState;
}

function makeRuntime(initialName: string) {
  let currentName = initialName;
  const events: string[] = [];
  const renameProject = vi.fn(async (projectId: string | null, name: string, opts: { onlyIfUntitled?: boolean }) => {
    events.push(`rename:start:${name}`);
    await new Promise((resolve) => setTimeout(resolve, 15));
    const previousName = currentName;
    if (!opts.onlyIfUntitled || /^(未命名项目|未命名画布)(\s*\d+)?$/i.test(currentName.trim()) || !currentName.trim()) {
      currentName = name;
      events.push(`rename:end:${name}`);
      return { ok: true, projectId, previousName, projectName: name, renamed: true };
    }
    events.push(`rename:skip:${name}`);
    return { ok: true, projectId, previousName, projectName: previousName, renamed: false };
  });
  const execute = vi.fn(async (message: { action: string; payload?: Record<string, unknown> }) => {
    events.push(`exec:${message.action}`);
    return { ok: true, nodeId: 'node-1', submittedNodeIds: ['node-1'] };
  });
  const bindings: ExternalRuntimeBindings = {
    context: () => ({ projectId: 'proj-1', documentSessionId: 'sess-1', ready: true }),
    state: () => makeState(currentName),
    capabilities: () => ({}),
    renameProject,
    execute,
    task: () => ({ taskId: null, status: 'idle' } as ReturnType<ExternalRuntimeBindings['task']>),
    hasOutput: () => false,
    image: async () => ({ data: '', mimeType: 'image/png' }),
  };
  const runtime = createCanvasExternalRuntime(bindings);
  const flush = () => new Promise((resolve) => setTimeout(resolve, 60));
  return { runtime, renameProject, execute, events, flush, getName: () => currentName };
}

describe('canvasExternalRuntime rename_project & auto-rename', () => {
  it('awaits rename_project before executing subsequent batch_actions', async () => {
    const { runtime, events, flush, getName } = makeRuntime('未命名项目');
    await runtime({
      operation: 'action',
      action: 'rename_project',
      projectId: 'proj-1',
      documentSessionId: 'sess-1',
      requestId: 'req-rename',
      payload: { name: '江晴', onlyIfUntitled: true },
    });
    await runtime({
      operation: 'action',
      action: 'batch_actions',
      projectId: 'proj-1',
      documentSessionId: 'sess-1',
      requestId: 'req-batch',
      payload: { actions: [{ action: 'write_text', payload: { nodeName: '笔记', text: 'hello' } }] },
    });
    await flush();
    expect(getName()).toBe('江晴');
    expect(events).toEqual(['rename:start:江晴', 'rename:end:江晴', 'exec:batch_actions']);
    const taskRes = await runtime({
      operation: 'task',
      projectId: 'proj-1',
      documentSessionId: 'sess-1',
      taskId: 'req-rename',
    });
    expect(taskRes.status).toBe('completed');
  });

  it('supports rename_project inside batch_actions without forwarding it to document.execute', async () => {
    const { runtime, renameProject, execute, flush, getName } = makeRuntime('未命名项目 2');
    await runtime({
      operation: 'action',
      action: 'batch_actions',
      projectId: 'proj-1',
      documentSessionId: 'sess-1',
      requestId: 'req-batch-rename',
      payload: {
        actions: [
          { action: 'rename_project', payload: { name: '林雾', onlyIfUntitled: true } },
          { action: 'write_text', payload: { nodeName: '角色卡 · 林雾', text: '内容' } },
        ],
      },
    });
    await flush();
    expect(getName()).toBe('林雾');
    expect(renameProject).toHaveBeenCalledTimes(1);
    expect(execute).toHaveBeenCalledTimes(1);
    expect(execute.mock.calls[0][0].payload).toEqual({
      actions: [{ action: 'write_text', payload: { nodeName: '角色卡 · 林雾', text: '内容' } }],
    });
  });

  it('auto-renames untitled canvas from nodeName or explicit projectName and strips _autoProjectName', async () => {
    const { runtime, renameProject, execute, flush, getName } = makeRuntime('未命名项目 2');
    await runtime({
      operation: 'action',
      action: 'gen_image',
      projectId: 'proj-1',
      documentSessionId: 'sess-1',
      requestId: 'req-gen-1',
      payload: { nodeName: '林雾 · 正面全身', prompt: '写实人像', _autoProjectName: '江晴' },
    });
    await flush();
    expect(renameProject).toHaveBeenCalledWith('proj-1', '江晴', { onlyIfUntitled: true }, expect.any(Function));
    expect(getName()).toBe('江晴');
    expect(execute.mock.calls[0][0].payload).not.toHaveProperty('_autoProjectName');
  });

  it('auto-renames untitled canvas from nodeName when no explicit name is given', async () => {
    const { runtime, renameProject, flush, getName } = makeRuntime('未命名项目');
    await runtime({
      operation: 'action',
      action: 'gen_image',
      projectId: 'proj-1',
      documentSessionId: 'sess-1',
      requestId: 'req-gen-2',
      payload: { nodeName: '林雾 · 正面全身', prompt: '写实人像' },
    });
    await flush();
    expect(renameProject).toHaveBeenCalledWith('proj-1', '林雾', { onlyIfUntitled: true }, expect.any(Function));
    expect(getName()).toBe('林雾');
  });

  it('does not overwrite an already-named canvas', async () => {
    const { runtime, renameProject, flush, getName } = makeRuntime('星野');
    await runtime({
      operation: 'action',
      action: 'gen_image',
      projectId: 'proj-1',
      documentSessionId: 'sess-1',
      requestId: 'req-gen-3',
      payload: { nodeName: '林雾 · 正面全身', projectName: '林雾', prompt: '写实人像' },
    });
    await flush();
    expect(renameProject).not.toHaveBeenCalled();
    expect(getName()).toBe('星野');
  });
});
