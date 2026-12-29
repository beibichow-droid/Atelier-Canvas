import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { LocalSkillDocumentView, localSkillPreviewDocument } from './LocalSkillDocumentView';

describe('home document viewer', () => {
    it('opens Markdown rendered in an isolated frame and offers source mode', () => {
        const html = renderToStaticMarkup(createElement(LocalSkillDocumentView, { file: { kind: 'text', relPath: 'README.md', raw: '# Heading', html: '<h1>Heading</h1>' } }));
        expect(html).toContain('title="Markdown 预览"');
        expect(html).toContain('sandbox=""');
        expect(html).toContain('&lt;h1&gt;Heading&lt;/h1&gt;');
        expect(html).toContain('代码');
    });
    it('opens HTML directly as an isolated preview with a source tab', () => {
        const html = renderToStaticMarkup(createElement(LocalSkillDocumentView, { file: { kind: 'text', relPath: 'index.html', raw: '<script>window.alert(1)</script>', html: '' } }));
        expect(html).toContain('title="HTML 预览"');
        expect(html).toContain('sandbox="allow-scripts"');
        expect(html).not.toContain('<script>');
        expect(html).toContain('代码');
    });
    it('blocks native/parent access and network in preview while allowing inline HTML animation', () => {
        const html = localSkillPreviewDocument('<svg></svg>', false);
        expect(html.indexOf('Content-Security-Policy')).toBeLessThan(html.indexOf('<svg>'));
        expect(html).toContain("script-src 'unsafe-inline'");
        expect(html).toContain("connect-src 'none'");
        expect(localSkillPreviewDocument('<h1>readme</h1>', true)).toContain("script-src 'none'");
    });
});
