import { describe, expect, it } from 'vitest';
import { sanitizeAgentChatContent } from '../sanitizeAgentChatContent';

const MJ_PROMPT =
    'a cute round black creature with oversized green eyes, holding an orange pencil in its mouth, fluffy charcoal texture, naive children picture book illustration, creamy yellow background, handmade paper grain --ar 1:1 --v 6.1 --stylize 150 --chaos 5';

describe('sanitizeAgentChatContent', () => {
    it('keeps long Midjourney prompts instead of swallowing the description', () => {
        const source = [
            '## 二、Midjourney 英文提示词',
            '',
            '**推荐版本**',
            '',
            '```text',
            MJ_PROMPT,
            '```',
            '',
            '提示词：儿童绘本风黑色圆滚生物，口衔橙色铅笔 --ar 1:1 --v 6.1 --stylize 100',
        ].join('\n');

        expect(MJ_PROMPT.length).toBeGreaterThan(200);
        const result = sanitizeAgentChatContent(source);
        expect(result).toContain('a cute round black creature with oversized green eyes');
        expect(result).toContain('--ar 1:1 --v 6.1 --stylize 150 --chaos 5');
        expect(result).toContain('提示词：儿童绘本风黑色圆滚生物');
    });

    it('hides model think blocks from the conversation', () => {
        const source = [
            '<think>Analyzing cartoon Sun Wukong image...</think>',
            '',
            '主人物，这个画面是一幅Q版卡通风格的孙悟空形象',
        ].join('\n');
        const result = sanitizeAgentChatContent(source);
        expect(result).toBe('主人物，这个画面是一幅Q版卡通风格的孙悟空形象');
        expect(result).not.toContain('<think>');
        expect(result).not.toContain('Analyzing cartoon');
    });

    it('still strips dumped 执行内容 metadata blocks', () => {
        const source = [
            '## 结果',
            '执行内容：run_generation',
            '完整提示：this should disappear',
            '## 二、提示词',
            MJ_PROMPT,
        ].join('\n');

        const result = sanitizeAgentChatContent(source);
        expect(result).toContain('## 结果');
        expect(result).toContain('## 二、提示词');
        expect(result).toContain('a cute round black creature');
        expect(result).not.toContain('执行内容：');
        expect(result).not.toContain('this should disappear');
    });
});
