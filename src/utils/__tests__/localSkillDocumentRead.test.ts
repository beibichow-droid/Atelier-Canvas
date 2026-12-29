import { describe, expect, it } from 'vitest';
import JSZip from 'jszip';
import * as XLSX from 'xlsx';
import {
    extractLocalSkillDocumentText,
    isLocalSkillDocumentFile,
} from '../localSkillDocumentRead';

describe('localSkillDocumentRead', () => {
    it('recognizes office and WPS extensions', () => {
        expect(isLocalSkillDocumentFile('视频分析数据.xlsx')).toBe(true);
        expect(isLocalSkillDocumentFile('a.wpx')).toBe(true);
        expect(isLocalSkillDocumentFile('notes.wps')).toBe(true);
        expect(isLocalSkillDocumentFile('brief.pdf')).toBe(true);
        expect(isLocalSkillDocumentFile('readme.md')).toBe(false);
    });

    it('extracts xlsx shared strings as a table', async () => {
        const zip = new JSZip();
        zip.file('[Content_Types].xml', '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/></Types>');
        zip.file('xl/_rels/workbook.xml.rels', '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>');
        zip.file(
            'xl/sharedStrings.xml',
            `<?xml version="1.0"?><sst><si><t>培育</t></si><si><t>这岛有幻兽</t></si></sst>`,
        );
        zip.file(
            'xl/workbook.xml',
            `<?xml version="1.0"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="数据" sheetId="1" r:id="rId1"/></sheets></workbook>`,
        );
        zip.file(
            'xl/worksheets/sheet1.xml',
            `<?xml version="1.0"?><worksheet><sheetData><row r="1">
              <c r="A1" t="s"><v>0</v></c>
              <c r="B1" t="s"><v>1</v></c>
              </row><row r="2"><c r="A2"><v>42</v></c></row>
            </sheetData></worksheet>`,
        );
        const bytes = await zip.generateAsync({ type: 'uint8array' });
        const text = await extractLocalSkillDocumentText('分析.xlsx', bytes);
        expect(text).toContain('# 数据');
        expect(text).toContain('培育');
        expect(text).toContain('这岛有幻兽');
        expect(text).toContain('42');
    });

    it('extracts docx paragraph text', async () => {
        const zip = new JSZip();
        zip.file(
            'word/document.xml',
            `<?xml version="1.0"?><w:document><w:p><w:r><w:t>竖版 PV 脚本</w:t></w:r></w:p></w:document>`,
        );
        const bytes = await zip.generateAsync({ type: 'uint8array' });
        const text = await extractLocalSkillDocumentText('脚本.docx', bytes);
        expect(text).toContain('竖版 PV 脚本');
    });

    it.each(['xlsx', 'xls', 'xlsb', 'ods'] as const)('reads real %s binary tables with cell addresses', async bookType => {
        const book = XLSX.utils.book_new();
        const sheet = XLSX.utils.aoa_to_sheet([['项目', '金额'], ['画布', 42]]);
        sheet.C2 = { t: 'n', f: 'B2*2', v: 84 };
        sheet['!ref'] = 'A1:C2';
        XLSX.utils.book_append_sheet(book, sheet, '核对');
        const result = await extractLocalSkillDocumentText(`report.${bookType}`, XLSX.write(book, { type: 'array', bookType }));
        expect(result).toContain('# 核对');
        expect(result).toContain('A2=画布');
        expect(result).toContain('B2=42');
        // SheetJS's legacy writers do not preserve all formula encodings; XLSX/ODS do.
        if (bookType === 'xlsx' || bookType === 'ods') expect(result).toContain('[公式: =B2*2]');
        expect(result).toContain('缓存值未经重新计算');
    });
    it('preserves Word table cells and PPT presentation order instead of filenames', async () => {
        const word = new JSZip();
        word.file('word/document.xml', '<w:document><w:tbl><w:tr><w:tc><w:p><w:r><w:t>项目</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>收入 &amp;lt; 100</w:t></w:r></w:p></w:tc></w:tr></w:tbl></w:document>');
        expect(await extractLocalSkillDocumentText('a.docm', await word.generateAsync({ type: 'uint8array' }))).toContain('项目\t收入 &lt; 100');
        const ppt = new JSZip();
        ppt.file('ppt/presentation.xml', '<p:presentation><p:sldIdLst><p:sldId r:id="second"/><p:sldId r:id="first"/></p:sldIdLst></p:presentation>');
        ppt.file('ppt/_rels/presentation.xml.rels', '<Relationships><Relationship Id="first" Target="slides/slide1.xml"/><Relationship Id="second" Target="slides/slide2.xml"/></Relationships>');
        ppt.file('ppt/slides/slide1.xml', '<a:p><a:t>结尾</a:t></a:p>');
        ppt.file('ppt/slides/slide2.xml', '<a:p><a:t>开场</a:t></a:p>');
        const result = await extractLocalSkillDocumentText('a.pptx', await ppt.generateAsync({ type: 'uint8array' }));
        expect(result).toContain('# 第 1 页\n开场');
        expect(result).toContain('# 第 2 页\n结尾');
    });
    it('does not report harvested strings from legacy binary documents as verified contents', async () => {
        await expect(extractLocalSkillDocumentText('old.doc', new TextEncoder().encode('plausible but not real document'))).rejects.toThrow('不能可靠提取');
    });
});
