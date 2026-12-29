import { describe, expect, it } from 'vitest';
import {
    agentModelCanViewImages,
    clampAskChoices,
    decideCanvasAgentAsk,
    extractMissingCanvasConstraints,
    filterCanvasAgentToolCalls,
    formatCanvasAgentLlmControlBlock,
    formatAgentDeliverablePlanNudge,
    formatContentGroundedAskRule,
    formatInquireGateNudge,
    isCanvasAgentGenerateCall,
    resolveCanvasAgentToolChoice,
    resolveCanvasAgentVendorControl,
    shouldRetryAgentCompletionForVendor,
} from '../chatAgentLlmControl';
import { convertChatToolsToResponsesTools, stripUnsupportedChatToolSchema } from '../webSearchChat';

it.each(['deepseek-flash', 'deepseek/deepseek-flash', 'deepseek-v4.1-flash', 'deepseek-v4.1-flash-1214', 'deepseek-v4-flash-vision-exp', 'deepseek-v4-flash-official'])('recognizes Flash image input: %s', model => {
    expect(agentModelCanViewImages(model)).toBe(true);
});

it.each(['deepseek-chat', 'deepseek-reasoner', 'deepseek-v4-pro'])('does not enable images for text-only DeepSeek models: %s', model => {
    expect(agentModelCanViewImages(model)).toBe(false);
});

describe('decideCanvasAgentAsk', () => {
    it('does not ask in auto mode', () => {
        const decision = decideCanvasAgentAsk({
            askMode: 'auto',
            userText: '做一张海报',
            hasReferences: true,
        });
        expect(decision.shouldAsk).toBe(false);
    });

    it('does not force a question after looking at attachments', () => {
        const decision = decideCanvasAgentAsk({
            askMode: 'inquire',
            userText: '按这张出海报',
            hasReferences: true,
        });
        expect(decision.shouldAsk).toBe(false);
        expect(decision.trigger).toBe('reference_analysis');
    });

    it('does not force a question when the brief already names count and ratio', () => {
        const decision = decideCanvasAgentAsk({
            askMode: 'inquire',
            userText: '做 3 张 1:1 的水彩咖啡门店物料',
            hasReferences: false,
        });
        expect(decision.shouldAsk).toBe(false);
        expect(decision.trigger).toBeUndefined();
    });

    it('asks for model confirmation on a premium tie', () => {
        const decision = decideCanvasAgentAsk({
            askMode: 'inquire',
            userText: '生成一张图 16:9 赛博风格海报',
            hasReferences: false,
            needsCostConfirm: true,
        });
        expect(decision.trigger).toBe('cost_divergence');
    });

    it('respects 直接生成', () => {
        expect(decideCanvasAgentAsk({
            askMode: 'inquire',
            userText: '直接生成一张海报',
            hasReferences: true,
        }).shouldAsk).toBe(false);
    });
});

describe('extractMissingCanvasConstraints', () => {
    it('flags missing ratio and style on a short brief', () => {
        expect(extractMissingCanvasConstraints('做一张海报')).toEqual(
            expect.arrayContaining(['ratio', 'style']),
        );
    });

    it('keeps specified ratio and style out of the missing list', () => {
        expect(extractMissingCanvasConstraints('竖版水彩海报')).not.toEqual(
            expect.arrayContaining(['ratio', 'style']),
        );
    });

    it('does not treat ratio as missing when a source image can snap', () => {
        expect(extractMissingCanvasConstraints('做一张海报', { hasSourceSnap: true })).not.toEqual(
            expect.arrayContaining(['ratio']),
        );
    });
});

describe('filterCanvasAgentToolCalls', () => {
    const inspect = (call: { name: string; action?: string; payload?: Record<string, unknown> }) => call;

    it('drops generate-only while inquire gate is still open', () => {
        const result = filterCanvasAgentToolCalls(
            [{ name: 'execute_canvas_action', action: 'gen_image' }],
            inspect,
            { askMode: 'inquire', inquireGateActive: true },
        );
        expect(result.kept).toHaveLength(0);
        expect(result.dropped).toHaveLength(1);
        expect(result.violations[0]?.rule).toBe('inquire_must_ask_first');
    });

    it('drops generate when inquire asks in the same turn', () => {
        const result = filterCanvasAgentToolCalls(
            [
                { name: 'ask_user_choice' },
                { name: 'execute_canvas_action', action: 'run_generation' },
            ],
            inspect,
            { askMode: 'inquire', inquireGateActive: true },
        );
        expect(result.kept.map((item) => item.name)).toEqual(['ask_user_choice']);
        expect(result.dropped).toHaveLength(1);
        expect(result.violations[0]?.rule).toBe('no_ask_while_generating');
    });

    it('drops ask and keeps generate in auto mode', () => {
        const result = filterCanvasAgentToolCalls(
            [
                { name: 'ask_user_choice' },
                { name: 'execute_canvas_action', action: 'gen_image' },
            ],
            inspect,
            { askMode: 'auto' },
        );
        expect(result.kept.map((item) => item.action)).toEqual(['gen_image']);
    });

    it('detects nested batch generation', () => {
        expect(isCanvasAgentGenerateCall({
            name: 'execute_canvas_action',
            action: 'batch_actions',
            payload: { actions: [{ action: 'create_node', type: 'gen-image' }] },
        })).toBe(true);
    });
});

