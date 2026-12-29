import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import type { InspirationCase, InspirationSource } from './inspirationLibrary';
import { InspirationPreview } from './InspirationPreview';

const source: InspirationSource = { id: 'youmind-seedance', name: 'YouMind Seedance 2.0', repo: 'YouMind-OpenLab/awesome-seedance-2-prompts', model: 'Seedance', kind: 'video', path: 'README_zh.md', format: 'markdown', license: 'CC BY 4.0', enabled: true };
const item: InspirationCase = {
    id: 'youmind-seedance:1', sourceId: source.id, title: '封面案例', description: '', prompt: '完整提示词',
    images: ['https://example.com/cover.jpg'], video: 'https://example.com/clip.mp4', author: 'A', url: 'https://example.com/post', tags: [],
};

it('keeps card image and video URLs off the first paint until the card is on screen', () => {
    const html = renderToStaticMarkup(createElement(InspirationPreview, { item, source }));
    expect(html).not.toContain('cover.jpg');
    expect(html).not.toContain('clip.mp4');
    expect(html).toContain('Seedance');
});

it('loads the opened case immediately', () => {
    const html = renderToStaticMarkup(createElement(InspirationPreview, { item, source, detail: true }));
    expect(html).toContain('clip.mp4');
});
