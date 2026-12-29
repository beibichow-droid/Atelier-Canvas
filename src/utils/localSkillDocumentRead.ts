/** 文本抽取供附件、read_file 和 grep 共用，不执行文档宏或内嵌脚本。 */
import { LOCAL_SKILL_TEXT_EXTS, LOCAL_SKILL_CODE_EXTS } from './localSkillFileTypes';

export const LOCAL_SKILL_DOCUMENT_EXTS = new Set([
    'pdf', 'xlsx', 'xlsm', 'xls', 'xlsb', 'xltx', 'xltm', 'ods',
    'docx', 'dotx', 'docm', 'dotm', 'doc', 'odt',
    'pptx', 'pptm', 'ppsx', 'ppsm', 'potx', 'potm', 'ppt', 'odp',
    'wps', 'wpt', 'wpx', 'et', 'ett', 'dps', 'dpt',
]);
const SPREADSHEET_EXTS = new Set(['xlsx', 'xlsm', 'xls', 'xlsb', 'xltx', 'xltm', 'ods', 'et', 'ett']);
export const LOCAL_SKILL_DOCUMENT_GREP_GLOB =
    `**/{${[...LOCAL_SKILL_TEXT_EXTS, ...LOCAL_SKILL_CODE_EXTS, ...LOCAL_SKILL_DOCUMENT_EXTS].map(ext => `*.${ext}`).join(',')},Makefile,Dockerfile,SKILL,LICENSE}`;
const EXTRACT_CHAR_LIMIT = 256 * 1024;
const MAX_DOCUMENT_BYTES = 20 * 1024 * 1024;

function extOf(name: string): string {
    const base = name.replace(/\\/g, '/').split('/').pop() || name;
    const i = base.lastIndexOf('.');
    return i < 0 ? '' : base.slice(i + 1).toLowerCase();
}
export function isLocalSkillDocumentFile(name: string): boolean {
    return LOCAL_SKILL_DOCUMENT_EXTS.has(extOf(name));
}
function decodeXml(raw: string): string {
    // 一次解码，保留正文中的字面量 &lt;，不对解码结果再次解析。
    return raw.replace(/<!\[CDATA\[([\s\S]*?)\]\]>|&(#x[\da-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (_, cdata, entity) => {
        if (cdata != null) return cdata;
        const named: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
        if (entity in named) return named[entity];
        const code = entity[1].toLowerCase() === 'x' ? parseInt(entity.slice(2), 16) : Number(entity.slice(1));
        return Number.isInteger(code) && code >= 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
    });
}
function clipExtracted(text: string, label: string): string {
    const cleaned = text.replace(/\u0000/g, '').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
    if (cleaned.length <= EXTRACT_CHAR_LIMIT) return cleaned;
    return `${cleaned.slice(0, EXTRACT_CHAR_LIMIT)}\n\n…（${label} 抽取内容已截断；未包含全文，请使用命令工具按页或工作表处理原文件）`;
}
async function loadZip(bytes: Uint8Array) {
    return (await import('jszip')).default.loadAsync(bytes);
}
type DocumentZip = Awaited<ReturnType<typeof loadZip>>;

