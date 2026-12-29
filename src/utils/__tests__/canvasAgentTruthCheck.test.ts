import { describe, expect, it } from 'vitest';
import {
    buildCanvasTruthShortfallRepair,
    capBatchActionsToGenerationQuota,
    countCanvasStartedGenNodes,
    resolveAgentExpectedGenCount,
} from '../canvasAgentTruthCheck';
import type { SafeCanvasAgentState } from '../canvasAgentBridgeState';

function state(partial: Partial<SafeCanvasAgentState>): SafeCanvasAgentState {
    return partial as SafeCanvasAgentState;
}

describe('resolveAgentExpectedGenCount', () => {
    it('显式数字优先（生成 3 张）', () => {
        const r = resolveAgentExpectedGenCount({ userText: '帮我生成 3 张古风少女立绘', chatImageCount: 0 });
        expect(r.expected).toBe(3);
        expect(r.hasGenerationGoal).toBe(true);
    });

    it('reads 3件 from a confirmed story-spread option', () => {
        const r = resolveAgentExpectedGenCount({
            userText: '绘本系列跨页（3件）',
            chatImageCount: 1,
        });
        expect(r.expected).toBe(3);
        expect(r.hasGenerationGoal).toBe(true);
    });

    it('附件数推导批量（3 张附件）', () => {
        const r = resolveAgentExpectedGenCount({ userText: '每张附件都生成', chatImageCount: 3 });
        expect(r.expected).toBe(3);
        expect(r.hasGenerationGoal).toBe(true);
    });

    it('创作计划 generation 任务 quantity 求和', () => {
        const r = resolveAgentExpectedGenCount({
            userText: '做一套角色素材',
            chatImageCount: 0,
            planGenQuantities: [3, 2, 1],
        });
        expect(r.expected).toBe(6);
        expect(r.hasGenerationGoal).toBe(true);
    });

    it('一套海报 + 一套落地页拆成两条生成任务', () => {
        const r = resolveAgentExpectedGenCount({
            userText: '帮我做一套海报和一套落地页',
            chatImageCount: 1,
        });
        expect(r.expected).toBe(2);
        expect(r.hasGenerationGoal).toBe(true);
    });

    it('二阶段只要电商详情页、没写张数，按画布一行而不是 1 张', () => {
        const r = resolveAgentExpectedGenCount({
            userText: '感觉这套不够逼格，我需要那种电商详情页的那种',
            chatImageCount: 1,
        });
        expect(r.expected).toBe(5);
        expect(r.hasGenerationGoal).toBe(true);
    });

    it('详情页里顺口的 2 张按画布一行抬到 5，说死的 2 张保持 2', () => {
        expect(resolveAgentExpectedGenCount({
            userText: '给这个产品设计一套电商详情页，先交 2 张',
            chatImageCount: 0,
        }).expected).toBe(5);
        expect(resolveAgentExpectedGenCount({
            userText: '电商详情页只要 2 张',
            chatImageCount: 0,
        }).expected).toBe(2);
    });

    it('纯问答无生成目标', () => {
        const r = resolveAgentExpectedGenCount({ userText: '这张图怎么样', chatImageCount: 0 });
        expect(r.expected).toBe(1);
        expect(r.hasGenerationGoal).toBe(false);
    });

    it('用户说只做一张时，不按 3 张附件扩成 3 张', () => {
        const r = resolveAgentExpectedGenCount({
            userText: '参考图一配色、图二角色、图三构图，做一张就行',
            chatImageCount: 3,
            planGenQuantities: [3],
        });
        expect(r.expected).toBe(1);
        expect(r.hasGenerationGoal).toBe(true);
    });

    it('制作三种邀请函按分析件数要 3 张', () => {
        const r = resolveAgentExpectedGenCount({
            userText: '帮我给图一和图二的人物，参考图三的样式，制作三种类似风格的邀请函，然后文案在图四里面的',
            chatImageCount: 4,
        });
        expect(r.expected).toBe(3);
        expect(r.hasGenerationGoal).toBe(true);
    });

    it('对话延续「再来四种」按本轮口语件数', () => {
        const r = resolveAgentExpectedGenCount({
            userText: '蜡笔小新的帮我再来四种风格',
            chatImageCount: 0,
        });
        expect(r.expected).toBe(4);
        expect(r.hasGenerationGoal).toBe(true);
    });

    it('用户说后面三张时，4 张附件也不扩成 4', () => {
        const r = resolveAgentExpectedGenCount({
            userText: '帮我设计后面三张角色的商店页图片，后面三张主题分别是小岛建设、海岛探险、副本作战',
            chatImageCount: 4,
        });
        expect(r.expected).toBe(3);
    });
});

