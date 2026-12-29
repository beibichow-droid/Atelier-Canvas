import { describe, expect, it } from 'vitest';
import { renderStudioMarkdown, renderStudioMarkdownStreaming, splitStreamingMarkdownBlocks } from '../studioMarkdown';

const SAMPLES = [
    '只加了一个元素：头顶放一颗小草莓。\n\n如果你想要的是下面几种，说一声：\n\n- 爪子捧着草莓\n- 叼在嘴里\n\n- 旁边摆一小堆草莓',
    '# 标题\n\n段落一\n第二行\n\n```ts\nconst a = 1;\n\nconst b = 2;\n```\n\n结尾段落',
    '1. 第一步\n\n2. 第二步\n\n   缩进的续行\n\n> 引用\n\n> 第二段引用\n\n| A | B |\n|---|---|\n\n| 1 | 2 |',
    '~~~\n未闭合的围栏\n\n仍在代码里',
    '<script>bad()</script>\n\n[x](javascript:alert(1))\n\n正常文本',
];

describe('streaming markdown', () => {
    it('renders complete documents exactly like the full renderer', () => {
        for (const sample of SAMPLES) expect(renderStudioMarkdownStreaming(sample)).toBe(renderStudioMarkdown(sample));
    });

    it('never splits inside fenced code, lists, quotes or tables', () => {
        const blocks = splitStreamingMarkdownBlocks(SAMPLES[1]);
        expect(blocks.some(block => block.includes('const a = 1;') && block.includes('const b = 2;'))).toBe(true);
        expect(splitStreamingMarkdownBlocks('- a\n\n- b')).toHaveLength(1);
        expect(splitStreamingMarkdownBlocks('> a\n\n> b')).toHaveLength(1);
        expect(splitStreamingMarkdownBlocks('段落\n\n段落二')).toEqual(['段落\n', '段落二']);
    });

    it('matches the full renderer for every prefix of a streamed reply', () => {
        for (const sample of SAMPLES) {
            for (let end = 1; end <= sample.length; end++) {
                const prefix = sample.slice(0, end);
                expect(renderStudioMarkdownStreaming(prefix), JSON.stringify(prefix)).toBe(renderStudioMarkdown(prefix));
            }
        }
    });

    it('keeps the escaping guarantees of the full renderer', () => {
        const html = renderStudioMarkdownStreaming(SAMPLES[4]);
        expect(html).not.toMatch(/<script|href="javascript:/);
    });
});