async function extractSpreadsheet(bytes: Uint8Array): Promise<string> {
    const XLSX = await import('xlsx');
    XLSX.set_cptable(await import('xlsx/dist/cpexcel.full.mjs'));
    const book = XLSX.read(bytes, { type: 'array', cellFormula: true, cellNF: true, sheetRows: 10000 });
    if (!book.SheetNames.length) throw new Error('工作簿里没有可识别的工作表');
    const parts = ['表格内容（单元格地址=显示值；公式附原表达式，缓存值未经重新计算）'];
    let chars = 0;
    let cells = 0;
    for (let i = 0; i < book.SheetNames.length; i++) {
        const name = book.SheetNames[i];
        const sheet = book.Sheets[name];
        const hidden = book.Workbook?.Sheets?.[i]?.Hidden ? '（隐藏工作表）' : '';
        parts.push(`# ${name}${hidden}`);
        const addresses = Object.keys(sheet).filter(key => /^[A-Z]+[1-9]\d*$/.test(key))
            .map(key => ({ key, ...XLSX.utils.decode_cell(key) })).sort((a, b) => a.r - b.r || a.c - b.c);
        let row = -1;
        let line: string[] = [];
        for (const address of addresses) {
            const cell = sheet[address.key];
            if (cell.v == null && !cell.f) continue;
            if (row !== address.r && line.length) { parts.push(line.join('\t')); line = []; }
            row = address.r;
            const value = XLSX.utils.format_cell(cell).replace(/[\t\r\n]+/g, ' ');
            const entry = `${address.key}=${value}${cell.f ? ` [公式: =${cell.f}]` : ''}`;
            line.push(entry);
            chars += entry.length;
            if (++cells >= 20000 || chars >= EXTRACT_CHAR_LIMIT) {
                parts.push(line.join('\t'), '…（抽取已截断；剩余单元格或工作表未读取，请按范围处理原文件）');
                return clipExtracted(parts.join('\n'), '表格');
            }
        }
        if (line.length) parts.push(line.join('\t'));
        if (sheet['!merges']?.length) parts.push(`合并单元格：${sheet['!merges'].slice(0, 100).map(range => XLSX.utils.encode_range(range)).join(', ')}`);
        if (sheet['!fullref'] && sheet['!fullref'] !== sheet['!ref']) parts.push('…（当前工作表仅抽取前 10000 行）');
    }
    return clipExtracted(parts.join('\n'), '表格');
}

/** 保留段落、制表符和表格单元格边界；不把 Word XML 标签写回模型正文。 */
function wordText(xml: string): string {
    return [...xml.matchAll(/<w:t\b[^>]*>([\s\S]*?)<\/w:t>|<w:(tab|br|cr)\b[^>]*\/>|<\/w:(p|tc|tr)>/g)]
        .map(m => m[1] != null ? decodeXml(m[1]) : m[2] === 'tab' || m[3] === 'tc' ? '\t' : '\n')
        .join('').replace(/\n\t/g, '\t').replace(/\t\n/g, '\n');
}
async function extractWordZip(zip: DocumentZip): Promise<string> {
    const xml = await zip.file('word/document.xml')?.async('string');
    if (!xml) throw new Error('文档里没有正文');
    const parts = [wordText(xml)];
    const extras = Object.keys(zip.files).filter(name => /^word\/(?:header\d+|footer\d+|footnotes|endnotes)\.xml$/i.test(name)).sort();
    for (const path of extras) {
        const text = wordText(await zip.file(path)!.async('string')).trim();
        if (text) parts.push(`[附属文字 ${path.split('/').pop()}]\n${text}`);
    }
    if (!parts.some(part => part.trim())) throw new Error('文档没有可抽取文字（图片需另行识别）');
    return clipExtracted(parts.join('\n\n'), 'Word');
}
function xmlAttribute(attrs: string, name: string): string {
    return decodeXml(attrs.match(new RegExp(`(?:^|\\s)${name}=["']([^"']*)["']`))?.[1] || '');
}
async function extractSlidesZip(zip: DocumentZip): Promise<string> {
    const presentation = await zip.file('ppt/presentation.xml')?.async('string') || '';
    const relationships = await zip.file('ppt/_rels/presentation.xml.rels')?.async('string') || '';
    const targets = new Map([...relationships.matchAll(/<Relationship\b([^>]*)\/?\s*>/g)]
        .filter(m => xmlAttribute(m[1], 'TargetMode') !== 'External')
        .map(m => [xmlAttribute(m[1], 'Id'), xmlAttribute(m[1], 'Target')]));
    // 页序来自 presentation 的关系，不能按 slide1/slide2 的文件名排序。
    const ids = [...presentation.matchAll(/<p:sldId\b([^>]*)\/?\s*>/g)];
    const slides = ids.length ? ids.map(m => {
        const target = targets.get(xmlAttribute(m[1], 'r:id')) || '';
        return target.startsWith('/') ? target.slice(1) : `ppt/${target.replace(/^\.\//, '')}`;
    }) : Object.keys(zip.files).filter(name => /^ppt\/slides\/slide\d+\.xml$/i.test(name)).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
    if (!slides.length) throw new Error('演示文稿里没有幻灯片');
    const parts: string[] = [];
    for (let i = 0; i < slides.length; i++) {
        const xml = await zip.file(slides[i])?.async('string');
        if (!xml) throw new Error(`第 ${i + 1} 页的正文缺失`);
        const text = [...xml.matchAll(/<a:t\b[^>]*>([\s\S]*?)<\/a:t>|<a:br\b[^>]*\/>|<\/a:p>/g)]
            .map(m => m[1] != null ? decodeXml(m[1]) : '\n').join('').trim();
        parts.push(`# 第 ${i + 1} 页\n${text || '（本页无可抽取文字，可能含图片或图表）'}`);
    }
    return clipExtracted(parts.join('\n\n'), 'PowerPoint');
}
async function extractOpenDocument(zip: DocumentZip, ext: string): Promise<string> {
    const xml = await zip.file('content.xml')?.async('string') || '';
    const text = decodeXml(xml.replace(/<text:tab\b[^>]*\/>/g, '\t').replace(/<text:line-break\b[^>]*\/>/g, '\n')
        .replace(/<\/text:(?:p|h)>|<\/table:table-row>|<\/draw:page>/g, '\n')
        .replace(/<\/table:table-cell>/g, '\t').replace(/<[^>]*>/g, '')).trim();
    if (!text) throw new Error('文档没有可抽取文字');
    return clipExtracted(text, ext);
}

