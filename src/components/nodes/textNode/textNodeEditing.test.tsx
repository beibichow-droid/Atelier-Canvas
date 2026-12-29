import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { finalizeTextNodeStorageText, renderTextNodeBodyContent, stabilizeTextNodeToolbarSerialization } from './textNodeRichText';

it('preserves intentional repeated paragraphs and independently formatted inline spans', () => {
    for (const text of ['同一句\n同一句', '# 标题\n标题', '**粗体** 与 *斜体*', '- 同一项\n- 同一项']) {
        expect(finalizeTextNodeStorageText(text)).toBe(text);
    }
    expect(stabilizeTextNodeToolbarSerialization('同一句\n同一句', '同一句')).toBe('同一句\n同一句');
    expect(stabilizeTextNodeToolbarSerialization('正文\n**正文**', '正文')).toBe('**正文**');
});

it('renders supported markdown and blank paragraphs without accepting HTML', () => {
    const html = renderToStaticMarkup(<>{renderTextNodeBodyContent('# 标题\n\n**粗体** 与 *斜体*\n<script>danger()</script>', true, false, true)}</>);
    expect(html).toContain('<h1');
    expect(html).toContain('text-node-blank-line');
    expect(html).toContain('<strong>粗体</strong>');
    expect(html).toContain('<em>斜体</em>');
    expect(html).not.toContain('<script>');
});
