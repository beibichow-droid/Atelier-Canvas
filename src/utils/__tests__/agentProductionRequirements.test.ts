import { afterEach, describe, expect, it, vi } from 'vitest';
import { parseGenerationQuantity } from '../chatAgentCreativeIntent';
import { resolveAgentExpectedGenCount } from '../canvasAgentTruthCheck';
import { canvasProductionAutoContinues, CANVAS_PRODUCTION_PERMISSION_LS_KEY } from '../canvasProductionPermission';
import { executeAgentTool } from '../../services/canvasChatAgent.service';
import { buildCanvasAgentCapabilities } from '../../config/canvasAgentCapabilities';

const request = '帮我按照这个图三海报的内容，帮我设计一个类似的画面的海报，是图一角色+图二精灵的这种，然后我需要画面风格和参考图一样，然后游戏名叫这岛有幻兽，然后我需要三张，画面内容排版不一样的那种，但是和图三的海报差不多，然后注意那个抖音的号不要出现在画面中，其他文案你帮我设计一下就行';

describe('生产要求优先级', () => {
    afterEach(() => vi.unstubAllGlobals());
    it.each([
        [request, 3],
        ['设计一个类似海报，我需要3张', 3],
        ['参考这三张图，设计一张有两个角色的海报', 1],
        ['用这两张参考图做一个UI', 1],
        ['做三张，不对，改成一张就行', 1],
        ['先做一张样稿确认，之后再做三张', 1],
    ])('从自然需求提取实际成品数量：%s', (text, expected) => {
        expect(parseGenerationQuantity(text)).toBe(expected);
    });
    it('用户三张不被旧计划一张覆盖，也不被附件数量扩大', () => {
        expect(resolveAgentExpectedGenCount({ userText: request, chatImageCount: 6, planGenQuantities: [1] }).expected).toBe(3);
        expect(resolveAgentExpectedGenCount({ userText: '继续', chatImageCount: 3, planGenQuantities: [2] }).expected).toBe(2);
    });
    it('错误的一张计划返回纠正要求，不保存为可执行计划', async () => {
        const notify = vi.fn();
        const runtime = { userText: request, loopMode: 'execute' } as NonNullable<Parameters<typeof executeAgentTool>[12]>;
        const projectRuntime = { current: null, planningRequired: false, notify } as NonNullable<Parameters<typeof executeAgentTool>[11]>;
        const bridge = { getState: vi.fn(), getCapabilities: buildCanvasAgentCapabilities, executeAction: vi.fn() };
        const args = { name: '三张海报', goal: request, tasks: [{ id: 'poster', title: '生成一张海报', quantity: 1 }] };
        const rejected = await executeAgentTool(bridge, 'upsert_creative_project_plan', args, { auto: true }, '', '', undefined, undefined, undefined, undefined, undefined, projectRuntime, runtime);
        expect(rejected.content).toContain('generation_quantity_mismatch');
        expect(notify).not.toHaveBeenCalled();
        const accepted = await executeAgentTool(bridge, 'upsert_creative_project_plan', { ...args, tasks: [{ id: 'posters', title: '生成三张不同构图海报', quantity: 3 }] }, { auto: true }, '', '', undefined, undefined, undefined, undefined, undefined, projectRuntime, runtime);
        expect(accepted.ok).toBe(true);
        expect(notify).toHaveBeenCalledWith(expect.objectContaining({ tasks: [expect.objectContaining({ quantity: 3, status: 'approved' })] }));
    });
    it.each(['production', 'studio'] as const)('自动档 %s 不再弹常规下一步，删除确认保留', async (profile) => {
        vi.stubGlobal('localStorage', { getItem: (key: string) => key === CANVAS_PRODUCTION_PERMISSION_LS_KEY ? profile : null });
        const ask = vi.fn(async () => 'yes');
        const runtime = { userText: request, loopMode: 'execute', askPolicy: 'must_not_ask' } as NonNullable<Parameters<typeof executeAgentTool>[12]>;
        const bridge = { getState: vi.fn(), getCapabilities: buildCanvasAgentCapabilities, executeAction: vi.fn() };
        const args = { question: '是否继续生成下一张？', choiceType: 'design_direction', choices: [{ id: 'yes', label: '继续' }, { id: 'no', label: '停止' }] };
        const result = await executeAgentTool(bridge, 'ask_user_choice', args, { auto: true }, '', '', ask, 'choice', undefined, undefined, undefined, undefined, runtime);
        expect(result.content).toContain('automatic_execution_authorized');
        expect(ask).not.toHaveBeenCalled();
        await executeAgentTool(bridge, 'ask_user_choice', { ...args, question: '确认删除旧节点？', choiceType: 'confirm_action' }, { auto: true }, '', '', ask, 'delete', undefined, undefined, undefined, undefined, runtime);
        expect(ask).toHaveBeenCalledOnce();
    });
    it('自动档跳过 Skill 方向问答，门禁亮着时才弹卡', async () => {
        vi.stubGlobal('localStorage', { getItem: (key: string) => key === CANVAS_PRODUCTION_PERMISSION_LS_KEY ? 'studio' : null });
        const ask = vi.fn(async () => 'A');
        const args = {
            question: '请选择封面视觉方向',
            choiceType: 'skill_direction',
            choices: [
                { id: 'A', label: '温暖绘本封面风' },
                { id: 'B', label: '独立生活杂志风' },
                { id: 'C', label: '复古晚安黑胶封装风' },
            ],
        };
        const skipped = await executeAgentTool(
            { getState: vi.fn(), getCapabilities: buildCanvasAgentCapabilities, executeAction: vi.fn() },
            'ask_user_choice',
            args,
            { auto: true },
            '',
            '',
            ask,
            'choice',
            undefined,
            undefined,
            undefined,
            undefined,
            { userText: '帮我给这个画面设计封面海报', loopMode: 'execute', askPolicy: 'must_not_ask' } as NonNullable<Parameters<typeof executeAgentTool>[12]>,
        );
        expect(skipped.content).toContain('automatic_execution_authorized');
        expect(ask).not.toHaveBeenCalled();

        const gated = await executeAgentTool(
            { getState: vi.fn(), getCapabilities: buildCanvasAgentCapabilities, executeAction: vi.fn() },
            'ask_user_choice',
            args,
            { auto: true },
            '',
            '',
            ask,
            'choice',
            undefined,
            undefined,
            undefined,
            undefined,
            {
                userText: '帮我给这个画面设计封面海报',
                loopMode: 'execute',
                askPolicy: 'may_ask',
                skillDirectionGateActive: true,
                skillDirectionResolved: false,
            } as NonNullable<Parameters<typeof executeAgentTool>[12]>,
        );
        expect(gated.ok).toBe(true);
        expect(gated.content).not.toContain('automatic_execution_authorized');
        expect(ask).toHaveBeenCalledOnce();
    });
    it('自动权限不覆盖用户先看方案、手动选择或只分析的要求', () => {
        expect(canvasProductionAutoContinues('studio', request)).toBe(true);
        expect(canvasProductionAutoContinues('studio', '先给我三个方案让我选，确认后再生成')).toBe(false);
        expect(canvasProductionAutoContinues('production', '暂不生成，先看方案')).toBe(false);
        expect(canvasProductionAutoContinues('preview', request)).toBe(false);
        expect(canvasProductionAutoContinues('supervised', request)).toBe(false);
    });
});
