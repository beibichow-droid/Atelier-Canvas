import { describe, expect, it } from 'vitest';
import { getProjectMemoryEvidenceThumbSize } from './projectMemoryEvidenceThumb';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ProjectMemoryEvidencePreview } from '../components/Canvas/projectMemory/ProjectMemoryEvidencePreview';

describe('getProjectMemoryEvidenceThumbSize', () => {
    it('renders text evidence as text and real references as images with descriptive labels', () => {
        const source = { id: 'source', type: 'harness_chat' as const, sourceId: 'message', label: '角色配色参考' };
        const text = renderToStaticMarkup(createElement(ProjectMemoryEvidencePreview, { source }));
        expect(text).toContain('文字来源');
        expect(text).not.toContain('<img');
        const visual = renderToStaticMarkup(createElement(ProjectMemoryEvidencePreview, { source: { ...source, thumbnailUrl: 'https://example.test/reference.png' } }));
        expect(visual).toContain('src="https://example.test/reference.png"');
        expect(visual).toContain('alt="角色配色参考"');
    });
    it('keeps portrait Chat images portrait', () => {
        expect(getProjectMemoryEvidenceThumbSize(1152, 2048)).toEqual({ width: 59, height: 104 });
    });

    it('keeps landscape Chat images landscape', () => {
        expect(getProjectMemoryEvidenceThumbSize(2048, 1152)).toEqual({ width: 112, height: 63 });
    });

    it('uses a compact square for square images and invalid metadata', () => {
        expect(getProjectMemoryEvidenceThumbSize(1024, 1024)).toEqual({ width: 78, height: 78 });
        expect(getProjectMemoryEvidenceThumbSize(0, 0)).toEqual({ width: 66, height: 66 });
    });
});
