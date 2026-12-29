import { describe, expect, it } from 'vitest';
import {
    buildChatAgentContextLog,
    buildSessionContextLogPrompt,
    CHAT_AGENT_CONTEXT_LOG_MAX_CHARS,
} from '../chatAgentContextLog';
import type { ChatAgentToolStep } from '../../types';

function makeStep(partial: Partial<ChatAgentToolStep>): ChatAgentToolStep {
    return {
        id: 's1',
        tool: 'execute_canvas_action',
        action: 'create_node',
        summary: '',
        ok: true,
        ...partial,
    };
}

const generationStep = (partial: Partial<ChatAgentToolStep>): ChatAgentToolStep =>
    makeStep({
        tool: 'execute_canvas_action',
        action: 'run_generation',
        summary: '已提交生成',
        targetNodeId: 'gen-1',
        submittedNodeIds: ['gen-1'],
        generation: {
            nodeId: 'gen-1',
            title: 'MONDAY 风格海报',
            prompt: '参考图2角色的 MONDAY 海报，粗黑描边…',
            status: 'submitted',
            referenceIndexes: [1, 2],
            referenceRoles: ['style', 'character'],
        },
        ...partial,
    });

describe('buildChatAgentContextLog', () => {
    it('builds anchors from generation receipts and input-image creation order', () => {
        const steps: ChatAgentToolStep[] = [
            makeStep({ summary: '创建 插入图片：图1.png', targetNodeId: 'in-1' }),
            makeStep({ summary: '创建 插入图片：图2.png', targetNodeId: 'in-2' }),
            generationStep({}),
        ];
        const log = buildChatAgentContextLog({
            userText: '参考图一的画面，给图二的角色设计海报',
            toolSteps: steps,
            attachmentNames: ['a.png', 'b.png'],
        });
        expect(log).toContain('主体/角色锚点');
        expect(log).toContain('图2 （b.png） → node in-2');
        expect(log).toContain('风格/画面锚点');
        expect(log).toContain('图1 （a.png） → node in-1');
        expect(log).toContain('最近成品');
        expect(log).toContain('node gen-1');
        expect(log).toContain('图2(角色/主体)');
    });

    it('keeps previous anchors when the continuation turn creates no new input-image nodes', () => {
        const previous = buildChatAgentContextLog({
            userText: '参考图一的画面，给图二的角色设计海报',
            toolSteps: [
                makeStep({ summary: '创建 插入图片：图1.png', targetNodeId: 'in-1' }),
                makeStep({ summary: '创建 插入图片：图2.png', targetNodeId: 'in-2' }),
                generationStep({}),
            ],
        });
        const next = buildChatAgentContextLog({
            userText: '再参考这个画面帮我设计一个类似的',
            toolSteps: [generationStep({ targetNodeId: 'gen-2', generation: { ...generationStep({}).generation!, nodeId: 'gen-2' } })],
            previousLog: previous,
        });
        // 延续轮没有新锚点时，旧的主体/风格锚点必须保留，否则模型不知道谁是主体
        expect(next).toContain('主体/角色锚点');
        expect(next).toContain('node in-2');
        expect(next).toContain('风格/画面锚点');
        expect(next).toContain('node in-1');
        expect(next).toContain('最近成品');
        expect(next).toContain('gen-2');
    });

    it('accumulates demands and choices across turns instead of overwriting', () => {
        const previous = buildChatAgentContextLog({
            userText: '给图二的角色设计一张海报',
            toolSteps: [
                makeStep({ summary: '创建 插入图片：图2.png', targetNodeId: 'in-2' }),
                generationStep({}),
            ],
            confirmedChoices: [{ selectedId: 'A', label: '科技风拼贴' }],
        });
        const next = buildChatAgentContextLog({
            userText: '改成竖版绿幕，中间留空',
            toolSteps: [
                makeStep({ summary: '创建 插入图片：图1.png', targetNodeId: 'in-1' }),
                generationStep({
                    targetNodeId: 'gen-2',
                    generation: { ...generationStep({}).generation!, nodeId: 'gen-2', title: '绿幕UI' },
                }),
            ],
            confirmedChoices: [{ selectedId: 'C', label: '环绕徽章 + 顶部名字牌' }],
            previousLog: previous,
        });
        // 自会话开始累积：第一轮需求不能丢
        expect(next).toContain('给图二的角色设计一张海报');
        expect(next).toContain('改成竖版绿幕，中间留空');
        expect(next).toContain('第1轮需求');
        expect(next).toContain('最近需求');
        // 已确认选择累积
        expect(next).toContain('科技风拼贴');
        expect(next).toContain('环绕徽章 + 顶部名字牌');
        expect(next).toMatch(/- 已确认：科技风拼贴；环绕徽章 \+ 顶部名字牌/);
        // 历代成品累积（旧 gen-1 + 新 gen-2）
        expect(next).toContain('gen-1');
        expect(next).toContain('gen-2');
    });

    it('collapses early demands into a summary when many turns accumulated', () => {
        let log = buildChatAgentContextLog({ userText: '需求A：初始海报' });
        for (const t of ['需求B：改为绿色调', '需求C：加角色台词框', '需求D：竖版留空', '需求E：重画背景', '需求F：最终版微调']) {
            log = buildChatAgentContextLog({ userText: t, previousLog: log });
        }
        // 超过明细上限后，最早的被压缩成概要，最近几轮保留明细
        expect(log).toContain('早期');
        expect(log).toContain('需求A：初始海报');
        expect(log).toContain('需求F：最终版微调');
    });

    it('caps the log length', () => {
        const longText = '需'.repeat(6000);
        const log = buildChatAgentContextLog({
            userText: longText,
            toolSteps: [],
        });
        expect(log.length).toBeLessThanOrEqual(CHAT_AGENT_CONTEXT_LOG_MAX_CHARS + 1);
    });

    it('returns empty prompt wrapper when log is missing', () => {
        expect(buildSessionContextLogPrompt(undefined)).toBe('');
        expect(buildSessionContextLogPrompt('   ')).toBe('');
        expect(buildSessionContextLogPrompt('# x')).toContain('会话上下文日志');
    });
});