describe('countCanvasStartedGenNodes', () => {
    it('只统计已启动的 gen 节点', () => {
        const s = state({
            nodes: [
                { id: 'g1', type: 'gen-image', isGenerating: true, x: 0, y: 0, width: 1, height: 1 },
                { id: 'g2', type: 'gen-image', hasOutput: true, x: 0, y: 0, width: 1, height: 1 },
                { id: 'g3', type: 'gen-image', errorMsg: '失败', x: 0, y: 0, width: 1, height: 1 },
                { id: 'g4', type: 'gen-image', x: 0, y: 0, width: 1, height: 1 }, // idle 不计
                { id: 'i1', type: 'input-image', hasMedia: true, x: 0, y: 0, width: 1, height: 1 },
            ],
        });
        const r = countCanvasStartedGenNodes(s);
        expect(r.count).toBe(3);
        expect(r.ids).toEqual(['g1', 'g2', 'g3']);
    });
});

describe('buildCanvasTruthShortfallRepair', () => {
    it('生成强制续跑提示', () => {
        const text = buildCanvasTruthShortfallRepair(3, 1, ['g1']);
        expect(text).toContain('目标约 3 个生成');
        expect(text).toContain('还差 2 个');
        expect(text).toContain('禁止用文字收尾');
    });
});

describe('capBatchActionsToGenerationQuota', () => {
    it('keeps 3 of 4 run_generation steps', () => {
        const actions = [1, 2, 3, 4].map((n) => ({
            action: 'run_generation',
            payload: { nodeId: `g${n}` },
        }));
        const capped = capBatchActionsToGenerationQuota(actions, 3);
        expect(capped).toHaveLength(3);
        expect((capped[2] as { payload: { nodeId: string } }).payload.nodeId).toBe('g3');
    });

    it('keeps reference creates and caps gen-image creates', () => {
        const actions = [
            { action: 'create_node', payload: { type: 'input-image', imageIndex: 1 } },
            { action: 'create_node', payload: { type: 'gen-image', run: true, prompt: 'a' } },
            { action: 'create_node', payload: { type: 'gen-image', run: true, prompt: 'b' } },
            { action: 'create_node', payload: { type: 'gen-image', run: true, prompt: 'c' } },
            { action: 'create_node', payload: { type: 'gen-image', run: true, prompt: 'd' } },
        ];
        const capped = capBatchActionsToGenerationQuota(actions, 3);
        expect(capped).toHaveLength(4);
        expect(
            (capped as Array<{ payload: { type: string } }>).filter((row) => row.payload.type === 'gen-image'),
        ).toHaveLength(3);
    });

    it('keeps 3 creates and 3 runs when the model packs 4 of each', () => {
        const actions = [
            ...[1, 2, 3, 4].map((n) => ({
                action: 'create_node',
                payload: { type: 'gen-image', prompt: `p${n}` },
            })),
            { action: 'connect_nodes', payload: { from: 'r1', to: 'NEW_NODE_1' } },
            ...[1, 2, 3, 4].map((n) => ({
                action: 'run_generation',
                payload: { nodeId: `NEW_NODE_${n}` },
            })),
        ];
        const capped = capBatchActionsToGenerationQuota(actions, 3) as Array<{
            action: string;
            payload: { type?: string; nodeId?: string };
        }>;
        expect(capped.filter((row) => row.action === 'create_node')).toHaveLength(3);
        expect(capped.filter((row) => row.action === 'connect_nodes')).toHaveLength(1);
        expect(capped.filter((row) => row.action === 'run_generation')).toHaveLength(3);
        expect(capped.find((row) => row.payload.nodeId === 'NEW_NODE_4')).toBeUndefined();
    });
});
