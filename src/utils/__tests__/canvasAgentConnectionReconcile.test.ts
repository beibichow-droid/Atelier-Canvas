import { describe, expect, it } from 'vitest';
import { planAgentConnectionReconcile } from '../canvasAgentConnectionReconcile';
import type { SafeCanvasAgentState } from '../canvasAgentBridgeState';

/** 测试只构造 util 实际读取的字段，其余 cast 兜底 */
function state(partial: Partial<SafeCanvasAgentState>): SafeCanvasAgentState {
    return partial as SafeCanvasAgentState;
}

describe('canvasAgentConnectionReconcile', () => {
    it('规划补连：空闲 gen 节点丢失参考连线', () => {
        const s = state({
            selectedNodeIds: [],
            selectedNodeId: null,
            nodes: [
                { id: 'ref-1', type: 'input-image', hasMedia: true, x: 0, y: 0, width: 1, height: 1 },
                { id: 'gen-1', type: 'gen-image', promptPreview: '一只猫', x: 0, y: 0, width: 1, height: 1 },
            ],
            connections: [],
        });
        const plan = planAgentConnectionReconcile(s);
        expect(plan.reconnect).toEqual([{ from: 'ref-1', to: 'gen-1' }]);
    });

    it('已有参考连线时不重复补连', () => {
        const s = state({
            selectedNodeIds: [],
            selectedNodeId: null,
            nodes: [
                { id: 'ref-1', type: 'input-image', hasMedia: true, x: 0, y: 0, width: 1, height: 1 },
                { id: 'gen-1', type: 'gen-image', promptPreview: '一只猫', x: 0, y: 0, width: 1, height: 1 },
            ],
            connections: [{ id: 'c1', from: 'ref-1', to: 'gen-1' }],
        });
        expect(planAgentConnectionReconcile(s).reconnect).toEqual([]);
    });

    it('已有参考线的完成/生成中节点不补连，空闲无提示词节点也不补连', () => {
        const s = state({
            selectedNodeIds: [],
            selectedNodeId: null,
            nodes: [
                { id: 'ref-1', type: 'input-image', hasMedia: true, x: 0, y: 0, width: 1, height: 1 },
                { id: 'gen-1', type: 'gen-image', promptPreview: 'a', hasOutput: true, x: 0, y: 0, width: 1, height: 1 },
                { id: 'gen-2', type: 'gen-image', promptPreview: 'b', isGenerating: true, x: 0, y: 0, width: 1, height: 1 },
                { id: 'gen-3', type: 'gen-image', x: 0, y: 0, width: 1, height: 1 },
            ],
            connections: [
                { id: 'c1', from: 'ref-1', to: 'gen-1' },
                { id: 'c2', from: 'ref-1', to: 'gen-2' },
            ],
        });
        expect(planAgentConnectionReconcile(s).reconnect).toEqual([]);
    });

    it('已出图但完全没参考线时仍补连，只修画布显示', () => {
        const s = state({
            selectedNodeIds: [],
            selectedNodeId: null,
            nodes: [
                { id: 'ref-1', type: 'input-image', hasMedia: true, x: 0, y: 0, width: 1, height: 1 },
                { id: 'gen-done', type: 'gen-image', promptPreview: 'a', hasOutput: true, x: 0, y: 0, width: 1, height: 1 },
            ],
            connections: [],
        });
        expect(planAgentConnectionReconcile(s).reconnect).toEqual([{ from: 'ref-1', to: 'gen-done' }]);
    });

    it('仅对指定 targetNodeIds 补连', () => {
        const s = state({
            selectedNodeIds: [],
            selectedNodeId: null,
            nodes: [
                { id: 'ref-1', type: 'input-image', hasMedia: true, x: 0, y: 0, width: 1, height: 1 },
                { id: 'gen-1', type: 'gen-image', promptPreview: 'a', x: 0, y: 0, width: 1, height: 1 },
                { id: 'gen-2', type: 'gen-image', promptPreview: 'b', x: 0, y: 0, width: 1, height: 1 },
            ],
            connections: [],
        });
        const plan = planAgentConnectionReconcile(s, { targetNodeIds: ['gen-2'] });
        expect(plan.reconnect).toEqual([{ from: 'ref-1', to: 'gen-2' }]);
    });

    it('检测 dangling 与 duplicates', () => {
        const s = state({
            selectedNodeIds: [],
            selectedNodeId: null,
            nodes: [
                { id: 'ref-1', type: 'input-image', hasMedia: true, x: 0, y: 0, width: 1, height: 1 },
                { id: 'gen-1', type: 'gen-image', promptPreview: 'a', x: 0, y: 0, width: 1, height: 1 },
            ],
            connections: [
                { id: 'c1', from: 'ref-1', to: 'gen-1' },
                { id: 'c2', from: 'ref-1', to: 'gen-1' },
                { id: 'c3', from: 'ghost', to: 'gen-1' },
            ],
        });
        const plan = planAgentConnectionReconcile(s);
        expect(plan.duplicates).toEqual(['c2']);
        expect(plan.dangling).toEqual(['c3']);
        expect(plan.reconnect).toEqual([]);
    });

    it('多参考任务按计划补全整组参考连线（图2+图3 → 成品2），而不是只补一条', () => {
        const s = state({
            selectedNodeIds: [],
            selectedNodeId: null,
            nodes: [
                { id: 'ref-2', type: 'input-image', hasMedia: true, x: 0, y: 0, width: 1, height: 1 },
                { id: 'ref-3', type: 'input-image', hasMedia: true, x: 0, y: 0, width: 1, height: 1 },
                { id: 'gen-2', type: 'gen-image', promptPreview: '角色展示', x: 0, y: 0, width: 1, height: 1 },
            ],
            connections: [{ id: 'c1', from: 'ref-2', to: 'gen-2' }],
        });
        const plan = planAgentConnectionReconcile(s, {
            targetNodeIds: ['gen-2'],
            plannedLinksByTarget: new Map([
                ['gen-2', [{ from: 'ref-2', role: 'character' }, { from: 'ref-3', role: 'supplementary' }]],
            ]),
        });
        // 已连的 ref-2 不重复；缺失的 ref-3 补上并带正确 role
        expect(plan.reconnect).toEqual([{ from: 'ref-3', to: 'gen-2', role: 'supplementary' }]);
    });

    it('计划补全不会改已有参考线的完成节点，但会给没线的完成节点和生成中空线节点补连', () => {
        const doneLinked = state({
            selectedNodeIds: [],
            selectedNodeId: null,
            nodes: [
                { id: 'ref-1', type: 'input-image', hasMedia: true, x: 0, y: 0, width: 1, height: 1 },
                { id: 'ref-2', type: 'input-image', hasMedia: true, x: 0, y: 0, width: 1, height: 1 },
                { id: 'gen-done', type: 'gen-image', promptPreview: 'a', hasOutput: true, x: 0, y: 0, width: 1, height: 1 },
            ],
            connections: [{ id: 'c1', from: 'ref-1', to: 'gen-done' }],
        });
        expect(
            planAgentConnectionReconcile(doneLinked, {
                targetNodeIds: ['gen-done'],
                plannedLinksByTarget: new Map([
                    ['gen-done', [{ from: 'ref-1', role: 'style' }, { from: 'ref-2', role: 'character' }]],
                ]),
            }).reconnect,
        ).toEqual([]);

        const doneBare = state({
            selectedNodeIds: [],
            selectedNodeId: null,
            nodes: [
                { id: 'ref-1', type: 'input-image', hasMedia: true, x: 0, y: 0, width: 1, height: 1 },
                { id: 'ref-2', type: 'input-image', hasMedia: true, x: 0, y: 0, width: 1, height: 1 },
                { id: 'gen-done', type: 'gen-image', promptPreview: 'a', hasOutput: true, x: 0, y: 0, width: 1, height: 1 },
            ],
            connections: [],
        });
        expect(
            planAgentConnectionReconcile(doneBare, {
                targetNodeIds: ['gen-done'],
                plannedLinksByTarget: new Map([
                    ['gen-done', [{ from: 'ref-1', role: 'style' }, { from: 'ref-2', role: 'character' }]],
                ]),
            }).reconnect,
        ).toEqual([
            { from: 'ref-1', to: 'gen-done', role: 'style' },
            { from: 'ref-2', to: 'gen-done', role: 'character' },
        ]);

        const running = state({
            selectedNodeIds: [],
            selectedNodeId: null,
            nodes: [
                { id: 'ref-1', type: 'input-image', hasMedia: true, x: 0, y: 0, width: 1, height: 1 },
                { id: 'ref-2', type: 'input-image', hasMedia: true, x: 0, y: 0, width: 1, height: 1 },
                { id: 'gen-run', type: 'gen-image', promptPreview: 'a', isGenerating: true, x: 0, y: 0, width: 1, height: 1 },
            ],
            connections: [],
        });
        expect(
            planAgentConnectionReconcile(running, {
                targetNodeIds: ['gen-run'],
                plannedLinksByTarget: new Map([
                    ['gen-run', [{ from: 'ref-1', role: 'style' }, { from: 'ref-2', role: 'character' }]],
                ]),
            }).reconnect,
        ).toEqual([
            { from: 'ref-1', to: 'gen-run', role: 'style' },
            { from: 'ref-2', to: 'gen-run', role: 'character' },
        ]);
    });

    it('does not wire URL-direct gen_image cards that already carry virtual reference bindings', () => {
        const s = state({
            selectedNodeIds: [],
            selectedNodeId: null,
            nodes: [
                { id: 'ref-1', type: 'input-image', hasMedia: true, x: 0, y: 0, width: 1, height: 1 },
                {
                    id: 'gen-url',
                    type: 'gen-image',
                    promptPreview: '一只猫',
                    generationReferences: [{ nodeId: 'asset-1', role: 'style' }],
                    x: 0, y: 0, width: 1, height: 1,
                },
            ],
            connections: [],
        });
        expect(planAgentConnectionReconcile(s, {
            targetNodeIds: ['gen-url'],
            plannedLinksByTarget: new Map([
                ['gen-url', [{ from: 'ref-1', role: 'style' }]],
            ]),
        }).reconnect).toEqual([]);
        expect(planAgentConnectionReconcile(s).reconnect).toEqual([]);
    });
});
