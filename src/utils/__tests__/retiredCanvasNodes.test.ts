import { expect, it } from 'vitest';
import type { CanvasNode } from '../../types';
import { normalizeRetiredCanvasNode } from '../retiredCanvasNodes';
import { normalizeCommonNodeTypes } from '../nodeCustomization';
import { QUICK_CONNECT_CONFIG } from '../../config/quickConnectConfig';
import { resolveNodeGroupId } from '../../components/nodes/nodeGroups/nodeGroupMap';

it('removes the workflow node from creation and quick-connect entry points', () => {
    expect(resolveNodeGroupId('harness-node')).toBeNull();
    expect(normalizeCommonNodeTypes(['harness-node', 'text-node'])).not.toContain('harness-node');
    expect(QUICK_CONNECT_CONFIG['harness-node']).toBeUndefined();
    for (const config of Object.values(QUICK_CONNECT_CONFIG)) {
        expect([...(config.input || []), ...(config.output || [])].some(item => item.type === 'harness-node')).toBe(false);
    }
});

it('archives legacy conversation and unsent draft without changing ids or running any workflow', () => {
    const old = { id: 'old', type: 'harness-node', nodeName: 'Harness_1', x: 100, y: 200, width: 460, height: 460,
        prompt: '尚未发送的需求', isGenerating: true, settings: { _executeTrigger: 123, outputContent: '当前输出',
            harness: { messages: [{ role: 'user', text: '生成两个角色' }, { role: 'assistant', text: '角色已准备' }], run: { id: 'run' } } } } as unknown as CanvasNode;
    const original = structuredClone(old);
    const archived = normalizeRetiredCanvasNode(old);
    expect(archived).toMatchObject({ id: old.id, x: 100, y: 200, width: 460, height: 460, type: 'text-node', prompt: '', isGenerating: false });
    expect(archived.settings?.text).toContain('生成两个角色');
    expect(archived.settings?.text).toContain('角色已准备');
    expect(archived.settings?.text).toContain('尚未发送的需求');
    expect(archived.settings).not.toHaveProperty('harness');
    expect(archived.settings).not.toHaveProperty('_executeTrigger');
    expect(old).toEqual(original);
    expect(normalizeRetiredCanvasNode(archived)).toBe(archived);
});

it('leaves generated images, videos, text and the original Agent unchanged', () => {
    for (const type of ['gen-image', 'gen-video', 'text-node', 'custom-agent'] as const) {
        const node = { id: type, type, x: 0, y: 0, width: 250, height: 250, content: 'existing result', settings: { harnessOwnerId: 'old' } };
        expect(normalizeRetiredCanvasNode(node)).toBe(node);
    }
});
