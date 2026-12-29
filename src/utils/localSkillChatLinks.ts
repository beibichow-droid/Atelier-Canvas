import { isLocalSkillCodeFile, resolveLocalSkillClickTarget } from './localSkillWorkspace';
import { LOCAL_SKILL_DOCUMENT_EXTS } from './localSkillDocumentRead';

const LOCAL_SKILL_TOOLS = new Set([
    'list_dir',
    'glob',
    'read_file',
    'grep',
    'write_file',
    'edit_file',
    'move_file',
    'copy_file',
    'delete_file',
    'mkdir',
    'view_image',
    'transform_image',
    'run_qiaodoumay_cli',
    'ask_user_choice',
]);

const FILE_EXT_RE = new RegExp(`\\.(md|txt|json|ya?ml|png|jpe?g|webp|gif|bmp|svg|csv|tsv|prompt|srt|vtt|markdown|html|css|js|jsx|ts|tsx|mp4|webm|mov|m4v|${[...LOCAL_SKILL_DOCUMENT_EXTS].join('|')})$`, 'i');
const IMAGE_EXT_RE = /\.(png|jpe?g|webp|gif|bmp|svg)$/i;

function fileBasename(path: string): string {
    return String(path || '')
        .replace(/\\/g, '/')
        .split('/')
        .filter(Boolean)
        .pop() || '';
}

export function isLocalSkillImageLinkPath(path: string): boolean {
    return IMAGE_EXT_RE.test(String(path || '').trim());
}

