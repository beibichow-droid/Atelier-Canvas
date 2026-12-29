import { expect, it, vi } from 'vitest';
import { extractLocalSkillDocumentText } from '../localSkillDocumentRead';

vi.mock('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url', () => ({
    default: new URL('../../../node_modules/pdfjs-dist/legacy/build/pdf.worker.min.mjs', import.meta.url).href,
}));

import { pdfFixture } from '../../../tests/fixtures/localSkillPdf';

it('uses real PDF text mapping and rejects pages without a text layer', async () => {
    const bytes = pdfFixture();
    const result = await extractLocalSkillDocumentText('中文.pdf', bytes);
    expect(result).toContain('# 第 1 页\n中文');
    expect(result).not.toContain('metadata');
    expect(bytes.byteLength).toBeGreaterThan(0); // worker must not detach callers' buffers
    await expect(extractLocalSkillDocumentText('scan.pdf', pdfFixture(false))).rejects.toThrow('OCR');
});
