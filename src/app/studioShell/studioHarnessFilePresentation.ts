import type { ChatLocalSkillFileEdit } from '../../types';
import { LOCAL_SKILL_CODE_EXTS, LOCAL_SKILL_TEXT_EXTS } from '../../utils/localSkillFileTypes';
import { parseStudioCodeDiff } from './StudioHomeCodeDiff';

export type HarnessFileKind = 'document' | 'code' | 'image' | 'sheet' | 'pdf' | 'slides' | 'video' | 'audio' | 'archive' | 'file';
export type HarnessResultFile = { path: string; edit?: ChatLocalSkillFileEdit };

export function harnessFileLabel(path: string, root: string): string {
    const value = path.replace(/\\/g, '/');
    const base = root.replace(/\\/g, '/').replace(/\/+$/, '');
    if (base && value.toLowerCase().startsWith(`${base.toLowerCase()}/`)) return value.slice(base.length + 1);
    return /^[a-z]:\//i.test(value) || value.startsWith('/') ? value.split('/').pop() || value : value;
}

export function harnessFileType(path: string): { kind: HarnessFileKind; tag: string; label: string } {
    const name = path.split(/[/\\]/).pop() || '';
    const ext = name.includes('.') ? name.split('.').pop()!.toLowerCase() : '';
    const tag = ext.toUpperCase().slice(0, 4) || 'FILE';
    if (['png', 'jpg', 'jpeg', 'webp', 'gif', 'svg', 'avif', 'bmp', 'ico', 'tif', 'tiff'].includes(ext)) return { kind: 'image', tag, label: `${tag} 图片` };
    if (['csv', 'tsv', 'xls', 'xlsx', 'ods'].includes(ext)) return { kind: 'sheet', tag, label: `${tag} 表格` };
    if (ext === 'pdf') return { kind: 'pdf', tag, label: 'PDF 文档' };
    if (['ppt', 'pptx', 'odp'].includes(ext)) return { kind: 'slides', tag, label: `${tag} 演示文稿` };
    if (['mp4', 'mov', 'webm', 'mkv', 'avi'].includes(ext)) return { kind: 'video', tag, label: `${tag} 视频` };
    if (['mp3', 'wav', 'flac', 'ogg', 'm4a', 'aac'].includes(ext)) return { kind: 'audio', tag, label: `${tag} 音频` };
    if (['zip', '7z', 'rar', 'tar', 'gz'].includes(ext)) return { kind: 'archive', tag, label: `${tag} 压缩包` };
    if (['md', 'markdown', 'txt', 'doc', 'docx', 'rtf', 'rst', 'org'].includes(ext)) return { kind: 'document', tag: ext === 'markdown' ? 'MD' : tag, label: ext === 'md' || ext === 'markdown' ? 'Markdown 文档' : `${tag} 文档` };
    if (LOCAL_SKILL_TEXT_EXTS.has(ext) || LOCAL_SKILL_CODE_EXTS.has(ext) || /^(Dockerfile|Makefile)$/i.test(name)) return { kind: 'code', tag, label: `${tag} 代码` };
    return { kind: 'file', tag, label: `${tag} 文件` };
}

/** Keep only a small table preview while counting quoted records, including multiline cells. */
export function harnessDelimitedPreview(content: string, delimiter: string) {
    const rows: string[][] = [];
    let quoted = false, cell = '', row: string[] = [], rowCount = 0, columnCount = 0;
    const finishRow = () => {
        row.push(cell);
        if (row.some(value => value.length)) {
            rowCount++;
            columnCount = Math.max(columnCount, row.length);
            if (rows.length < 6) rows.push(row.slice(0, 6));
        }
        row = []; cell = '';
    };
    for (let i = 0; i < content.length; i++) {
        const char = content[i];
        if (char === '"') {
            if (quoted && content[i + 1] === '"') { cell += '"'; i++; }
            else quoted = !quoted;
        } else if (!quoted && char === delimiter) { row.push(cell); cell = ''; }
        else if (!quoted && (char === '\n' || char === '\r')) { if (char === '\r' && content[i + 1] === '\n') i++; finishRow(); }
        else cell += char;
    }
    finishRow();
    return { rows, rowCount, columnCount };
}

export function harnessFileSummary(file: HarnessResultFile): string {
    const type = harnessFileType(file.path);
    const diff = parseStudioCodeDiff(file.edit?.preview || '');
    const content = diff?.after.join('\n') || '';
    if (type.kind === 'sheet' && /\.(csv|tsv)$/i.test(file.path) && file.edit?.created && diff && !diff.truncated) {
        const table = harnessDelimitedPreview(content, /\.tsv$/i.test(file.path) ? '\t' : ',');
        return `主表 ${table.rowCount.toLocaleString()} 行 × ${table.columnCount} 列`;
    }
    if (type.kind === 'document') {
        const line = content.split('\n').find(line => line.trim() && !/^\s*(?:#{1,6}\s|---|```|<!--)/.test(line));
        if (line) return line.replace(/!\[[^\]]*\]\([^)]*\)/g, '').replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').replace(/[*`_]/g, '').replace(/^\s*[-+>]\s*/, '').trim().slice(0, 180) || type.label;
    }
    if (/\.html?$/i.test(file.path)) {
        const title = content.match(/<title[^>]*>([^<]+)<\/title>/i)?.[1];
        if (title) return title.trim();
    }
    return file.edit && ['code', 'document'].includes(type.kind) ? `${type.tag} · 新增 ${file.edit.added} 行${file.edit.removed ? ` · 删除 ${file.edit.removed} 行` : ''}` : type.label;
}

export function harnessResultFiles(edits: ChatLocalSkillFileEdit[], artifacts: string[] = []): HarnessResultFile[] {
    const files = new Map<string, HarnessResultFile>();
    for (const edit of edits) files.set(edit.relPath.replace(/\\/g, '/').toLowerCase(), { path: edit.relPath, edit });
    for (const path of artifacts) {
        if (!path || /^(?:https?|data|blob|javascript):/i.test(path)) continue;
        const key = path.replace(/\\/g, '/').toLowerCase();
        if (!files.has(key)) files.set(key, { path });
    }
    return [...files.values()];
}