export function collectLocalSkillMentionContextPaths(message?: {
    content?: string;
    localSkillEdits?: Array<{ path?: string; relPath?: string; undone?: boolean }>;
    agentMindTrace?: Array<{ command?: string; label?: string; meta?: string }>;
    toolSteps?: Array<{ command?: string; summary?: string }>;
    taskResult?: { artifacts?: string[] };
}): string[] {
    const out: string[] = [];
    const push = (raw?: string) => {
        const t = String(raw || '')
            .trim()
            .replace(/^["'`]+|["'`]+$/g, '');
        if (!looksLikeLocalSkillPath(t)) return;
        const key = t.replace(/\\/g, '/').toLowerCase();
        if (out.some((item) => item.replace(/\\/g, '/').toLowerCase() === key)) return;
        out.push(t);
    };
    const pushIfLocated = (raw?: string) => {
        const t = String(raw || '').trim();
        if (!t) return;
        if (/^[a-zA-Z]:[\\/]/.test(t) || t.startsWith('/') || /[\\/]/.test(t)) push(t);
    };
    for (const edit of message?.localSkillEdits || []) {
        if (!edit.undone) push(edit.path || edit.relPath);
    }
    for (const path of message?.taskResult?.artifacts || []) push(path);
    for (const item of message?.agentMindTrace || []) {
        const parsed = parseLocalSkillToolCommand(item.command) || parseLocalSkillToolCommand(item.label);
        if (parsed?.arg) pushIfLocated(parsed.arg);
        pushIfLocated(item.meta);
    }
    for (const step of message?.toolSteps || []) {
        const parsed = parseLocalSkillToolCommand(step.command) || parseLocalSkillToolCommand(step.summary);
        if (parsed?.arg) pushIfLocated(parsed.arg);
    }
    for (const match of String(message?.content || '').matchAll(/`([^`]{2,240})`/g)) {
        pushIfLocated(match[1]);
    }
    return out;
}

/** 把对话里的 `111.jpg` 对上同条消息里 view_image / list_dir 的真实路径。 */
export function resolveLocalSkillMentionPath(
    rootPath: string,
    clicked: string,
    contextPaths: string[] = [],
): string {
    const t = String(clicked || '')
        .trim()
        .replace(/^["'`]+|["'`]+$/g, '');
    if (!t) return String(rootPath || '').trim();
    if (/^[a-zA-Z]:[\\/]/.test(t) || t.startsWith('/')) return t;
    if (/[\\/]/.test(t) && isLocalSkillImageLinkPath(t)) return resolveLocalSkillClickTarget(rootPath, t);
    const clickedBase = fileBasename(t).toLowerCase();
    const clickedNorm = t.replace(/\\/g, '/').toLowerCase();
    const located = (raw: string) =>
        /^[a-zA-Z]:[\\/]/.test(raw) || raw.startsWith('/') || /[\\/]/.test(raw);
    for (const ctx of contextPaths) {
        const raw = String(ctx || '').trim();
        if (!looksLikeLocalSkillPath(raw) || !located(raw)) continue;
        const ctxNorm = raw.replace(/\\/g, '/');
        if (ctxNorm.toLowerCase() === clickedNorm) return raw;
        if (clickedBase && fileBasename(ctxNorm).toLowerCase() === clickedBase) return raw;
    }
    for (const ctx of contextPaths) {
        const raw = String(ctx || '').trim();
        if (!looksLikeLocalSkillPath(raw) || !located(raw)) continue;
        const ctxNorm = raw.replace(/\\/g, '/').replace(/\/+$/, '');
        if (!ctxNorm || ctxNorm === '.' || ctxNorm === '..') continue;
        const base = fileBasename(ctxNorm);
        if (FILE_EXT_RE.test(base) || (base.includes('.') && isLocalSkillCodeFile(base))) continue;
        const rest = t.replace(/\\/g, '/').replace(/^\/+/, '');
        return `${ctxNorm}/${rest}`;
    }
    return resolveLocalSkillClickTarget(rootPath, t);
}

export function parseLocalSkillToolCommand(command?: string): { tool: string; arg?: string } | null {
    const t = String(command || '').trim();
    const m = t.match(/^([a-z_]+)\(([\s\S]*)\)$/i);
    if (!m) return null;
    const tool = m[1].toLowerCase();
    if (!LOCAL_SKILL_TOOLS.has(tool)) return null;
    const inner = m[2].trim();
    if (!inner) return { tool };
    try {
        if (tool === 'copy_file' || tool === 'move_file') {
            const pair = /^"(?:[^"\\]|\\.)*"\s*→\s*("(?:[^"\\]|\\.)*")$/.exec(inner);
            if (pair) return { tool, arg: JSON.parse(pair[1]) as string };
        }
        const parsed = JSON.parse(inner);
        return { tool, arg: parsed == null ? undefined : String(parsed) };
    } catch {
        return { tool, arg: inner.replace(/^['"]|['"]$/g, '') };
    }
}

export function looksLikeLocalSkillPath(text: string): boolean {
    const t = String(text || '').trim();
    if (!t || t.length > 240) return false;
    if (/^https?:/i.test(t) || /^data:/i.test(t) || /^[a-z-]+:\/\//i.test(t)) return false;
    if (/[\n\r<>|?*`;$]/.test(t)) return false;
    if (/^(?:powershell(?:\.exe)?|pwsh(?:\.exe)?|cmd(?:\.exe)?|npm|npx|node|python|git)\s/i.test(t)) return false;
    if (/"/.test(t)) return false;
    if (/\s/.test(t) && !/[\\/]/.test(t)) return false;
    if (/[\\/]/.test(t)) return true;
    return FILE_EXT_RE.test(t) || (t.includes('.') && isLocalSkillCodeFile(t));
}

function escapeHtml(s: string): string {
    return s
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

function decodeBasicEntities(s: string): string {
    return s
        .replace(/&quot;/g, '"')
        .replace(/&gt;/g, '>')
        .replace(/&lt;/g, '<')
        .replace(/&amp;/g, '&');
}

function fileLinkButton(path: string, action?: 'open' | 'open-copy'): string {
    const act = action === 'open-copy' ? 'open-copy' : 'open';
    const image = isLocalSkillImageLinkPath(path);
    return `<button type="button" class="sketch-chat-local-skill-file-link${
        image ? ' sketch-chat-local-skill-file-link--image' : ''
    }" data-local-skill-path="${escapeHtml(path)}" data-local-skill-action="${act}"${
        image ? ' data-local-skill-image="1"' : ''
    } title="${
        act === 'open-copy' ? '打开并复制' : `打开 ${escapeHtml(path)}`
    }"><span class="sketch-chat-local-skill-file-link-icon" aria-hidden="true">${
        image ? '' : '📄'
    }</span><span class="sketch-chat-local-skill-file-link-name">${escapeHtml(path)}</span></button>`;
}

function linkifyFragment(html: string, fallbackPath?: string): string {
    let next = html.replace(/<code>([^<]{1,240})<\/code>/g, (full, inner: string) => {
        const path = decodeBasicEntities(inner).trim();
        if (!looksLikeLocalSkillPath(path)) return full;
        return fileLinkButton(path);
    });
    next = next.replace(/📄\s*([^<]{1,240}?)(?=<|$)/g, (full, inner: string) => {
        const path = decodeBasicEntities(inner).trim();
        if (!looksLikeLocalSkillPath(path) && !FILE_EXT_RE.test(path) && !/[\\/]/.test(path)) {
            return full;
        }
        if (!path || path.includes('data-local-skill-path')) return full;
        return fileLinkButton(path);
    });
    next = next.replace(
        /([：:]\s*)((?:[\w.\u4e00-\u9fff\-]+[\\/])*[\w.\u4e00-\u9fff\-]+\.(?:md|txt|json|ya?ml|png|jpe?g|webp|gif|csv|prompt|srt|markdown)|agents\/[\w.\u4e00-\u9fff\-]+)/gi,
        (full, prefix: string, path: string) => {
            if (full.includes('data-local-skill-path')) return full;
            return `${prefix}${fileLinkButton(path)}`;
        },
    );
    next = next.replace(
        /打开并复制完整提示词|打开并复制/g,
        (label) =>
            `<button type="button" class="sketch-chat-local-skill-file-link sketch-chat-local-skill-file-link--action" data-local-skill-path="${escapeHtml(
                fallbackPath || '',
            )}" data-local-skill-action="open-copy" title="打开并复制完整内容">${label}</button>`,
    );
    next = next.replace(
        /(^|>|[\s，,（(])(@[\u4e00-\u9fffA-Za-z][\u4e00-\u9fffA-Za-z0-9_\-]{0,20})/g,
        '$1<span class="sketch-chat-local-skill-at">$2</span>',
    );
    return rewriteStudioDownloadAnchors(rewriteStudioFileAnchors(next));
}

/** 已创建的文件名链接留在当前对话里打开，不能把窗口导航回主页。 */
export function studioFileAnchorPath(label: string, href: string): string | null {
    const text = String(label || '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
    if (!text || studioDownloadFileName(text)) return null;
    const hrefPath = filesystemHref(href);
    const textName = text.replace(/\\/g, '/').split('/').filter(Boolean).pop() || '';
    const hrefName = hrefPath.replace(/\\/g, '/').split('/').filter(Boolean).pop() || '';
    const named = FILE_EXT_RE.test(textName) ? textName : FILE_EXT_RE.test(hrefName) ? hrefName : '';
    if (!named) return null;
    if (/^[a-zA-Z]:[\\/]/.test(hrefPath) || hrefPath.startsWith('\\\\')) return hrefPath;
    if (FILE_EXT_RE.test(text) || /[\\/]/.test(text)) return text;
    if (hrefPath && !/^https?:/i.test(href)) return hrefPath;
    return named;
}

function rewriteStudioFileAnchors(html: string): string {
    return String(html || '').replace(/<a\b([^>]*?)>([\s\S]*?)<\/a>/gi, (full, attrs: string, inner: string) => {
        const href = decodeBasicEntities(attrs.match(/\bhref="([^"]*)"/i)?.[1] || '');
        const path = studioFileAnchorPath(decodeBasicEntities(inner), href);
        if (!path) return full;
        return fileLinkButton(path);
    });
}

/** 「下载 文件名」链接只负责触发保存，不能再当成普通地址跳转。 */
export function studioDownloadFileName(label: string): string | null {
    const text = String(label || '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
    const matched = text.match(/^下载\s+(.+)$/);
    if (!matched) return null;
    const raw = matched[1].trim();
    const name = raw.replace(/\\/g, '/').split('/').filter(Boolean).pop() || '';
    if (!name || name.length > 240) return null;
    if (!FILE_EXT_RE.test(name) && !looksLikeLocalSkillPath(name)) return null;
    return name;
}

function filesystemHref(href: string): string {
    const raw = decodeBasicEntities(String(href || '')).trim();
    if (!raw || raw === '#' || /^https?:/i.test(raw)) return '';
    if (/^file:/i.test(raw)) {
        try {
            let path = decodeURIComponent(new URL(raw).pathname);
            if (/^\/[A-Za-z]:/.test(path)) path = path.slice(1);
            return path;
        } catch {
            return '';
        }
    }
    if (/^[a-zA-Z]:[\\/]/.test(raw) || raw.startsWith('\\\\') || raw.startsWith('/')) return raw;
    return raw.replace(/^\.\//, '');
}

function sameLocalPath(a: string, b: string): boolean {
    return a.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase() === b.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
}

function pathInsideRoot(root: string, abs: string): boolean {
    const base = String(root || '').trim().replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
    const target = String(abs || '').trim().replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
    return !!base && (target === base || target.startsWith(`${base}/`));
}

/** 优先用消息里已经出现的真实路径，其次才是工作区内的同名文件。 */
export function resolveStudioDownloadSource(
    workspaceRoot: string,
    href: string,
    fileName: string,
    contextPaths: string[] = [],
): string | null {
    const named = resolveLocalSkillMentionPath(workspaceRoot, fileName, contextPaths);
    const fromHref = filesystemHref(href);
    const candidates = [
        named,
        /^[a-zA-Z]:[\\/]/.test(fromHref) || fromHref.startsWith('\\\\') || fromHref.startsWith('/') ? fromHref : '',
        fromHref ? resolveLocalSkillClickTarget(workspaceRoot, fromHref) : '',
        resolveLocalSkillClickTarget(workspaceRoot, fileName),
    ];
    for (const candidate of candidates) {
        const path = String(candidate || '').trim();
        if (!path) continue;
        if (pathInsideRoot(workspaceRoot, path) || contextPaths.some((item) => sameLocalPath(item, path))) return path;
    }
    return null;
}

export function rewriteStudioDownloadAnchors(html: string): string {
    return String(html || '').replace(/<a\b([^>]*?)>([\s\S]*?)<\/a>/gi, (full, attrs: string, inner: string) => {
        const decoded = decodeBasicEntities(inner);
        const name = studioDownloadFileName(decoded);
        if (!name) return full;
        const href = decodeBasicEntities(attrs.match(/\bhref="([^"]*)"/i)?.[1] || '');
        const labelPath = decoded.replace(/<[^>]+>/g, '').replace(/^下载\s+/, '').trim();
        const sourceHint = filesystemHref(href) || (/[\\/]/.test(labelPath) ? labelPath : href);
        return `<button type="button" class="studio-chat-download-link" data-studio-download="${escapeHtml(name)}" data-studio-download-href="${escapeHtml(sourceHint)}">${inner}</button>`;
    });
}

/** 把对话 HTML 里的路径/`文件名`变成可点击打开的链接，不碰代码块卡片。 */
export function linkifyLocalSkillMarkdownHtml(html: string, fallbackPath?: string): string {
    const parts = String(html || '').split(
        /(<div class="chat-md-code-card">[\s\S]*?<\/div>)|(<pre[\s\S]*?<\/pre>)/g,
    );
    return parts
        .map((part) => {
            if (!part) return '';
            if (part.startsWith('<div class="chat-md-code-card">') || part.startsWith('<pre')) return part;
            return linkifyFragment(part, fallbackPath);
        })
        .join('');
}

export function toLocalSkillPreviewMarkdown(content: string, relPath: string): string {
    const name = relPath.replace(/\\/g, '/');
    const ext = (name.split('/').pop() || '').includes('.')
        ? (name.split('.').pop() || '').toLowerCase()
        : '';
    if (!ext || ext === 'md' || ext === 'markdown') return content;
    const lang = ext === 'yml' || name.includes('/agents/') ? 'yaml' : ext;
    return `\`\`\`${lang}\n${content.replace(/\n+$/, '')}\n\`\`\``;
}

export type LocalSkillInlineThumbHint = import('./localSkillImageDisplay').LocalSkillImageDisplayHint;

/** 把对话里的图片文件链接换成真实缩略图，并把点击路径写成可预览的绝对路径。 */
export async function hydrateLocalSkillChatImageLinks(
    rootEl: HTMLElement,
    workspaceRoot: string,
    contextPaths: string[],
    hints?: LocalSkillInlineThumbHint[],
    signal?: AbortSignal,
): Promise<void> {
    const buttons = rootEl.querySelectorAll<HTMLElement>('[data-local-skill-image="1"]');
    if (buttons.length === 0) return;
    const { findLocalSkillImagePath, isSafeLocalSkillChatDisplayUrl, resolveLocalSkillImageDisplaySrc } = await import(
        './localSkillImageDisplay'
    );
    await Promise.all(
        [...buttons].map(async (btn) => {
            if (signal?.aborted || !rootEl.contains(btn)) return;
            const raw = btn.dataset.localSkillOriginalPath ?? btn.getAttribute('data-local-skill-path') ?? '';
            btn.dataset.localSkillOriginalPath = raw;
            const resolved = resolveLocalSkillMentionPath(workspaceRoot, raw, contextPaths);
            const options = { maxDim: 64, hints };
            let path = resolved || raw;
            let src = await resolveLocalSkillImageDisplaySrc(workspaceRoot, path, options);
            // 短文件名的目录提示可能只写了生产目录下的子目录。仅在本工作区有唯一匹配时修正。
            if (!src && isLocalSkillImageLinkPath(raw) && !/[\\/]/.test(raw)) {
                const actual = await findLocalSkillImagePath(workspaceRoot, raw);
                if (actual && !sameLocalPath(actual, resolveLocalSkillClickTarget(workspaceRoot, path))) {
                    path = actual;
                    src = await resolveLocalSkillImageDisplaySrc(workspaceRoot, path, options);
                }
            }
            if (signal?.aborted || !rootEl.contains(btn)) return;
            if (path) btn.setAttribute('data-local-skill-path', path);
            const icon = btn.querySelector('.sketch-chat-local-skill-file-link-icon');
            if (!icon) return;
            if (!src || !isSafeLocalSkillChatDisplayUrl(src)) { icon.replaceChildren(); return; }
            const img = document.createElement('img');
            img.className = 'sketch-chat-local-skill-inline-thumb';
            img.alt = '';
            img.src = src;
            icon.replaceChildren(img);
        }),
    );
}