export async function extractLocalSkillDocumentText(filePath: string, rawBytes: Uint8Array | number[] | ArrayBuffer): Promise<string> {
    const bytes = rawBytes instanceof Uint8Array ? rawBytes : new Uint8Array(rawBytes);
    if (bytes.byteLength > MAX_DOCUMENT_BYTES) throw new Error(`文档过大（${Math.round(bytes.byteLength / 1024 / 1024)}MB），请换成更小的文件`);
    const ext = extOf(filePath);
    if (ext === 'pdf' || new TextDecoder().decode(bytes.subarray(0, 5)) === '%PDF-') {
        const { extractLocalSkillPdfText } = await import('./localSkillPdfRead');
        return clipExtracted(await extractLocalSkillPdfText(bytes, EXTRACT_CHAR_LIMIT), 'PDF');
    }
    if (SPREADSHEET_EXTS.has(ext)) return extractSpreadsheet(bytes);
    if (bytes[0] === 0x50 && bytes[1] === 0x4b) {
        const zip = await loadZip(bytes);
        if (zip.file('xl/workbook.xml') || zip.file('xl/workbook.bin')) return extractSpreadsheet(bytes);
        if (zip.file('word/document.xml')) return extractWordZip(zip);
        if (zip.file('ppt/presentation.xml') || zip.file('ppt/slides/slide1.xml')) return extractSlidesZip(zip);
        if (ext === 'odt' || ext === 'odp') return extractOpenDocument(zip, ext);
    }
    // 二进制旧 Word/PowerPoint 不能用 UTF-16 字符串猜测正文。
    if (['doc', 'ppt', 'wps', 'wpt', 'wpx', 'dps', 'dpt'].includes(ext)) {
        throw new Error('此旧版 Office/WPS 格式不能可靠提取正文，请另存为 docx、pptx 或 PDF；未读取其内容');
    }
    throw new Error(`暂不支持或无法识别 .${ext || 'unknown'} 的正文`);
}
