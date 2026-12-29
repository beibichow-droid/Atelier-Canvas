import { describe, expect, it } from 'vitest';
import { extractOpenAiStreamDelta } from '../geminiChatApi';
import { extractResponsesStreamTextDelta, extractResponsesText } from '../webSearchChat';
import { stripChatAgentReasoningMarkup } from '../chatAgentReferenceSemantics';

describe('text-node analysis must not leak model reasoning', () => {
    it('ignores reasoning_content when extracting OpenAI stream deltas', () => {
        expect(
            extractOpenAiStreamDelta({
                choices: [{ delta: { reasoning_content: 'Drafting Chinese prompt for fire skull beast' } }],
            }),
        ).toBe('');
        expect(
            extractOpenAiStreamDelta({
                choices: [{
                    delta: {
                        reasoning_content: 'internal',
                        content: '紫蓝渐变背景上的火焰骷髅小兽',
                    },
                }],
            }),
        ).toBe('紫蓝渐变背景上的火焰骷髅小兽');
    });

    it('falls through empty delta.content to output_text / object content', () => {
        expect(
            extractOpenAiStreamDelta({
                choices: [{ delta: { content: '', role: 'assistant', output_text: '可用正文' } }],
            }),
        ).toBe('可用正文');
        expect(
            extractOpenAiStreamDelta({
                choices: [{ delta: { content: { text: '对象正文' }, role: 'assistant' } }],
            }),
        ).toBe('对象正文');
    });

    it('ignores Responses reasoning_summary_text deltas', () => {
        expect(
            extractResponsesStreamTextDelta({
                type: 'response.reasoning_summary_text.delta',
                delta: 'Drafting Chinese prompt for fire skull beast',
                text: 'Drafting Chinese prompt for fire skull beast',
            }),
        ).toBe('');
        expect(
            extractResponsesStreamTextDelta({
                type: 'response.output_text.delta',
                delta: '火焰骷髅小兽',
            }),
        ).toBe('火焰骷髅小兽');
    });

    it('skips reasoning items when reading a completed Responses payload', () => {
        expect(
            extractResponsesText({
                output: [
                    {
                        type: 'reasoning',
                        content: [{ type: 'reasoning_text', text: 'Drafting Chinese prompt' }],
                    },
                    {
                        type: 'message',
                        content: [{ type: 'output_text', text: '火焰骷髅小兽，3D卡通风格' }],
                    },
                ],
            }),
        ).toBe('火焰骷髅小兽，3D卡通风格');
    });

    it('strips think tags that some gateways mix into content', () => {
        const leaked =
            '<think>**Drafting Chinese prompt for fire skull beast**</think>\n紫蓝渐变背景上的火焰骷髅小兽';
        expect(stripChatAgentReasoningMarkup(leaked)).toBe('紫蓝渐变背景上的火焰骷髅小兽');
        expect(
            extractResponsesText({
                output_text: leaked,
            }),
        ).toBe('紫蓝渐变背景上的火焰骷髅小兽');
    });
});
