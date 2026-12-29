import { expect, it } from 'vitest';
import { renderStudioMarkdown } from '../studioMarkdown';

it('renders external links as source tags with host and hover title', () => {
    const html = renderStudioMarkdown('[Example Docs](https://www.example.com/a)');
    expect(html).toContain('class="studio-source"');
    expect(html).toContain('<span class="studio-source__label">example.com</span>');
    expect(html).toContain('title="Example Docs"');
    expect(html).toContain('rel="noreferrer noopener"');
    expect(renderStudioMarkdown('[x](http://localhost:3000/a)')).not.toContain('studio-source');
});

it('keeps tables and code while escaping raw HTML and executable links', () => {
    const html = renderStudioMarkdown('| A | B |\n|---|---|\n| 1 | 2 |\n\n```html\n<script>bad()</script>\n```\n\n<img src=x onerror="bad()">\n\n[bad](javascript:alert%281%29)\n\n[local](C:/work/index.html)\n\n[good](https://example.com)');
    expect(html).toContain('<table>');
    expect(html).toContain('chat-md-code-card');
    expect(html).toContain('chat-md-code-label');
    expect(html).toContain('>html<');
    expect(html).toContain('<pre><code');
    expect(html).not.toMatch(/<script|<img src=x|href="javascript:/);
    expect(html).toContain('href="C:/work/index.html"');
    expect(html).toContain('href="https://example.com"');
    expect(renderStudioMarkdown('[bad](javascript&#58;alert%281%29)')).not.toContain('<a');
    const local = renderStudioMarkdown('失败 http://asset.localhost/D%3A/cache/thumbnails/preview_local_chat_1792.webp');
    expect(local).toContain('asset.localhost');
    expect(local).not.toContain('<a');
});
