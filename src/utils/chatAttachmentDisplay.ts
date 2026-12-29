export type AttachmentKind = 'image' | 'video' | 'audio' | 'text' | 'file';

export interface ChatDisplayAttachment {
    fileId?: string;
    src: string;
    type: AttachmentKind | string;
    fileName?: string;
    mimeType?: string;
    poster?: string;
    sourceNodeId?: string;
}

export type MentionKind = 'node_id' | 'node' | 'file_ref' | 'quoted_text' | 'library_path' | 'skill' | 'brainstorm';

export interface MentionToken {
    kind: MentionKind;
    value: string;
    raw: string;
}

export type TextSegment = { kind: 'text'; text: string } | { kind: 'mention'; token: MentionToken };

export const MENTION_TOKEN_RE =
    /\{\{(node_id|node\/|file_ref|quoted_text|library_path|skill|brainstorm):?([^}]+)\}\}/g;

export const FILE_REF_RE = /\{\{file_ref:([^}]+)\}\}/g;

export function stemFromUrl(src: string): string {
    if (!src) return '';
    const last = src.split('/').pop() ?? '';
    return (last.split('?')[0] ?? '').split('.')[0] ?? '';
}

export function attachmentId(attachment: ChatDisplayAttachment): string {
    if (typeof attachment.fileId === 'string' && attachment.fileId.length > 0) return attachment.fileId;
    return stemFromUrl(attachment.src);
}

export function attachmentChipLabel(attachment: ChatDisplayAttachment, tailLength = 6): string {
    if (attachment.fileName) return attachment.fileName;
    return attachment.src ? attachment.src.slice(-tailLength) : attachmentId(attachment);
}

export function normalizeKind(attachment: ChatDisplayAttachment): AttachmentKind {
    const kind = attachment.type;
    return kind === 'image' || kind === 'video' || kind === 'audio' || kind === 'text' ? kind : 'file';
}

export function parseMentionToken(raw: string): MentionToken | null {
    const inner = raw.replace(/^\{\{/, '').replace(/\}\}$/, '');
    if (!inner) return null;
    if (inner.startsWith('node/')) {
        const value = inner.slice(5).trim();
        return value ? { kind: 'node', value, raw } : null;
    }
    const sep = inner.indexOf(':');
    if (sep < 0) return null;
    const kindRaw = inner.slice(0, sep).trim();
    const value = inner.slice(sep + 1).trim();
    if (!value) return null;
    const kindMap: Record<string, MentionKind> = {
        node_id: 'node_id',
        node: 'node',
        file_ref: 'file_ref',
        quoted_text: 'quoted_text',
        library_path: 'library_path',
        skill: 'skill',
        brainstorm: 'brainstorm',
    };
    const kind = kindMap[kindRaw];
    return kind ? { kind, value, raw } : null;
}

export function tokenizeText(text: string): TextSegment[] {
    const out: TextSegment[] = [];
    if (!text) return out;
    const re = new RegExp(MENTION_TOKEN_RE.source, 'g');
    let cursor = 0;
    let match = re.exec(text);
    while (match) {
        if (match.index > cursor) out.push({ kind: 'text', text: text.slice(cursor, match.index) });
        const token = parseMentionToken(match[0]);
        out.push(token ? { kind: 'mention', token } : { kind: 'text', text: match[0] });
        cursor = match.index + match[0].length;
        match = re.exec(text);
    }
    if (cursor < text.length) out.push({ kind: 'text', text: text.slice(cursor) });
    return out;
}

export function referencedFileIds(text: string): Set<string> {
    const ids = new Set<string>();
    const re = new RegExp(FILE_REF_RE.source, 'g');
    let match = re.exec(text);
    while (match) {
        const id = (match[1] ?? '').trim();
        if (id) ids.add(id);
        match = re.exec(text);
    }
    return ids;
}

export function splitAttachments(
    text: string,
    attachments: readonly ChatDisplayAttachment[] | null | undefined,
): {
    byId: Map<string, ChatDisplayAttachment>;
    unreferenced: ChatDisplayAttachment[];
    referenced: ChatDisplayAttachment[];
} {
    const list = attachments ?? [];
    const byId = new Map<string, ChatDisplayAttachment>();
    for (const attachment of list) {
        const id = attachmentId(attachment);
        if (id) byId.set(id, attachment);
    }
    const ids = referencedFileIds(text);
    const unreferenced: ChatDisplayAttachment[] = [];
    const referenced: ChatDisplayAttachment[] = [];
    for (const attachment of list) {
        if (ids.has(attachmentId(attachment))) referenced.push(attachment);
        else unreferenced.push(attachment);
    }
    return { byId, unreferenced, referenced };
}

export function videoPosterFrameUrl(src: string): string {
    if (!src) return '';
    return `${src.split('#')[0] ?? src}#t=0.1`;
}

export function hasMentionTokens(text: string): boolean {
    return /\{\{(node_id|node\/|file_ref):/.test(text);
}

export function isBoilerplateGenerationWrapUp(text: string): boolean {
    const compact = String(text || '').replace(/\s/g, '');
    if (!compact) return false;
    if (/核心标题|视觉风格参考|角色主体参考|设计看点/.test(text)) return false;
    return /已在画布提交生成|请稍候查看结果|请稍后查看结果/.test(text) && compact.length < 48;
}
