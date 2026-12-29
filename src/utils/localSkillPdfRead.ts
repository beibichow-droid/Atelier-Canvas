import { getDocument, GlobalWorkerOptions } from 'pdfjs-dist/legacy/build/pdf.mjs';
import workerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url';

// Vite 打包到本地资源，中文 CMap 和标准字体不依赖 CDN 或外部服务。
const assets = import.meta.glob<string>([
    '/node_modules/pdfjs-dist/cmaps/*.bcmap',
    '/node_modules/pdfjs-dist/standard_fonts/*.{pfb,ttf}',
], { eager: true, query: '?url', import: 'default' });
class LocalPdfDataFactory {
    async fetch({ kind, filename }: { kind: string; filename: string }): Promise<Uint8Array> {
        const folder = kind === 'cMapUrl' ? 'cmaps' : kind === 'standardFontDataUrl' ? 'standard_fonts' : '';
        const url = assets[`/node_modules/pdfjs-dist/${folder}/${filename}`];
        if (!url) throw new Error(`缺少 PDF 本地解析资源：${filename}`);
        const response = await fetch(url);
        if (!response.ok) throw new Error(`无法载入 PDF 本地解析资源：${filename}`);
        return new Uint8Array(await response.arrayBuffer());
    }
}

export function loadLocalPdf(bytes: Uint8Array) {
    GlobalWorkerOptions.workerSrc = workerUrl;
    return getDocument({ data: Uint8Array.from(bytes), BinaryDataFactory: LocalPdfDataFactory,
        useWorkerFetch: false, useWasm: false, useSystemFonts: true, stopAtErrors: true });
}

export async function extractLocalSkillPdfText(bytes: Uint8Array, limit: number): Promise<string> {
    const loading = loadLocalPdf(bytes);
    const parts: string[] = [];
    let length = 0;
    let hasText = false;
    try {
        const pdf = await loading.promise;
        for (let i = 1; i <= Math.min(pdf.numPages, 300); i++) {
            const page = await pdf.getPage(i);
            const content = await page.getTextContent();
            const text = content.items.map(item => 'str' in item ? item.str + (item.hasEOL ? '\n' : ' ') : '').join('').trim();
            hasText ||= !!text;
            parts.push(`# 第 ${i} 页\n${text || '（本页无文字层，图片内容尚未识别）'}`);
            length += text.length;
            page.cleanup();
            if (length >= limit || i === 300 && i < pdf.numPages) {
                parts.push(`…（抽取已截断：已处理 ${i}/${pdf.numPages} 页，请按页处理原文件）`);
                break;
            }
        }
        if (!hasText) throw new Error('PDF 没有可提取的文字层（可能是扫描件），需要 OCR 后再读取');
        return parts.join('\n\n');
    } catch (error) {
        if (error instanceof Error && error.name === 'PasswordException') throw new Error('PDF 已加密，请先提供解密后的文件；未读取其内容');
        throw error;
    } finally {
        await loading.destroy();
    }
}