describe('vendor control', () => {
    it('downgrades Gemini tool_choice=required and disables parallel calls', () => {
        const vendor = resolveCanvasAgentVendorControl('gemini-3.5-flash');
        expect(vendor.allowToolChoiceRequired).toBe(false);
        expect(vendor.parallelToolCalls).toBe(false);
        expect(resolveCanvasAgentToolChoice('google/gemini-3.1-pro', 'required')).toBe('auto');
        expect(resolveCanvasAgentToolChoice('claude-opus-4-8', 'required')).toBe('required');
    });

    it('strips DeepSeek tool schema extensions and downgrades required tool_choice', () => {
        const vendor = resolveCanvasAgentVendorControl('deepseek-flash');
        expect(vendor.stripExtendedSchema).toBe(true);
        expect(vendor.allowToolChoiceRequired).toBe(false);
        expect(resolveCanvasAgentToolChoice('deepseek-v4-flash-official', 'required')).toBe('auto');
        expect(resolveCanvasAgentToolChoice('DeepSeek Flash 官', 'required')).toBe('auto');
    });

    it('strips extended tool schema for every chat model family', () => {
        expect(resolveCanvasAgentVendorControl('claude-opus-4-8').stripExtendedSchema).toBe(true);
        expect(resolveCanvasAgentVendorControl('gpt-5.6-sol').stripExtendedSchema).toBe(true);
        expect(resolveCanvasAgentVendorControl('gemini-3.5-flash').stripExtendedSchema).toBe(true);
    });

    it('retries only vendor schema / tool_choice 400s', () => {
        expect(shouldRetryAgentCompletionForVendor('invalid argument: additionalProperties')).toBe(true);
        expect(shouldRetryAgentCompletionForVendor('Agent API 错误: 401')).toBe(false);
    });
});

describe('ask cards', () => {
    it('clamps choices to 5', () => {
        expect(clampAskChoices(['a', 'b', 'c', 'd', 'e', 'f', 'g'])).toEqual(['a', 'b', 'c', 'd', 'e']);
    });

    it('asks with cards on vague quality feedback', () => {
        const decision = decideCanvasAgentAsk({
            askMode: 'inquire',
            userText: '感觉没有质感',
            hasReferences: false,
        });
        expect(decision.shouldAsk).toBe(true);
        expect(decision.trigger).toBe('clarify_request');
        expect(formatInquireGateNudge('clarify_request')).toContain('禁止只回文字追问');
        expect(formatContentGroundedAskRule()).toContain('禁止再问画幅');
        expect(formatContentGroundedAskRule()).toContain('禁止问平台投放');
    });

    it('specializes the inquire nudge for references', () => {
        expect(formatInquireGateNudge('reference_analysis')).toContain('rationale');
        expect(formatInquireGateNudge('reference_analysis')).toContain('Already decided');
        expect(formatInquireGateNudge('reference_analysis')).toContain('提问必须先认内容');
        expect(formatInquireGateNudge('reference_analysis', '卡通头像生成')).toContain('Skill「卡通头像生成」');
        expect(formatInquireGateNudge('reference_analysis', '卡通头像生成')).toContain('skill_direction');
        expect(formatInquireGateNudge()).toContain('已在内部定稿');
        expect(formatContentGroundedAskRule()).toContain('已在内部定稿');
        expect(formatCanvasAgentLlmControlBlock({
            askMode: 'inquire',
            inquireGateActive: true,
            decision: decideCanvasAgentAsk({
                askMode: 'inquire',
                userText: '参考这张',
                hasReferences: true,
            }),
        })).toContain('用户已选择问询');
    });

    it('asks the model to plan a set before writing prompts', () => {
        expect(formatAgentDeliverablePlanNudge({
            askMode: 'inquire',
            userText: '给这个产品设计一套电商详情页，我需要5张，风格一致',
            hasPixelFacts: true,
        })).toMatch(/5 次 gen_image|5 张/);
        expect(formatAgentDeliverablePlanNudge({
            askMode: 'auto',
            userText: '给这个产品设计一套电商详情页，我需要5张',
            hasPixelFacts: true,
        })).toContain('不要提问');
        expect(formatAgentDeliverablePlanNudge({
            askMode: 'inquire',
            userText: '给这个产品设计一套电商详情页',
        })).toContain('rationale');
        expect(formatAgentDeliverablePlanNudge({
            askMode: 'auto',
            userText: '制作三种类似风格的邀请函',
            hasPixelFacts: true,
        })).toContain('由分析得出');
    });
});

describe('stripUnsupportedChatToolSchema', () => {
    it('drops additionalProperties and item bounds before Chat / Responses send', () => {
        const stripped = stripUnsupportedChatToolSchema({
            type: 'object',
            additionalProperties: false,
            properties: {
                memoryIds: { type: 'array', items: { type: 'string' }, minItems: 1, maxItems: 8 },
            },
        });
        expect(stripped).toEqual({
            type: 'object',
            properties: {
                memoryIds: { type: 'array', items: { type: 'string' } },
            },
        });
        const responses = convertChatToolsToResponsesTools([
            {
                type: 'function',
                function: {
                    name: 'report_memory_usage',
                    parameters: {
                        type: 'object',
                        additionalProperties: false,
                        properties: { memoryIds: { type: 'array', minItems: 1 } },
                    },
                },
            },
        ]);
        expect(responses[0]).toMatchObject({
            type: 'function',
            name: 'report_memory_usage',
            parameters: {
                type: 'object',
                properties: { memoryIds: { type: 'array' } },
            },
        });
    });
});
