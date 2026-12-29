import { readLocalSkillRecord, writeLocalSkillRecord } from './localSkillSessionDb';
/**
 * Local Skill 工作区沙箱：全部读写限制在用户选定的 Skill 包根目录内。
 * 写盘前把旧内容放进内存 undo 栈（不污染 Skill 包）。
 */

import { invoke } from '@tauri-apps/api/core';
import type { FileInfo } from '@tauri-apps/plugin-fs';
import {
    invalidateLocalSkillFileCache,
    peekLocalSkillFileCache,
    putLocalSkillFileCache,
} from './localSkillFileCache';
import type { LocalSkillPathAccess } from './localSkillPermission';
import {
    extractLocalSkillDocumentText,
    isLocalSkillDocumentFile,
    LOCAL_SKILL_DOCUMENT_GREP_GLOB,
} from './localSkillDocumentRead';
import { shouldOmitUnfocusedLocalSkillFile } from './localSkillFocus';
import {
    isLocalSkillAudioFile,
    isLocalSkillImageFile,
    isLocalSkillVideoFile,
    LOCAL_SKILL_AUDIO_MAX_BYTES,
    mimeForLocalSkillMedia,
} from './localSkillAssetKinds';
import { emitLocalSkillFileWrite } from './localSkillFileEvents';
import { LOCAL_SKILL_TEXT_EXTS as TEXT_EXTS, LOCAL_SKILL_CODE_EXTS as CODE_EXTS } from './localSkillFileTypes';

export const LOCAL_SKILL_TEXT_READ_LIMIT = 256 * 1024;
export const LOCAL_SKILL_TREE_MAX_ENTRIES = 400;
export const LOCAL_SKILL_TREE_MAX_DEPTH = 6;
export const LOCAL_SKILL_GREP_MAX_HITS = 80;
export const LOCAL_SKILL_GREP_MAX_FILES = 80;
const LOCAL_SKILL_GREP_PAGE_CHARS = 3200;
/** 本轮整理稿 / 提示词等生成物，避免下次当素材再读一遍。 */
export const LOCAL_SKILL_OUTPUT_DIR = 'outputs';

const SKIP_DIR_NAMES = new Set([
    'node_modules',
    '.git',
    '.svn',
    '.hg',
    '__pycache__',
    '.local-skill',
    '.DS_Store',
    LOCAL_SKILL_OUTPUT_DIR,
]);

export function isSkippedLocalSkillEntryName(name: string, coding = false): boolean {
    const n = String(name || '').trim();
    if (!n || n === '.' || n === '..') return true;
    if (coding && n === LOCAL_SKILL_OUTPUT_DIR) return false;
    if (SKIP_DIR_NAMES.has(n)) return true;
    if (n.includes('.qdm-bak') || n.includes('.qdm-tmp')) return true;
    return false;
}

/** 路径任一段是 outputs / 备份时，整段视为隐藏（含直接 list_dir("…/outputs")）。 */
export function isLocalSkillSkippedRelPath(relPath: string, coding = false): boolean {
    const n = String(relPath || '').replace(/\\/g, '/').replace(/^\.\//, '').replace(/\/+$/, '');
    if (!n || n === '.') return false;
    return n.split('/').some((seg) => isSkippedLocalSkillEntryName(seg, coding));
}

function hasIllegalLocalSkillPathChars(path: string): boolean {
    return /[\u0000-\u001f\u007f]/.test(String(path || ''));
}

export function sameLocalSkillAbsPath(a: string, b: string): boolean {
    return normalizeSlashes(a).toLowerCase() === normalizeSlashes(b).toLowerCase();
}

/** 新生成的 md（非 SKILL/AGENTS/README、尚未存在）落到 outputs/，避免下次当源稿复读。 */
export function parkLocalSkillGeneratedMarkdownRelPath(relPath: string, existed: boolean): string {
    const n = normalizeSlashes(String(relPath || '').trim()).replace(/^\.\//, '');
    if (existed || !n || n === '.') return n;
    if (n === LOCAL_SKILL_OUTPUT_DIR || n.startsWith(`${LOCAL_SKILL_OUTPUT_DIR}/`)) return n;
    if (!/\.(md|markdown)$/i.test(n)) return n;
    const base = n.split('/').pop() || n;
    if (/^(skill|agents|readme)(\.md)?$/i.test(base)) return n;
    return `${LOCAL_SKILL_OUTPUT_DIR}/${base}`;
}

export function isLocalSkillCodeFile(path: string): boolean {
    return isLocalSkillTextFile(path) || CODE_EXTS.has(extOf(path));
}

const MAX_UNDO_ENTRIES = 40;
const MAX_UNDO_BYTES = 8 * 1024 * 1024;

export type LocalSkillDirEntry = {
    name: string;
    relPath: string;
    kind: 'dir' | 'file';
    size?: number;
    isSymlink?: boolean;
};

export type LocalSkillTreeNode = {
    name: string;
    relPath: string;
    kind: 'dir' | 'file';
    size?: number;
    children?: LocalSkillTreeNode[];
};

export type LocalSkillReadResult = {
    relPath: string;
    absPath: string;
    content: string;
    truncated: boolean;
    nextOffset?: number;
    lineCount: number;
    byteLength: number;
    extracted?: boolean;
};

export type LocalSkillGrepHit = {
    relPath: string;
    line: number;
    text: string;
};

export type LocalSkillWriteResult = {
    undoId: string;
    transactionId: string;
    absPath: string;
    relPath: string;
    added: number;
    removed: number;
    created: boolean;
    atomic: true;
    preview: string;
};

type UndoEntry = {
    id: string;
    absPath: string;
    rootPath: string;
    existed: boolean;
    previousContent?: string;
    writtenContent?: string;
    bytes: number;
};

const undoById = new Map<string, UndoEntry>();
let undoBytes = 0;

function extOf(name: string): string {
    const i = name.lastIndexOf('.');
    if (i < 0) return '';
    return name.slice(i + 1).toLowerCase();
}

export function isLocalSkillTextFile(name: string): boolean {
    const base = name.replace(/\\/g, '/').split('/').pop() || name;
    if (/^skill(\.md)?$/i.test(base)) return true;
    const ext = extOf(base);
    return !ext || TEXT_EXTS.has(ext);
}

export { isLocalSkillDocumentFile, isLocalSkillImageFile, isLocalSkillVideoFile };

export function isLocalSkillReadableFile(name: string): boolean {
    return isLocalSkillCodeFile(name) || isLocalSkillDocumentFile(name);
}

function normalizeSlashes(p: string): string {
    return p.replace(/\\/g, '/').replace(/\/+$/, '');
}

function joinPath(root: string, rel: string): string {
    const r = normalizeSlashes(root);
    const rest = normalizeSlashes(rel).replace(/^\/+/, '');
    if (!rest || rest === '.') return r;
    return `${r}/${rest}`;
}

function parentDir(absPath: string): string {
    const n = normalizeSlashes(absPath);
    const i = n.lastIndexOf('/');
    return i > 0 ? n.slice(0, i) : n;
}

function fileName(absPath: string): string {
    const n = normalizeSlashes(absPath);
    const i = n.lastIndexOf('/');
    return i >= 0 ? n.slice(i + 1) : n;
}

function toWindowsPath(p: string): string {
    if (/^[a-zA-Z]:\//.test(p)) return p.replace(/\//g, '\\');
    return p;
}

export function toLocalSkillRelPath(rootPath: string, absPath: string): string {
    const root = normalizeSlashes(rootPath).toLowerCase();
    const abs = normalizeSlashes(absPath);
    const absKey = abs.toLowerCase();
    if (absKey === root) return '.';
    if (absKey.startsWith(`${root}/`)) return abs.slice(root.length + 1);
    // 工作区外路径必须保留完整身份。若只返回 basename，预览时会被再次
    // 拼到工作区根目录，形成 "<workspace>/<external basename>" 的假路径。
    return abs;
}

export function isAbsoluteLocalPath(path: string): boolean {
    const raw = String(path || '').trim();
    return /^[a-zA-Z]:[\\/]/.test(raw) || raw.startsWith('/');
}

export function isPathInsideLocalSkillRoot(rootPath: string, absPath: string): boolean {
    const root = normalizeSlashes(rootPath).toLowerCase();
    const abs = normalizeSlashes(absPath).toLowerCase();
    return abs === root || abs.startsWith(`${root}/`);
}

export function isProtectedLocalSystemPath(absPath: string): boolean {
    const n = normalizeSlashes(absPath).toLowerCase();
    return (
        /^[a-z]:$/.test(n) ||
        n === 'c:/windows' ||
        n.startsWith('c:/windows/') ||
        n === 'c:/program files' ||
        n.startsWith('c:/program files/') ||
        n === 'c:/program files (x86)' ||
        n.startsWith('c:/program files (x86)/') ||
        n === 'c:/programdata' ||
        n.startsWith('c:/programdata/')
    );
}

function normalizeAbsoluteLocalPath(raw: string): string {
    const normalized = normalizeSlashes(raw);
    const driveMatch = /^([a-zA-Z]:)(?:\/(.*))?$/.exec(normalized);
    if (driveMatch) {
        const parts: string[] = [];
        for (const seg of (driveMatch[2] || '').split('/')) {
            if (!seg || seg === '.') continue;
            if (seg === '..') { parts.pop(); continue; }
            parts.push(seg);
        }
        return parts.length ? `${driveMatch[1]}/${parts.join('/')}` : driveMatch[1];
    }
    const isUnc = normalized.startsWith('//');
    const parts: string[] = [];
    for (const seg of normalized.replace(/^\/+/, '').split('/')) {
        if (!seg || seg === '.') continue;
        if (seg === '..') { parts.pop(); continue; }
        parts.push(seg);
    }
    return isUnc ? `//${parts.join('/')}` : `/${parts.join('/')}`;
}

export function resolveInsideLocalSkillRoot(
    rootPath: string,
    relPath: string,
    access: LocalSkillPathAccess = 'workspace',
): string {
    const root = normalizeSlashes(String(rootPath || '').trim());
    if (!root) throw new Error('未选择 Local Skill 目录');
    if (hasIllegalLocalSkillPathChars(root) || hasIllegalLocalSkillPathChars(String(relPath || ''))) {
        throw new Error('路径含非法控制字符');
    }
    let raw = String(relPath || '.').trim() || '.';
    if (isAbsoluteLocalPath(raw)) {
        const normalized = normalizeAbsoluteLocalPath(raw);
        if (access !== 'full' && !isPathInsideLocalSkillRoot(root, normalized)) {
            throw new Error('当前为工作区权限。要访问电脑其他文件，请把权限改为「完全访问」。');
        }
        return normalized;
    }
    const cleaned = normalizeSlashes(raw).replace(/^\/+/, '');
    if (!cleaned || cleaned === '.') return root;
    const parts: string[] = [];
    for (const seg of cleaned.split('/')) {
        if (!seg || seg === '.') continue;
        if (seg === '..') {
            if (access !== 'full') throw new Error('路径不允许跳出 Skill 目录');
            parts.pop();
            continue;
        }
        parts.push(seg);
    }
    const abs = parts.length ? `${root}/${parts.join('/')}` : root;
    if (access !== 'full' && !isPathInsideLocalSkillRoot(root, abs)) {
        throw new Error('路径不在 Skill 目录内');
    }
    return abs;
}

export async function probeLocalSkillPathKind(
    rootPath: string,
    relPath: string,
    access: LocalSkillPathAccess = 'workspace',
): Promise<'dir' | 'file'> {
    const abs = resolveInsideLocalSkillRoot(rootPath, relPath, access);
    try {
        const { stat } = await fsPlugin();
        const info = await stat(toWindowsPath(abs));
        if (info.isDirectory) return 'dir';
        return 'file';
    } catch {
        try {
            await listLocalSkillDir(rootPath, relPath, access);
            return 'dir';
        } catch {
            return 'file';
        }
    }
}

let fsPluginModule: Promise<typeof import('@tauri-apps/plugin-fs')> | undefined;
function fsPlugin() {
    return (fsPluginModule ??= import('@tauri-apps/plugin-fs'));
}

export async function localSkillPathExists(absPath: string): Promise<boolean> {
    const { exists } = await fsPlugin();
    return exists(toWindowsPath(absPath));
}

async function ensureParentDir(absPath: string): Promise<void> {
    const { mkdir } = await fsPlugin();
    const dir = parentDir(absPath);
    await mkdir(toWindowsPath(dir), { recursive: true });
}

function evictUndoIfNeeded(): void {
    while ((undoById.size > MAX_UNDO_ENTRIES || undoBytes > MAX_UNDO_BYTES) && undoById.size > 0) {
        const first = undoById.keys().next().value as string | undefined;
        if (!first) break;
        const entry = undoById.get(first);
        undoById.delete(first);
        if (entry) undoBytes = Math.max(0, undoBytes - entry.bytes);
    }
}

function rememberUndo(entry: Omit<UndoEntry, 'bytes'>): string {
    const bytes = ((entry.previousContent?.length || 0) + (entry.writtenContent?.length || 0)) * 2;
    undoById.set(entry.id, { ...entry, bytes });
    undoBytes += bytes;
    evictUndoIfNeeded();
    return entry.id;
}

export function lineDiffStats(oldText: string, newText: string): { added: number; removed: number } {
    const oldLines = oldText.split('\n');
    const newLines = newText.split('\n');
    const oldCount = new Map<string, number>();
    for (const line of oldLines) oldCount.set(line, (oldCount.get(line) || 0) + 1);
    let removed = 0;
    let added = 0;
    const used = new Map<string, number>();
    for (const line of newLines) {
        const have = oldCount.get(line) || 0;
        const taken = used.get(line) || 0;
        if (taken < have) used.set(line, taken + 1);
        else added += 1;
    }
    for (const [line, count] of oldCount) {
        const kept = used.get(line) || 0;
        removed += Math.max(0, count - kept);
    }
    return { added, removed };
}

/** Compact review excerpt for the Agent timeline; the full file remains on disk only. */
export function buildLocalSkillDiffPreview(
    relPath: string,
    oldText: string,
    newText: string,
    maxChars = 1600,
): string {
    const before = oldText.split('\n');
    const after = newText.split('\n');
    let prefix = 0;
    while (prefix < before.length && prefix < after.length && before[prefix] === after[prefix]) prefix += 1;
    let suffix = 0;
    while (
        suffix < before.length - prefix
        && suffix < after.length - prefix
        && before[before.length - suffix - 1] === after[after.length - suffix - 1]
    ) suffix += 1;
    const contextStart = Math.max(0, prefix - 2);
    const beforeEnd = Math.min(before.length, before.length - suffix + 2);
    const afterEnd = Math.min(after.length, after.length - suffix + 2);
    const removed = before.slice(contextStart, beforeEnd).map((line) => `- ${line}`);
    const added = after.slice(contextStart, afterEnd).map((line) => `+ ${line}`);
    const preview = [
        `--- ${relPath}`,
        `+++ ${relPath}`,
        `@@ ${prefix + 1} @@`,
        // Interleave sides so a long removal cannot consume the entire review excerpt.
        ...Array.from({ length: Math.max(removed.length, added.length) }, (_, index) => [removed[index], added[index]].filter(line => line !== undefined)).flat(),
    ].join('\n');
    return preview.length <= maxChars ? preview : `${preview.slice(0, Math.max(0, maxChars - 16))}\n…（预览已截断）`;
}

function localSkillTransactionPath(absPath: string, kind: 'tmp' | 'bak', transactionId: string): string {
    return `${parentDir(absPath)}/.${fileName(absPath)}.qdm-${kind}-${transactionId}`;
}

async function removeLocalSkillTransactionFile(absPath: string): Promise<void> {
    try {
        if (!(await localSkillPathExists(absPath))) return;
        const { remove } = await fsPlugin();
        await remove(toWindowsPath(absPath));
    } catch {
        /* best-effort cleanup only */
    }
}

/** Write in the same directory, then atomically swap; restore the old file if commit fails. */
export async function atomicWriteLocalSkillText(
    absPath: string,
    content: string,
    existed: boolean,
    transactionId: string,
    expectedContent?: string,
): Promise<void> {
    const tempPath = localSkillTransactionPath(absPath, 'tmp', transactionId);
    const backupPath = localSkillTransactionPath(absPath, 'bak', transactionId);
    const { rename, writeTextFile, readTextFile } = await fsPlugin();
    let backedUp = false;
    let committed = false;
    try {
        await writeTextFile(toWindowsPath(tempPath), content);
        if (existed) {
            await rename(toWindowsPath(absPath), toWindowsPath(backupPath));
            backedUp = true;
            if (expectedContent !== undefined && await readTextFile(toWindowsPath(backupPath)) !== expectedContent) {
                throw new Error('文件在编辑过程中已变化，请重新读取后再修改。');
            }
            if (expectedContent !== undefined && await localSkillPathExists(absPath)) throw new Error('编辑期间目标已被重新创建。');
        }
        await rename(toWindowsPath(tempPath), toWindowsPath(absPath));
        committed = true;
    } catch (error) {
        if (backedUp && !committed) {
            try {
                if (await localSkillPathExists(absPath)) throw new Error(`目标已有新的文件，原文件保存在 ${backupPath}`);
                if (await localSkillPathExists(backupPath)) {
                    await rename(toWindowsPath(backupPath), toWindowsPath(absPath));
                    backedUp = false;
                }
            } catch (rollbackError) {
                throw new Error(
                    `文件提交失败且自动回滚失败：${error instanceof Error ? error.message : String(error)}；`
                    + `${rollbackError instanceof Error ? rollbackError.message : String(rollbackError)}`,
                );
            }
        }
        throw error;
    } finally {
        await removeLocalSkillTransactionFile(tempPath);
        if (committed && backedUp) await removeLocalSkillTransactionFile(backupPath);
    }
}

export async function listLocalSkillDir(
    rootPath: string,
    relPath = '.',
    access: LocalSkillPathAccess = 'workspace',
    options?: { coding?: boolean },
): Promise<LocalSkillDirEntry[]> {
    if (isLocalSkillSkippedRelPath(relPath, options?.coding)) return [];
    const { readDir } = await fsPlugin();
    const abs = resolveInsideLocalSkillRoot(rootPath, relPath, access);
    let entries: Array<{ name?: string | null; isDirectory?: boolean; isSymlink?: boolean }> = [];
    try {
        entries = await readDir(toWindowsPath(abs));
    } catch (error) {
        const msg = error instanceof Error ? error.message : String(error);
        throw new Error(`无法列出目录 ${toWindowsPath(abs)}：${msg}`);
    }
    const out: LocalSkillDirEntry[] = [];
    for (const entry of entries) {
        const name = String(entry.name || '');
        if (isSkippedLocalSkillEntryName(name, options?.coding)) continue;
        const childRel = relPath === '.' || relPath === '' ? name : `${normalizeSlashes(relPath)}/${name}`;
        out.push({
            name,
            relPath: childRel,
            kind: entry.isDirectory ? 'dir' : 'file',
            ...(entry.isSymlink ? { isSymlink: true } : {}),
        });
    }
    out.sort((a, b) => {
        if (a.kind !== b.kind) return a.kind === 'dir' ? -1 : 1;
        return a.name.localeCompare(b.name, 'zh');
    });
    return out;
}

async function walkTree(
    rootPath: string,
    relPath: string,
    depth: number,
    budget: { left: number },
    focusTokens: string[] = [],
): Promise<LocalSkillTreeNode[]> {
    if (budget.left <= 0 || depth > LOCAL_SKILL_TREE_MAX_DEPTH) return [];
    const entries = await listLocalSkillDir(rootPath, relPath);
    const nodes: LocalSkillTreeNode[] = [];
    for (const entry of entries) {
        if (shouldOmitUnfocusedLocalSkillFile(entry.name, entry.kind, focusTokens)) continue;
        if (budget.left <= 0) break;
        budget.left -= 1;
        const node: LocalSkillTreeNode = {
            name: entry.name,
            relPath: entry.relPath,
            kind: entry.kind,
        };
        if (entry.kind === 'dir' && depth < LOCAL_SKILL_TREE_MAX_DEPTH) {
            node.children = await walkTree(rootPath, entry.relPath, depth + 1, budget, focusTokens);
        }
        nodes.push(node);
    }
    return nodes;
}

export async function buildLocalSkillTreeSummary(
    rootPath: string,
    focusTokens: string[] = [],
): Promise<LocalSkillTreeNode[]> {
    return walkTree(rootPath, '.', 1, { left: LOCAL_SKILL_TREE_MAX_ENTRIES }, focusTokens);
}

export function formatLocalSkillTree(nodes: LocalSkillTreeNode[], indent = ''): string {
    const lines: string[] = [];
    for (const node of nodes) {
        const mark = node.kind === 'dir' ? '/' : '';
        lines.push(`${indent}${node.name}${mark}`);
        if (node.children?.length) {
            lines.push(formatLocalSkillTree(node.children, `${indent}  `));
        }
    }
    return lines.join('\n');
}

function expandGlobBraces(pattern: string): string[] {
    const match = pattern.match(/\{([^}]+)\}/);
    if (!match || match.index == null) return [pattern];
    const matchIndex = match.index;
    const parts = match[1].split(',').map((p) => p.trim()).filter(Boolean);
    if (parts.length === 0) return [pattern];
    return parts.flatMap((part) =>
        expandGlobBraces(pattern.slice(0, matchIndex) + part + pattern.slice(matchIndex + match[0].length)),
    );
}

function globToRegExp(pattern: string): RegExp {
    const src = normalizeSlashes(pattern).replace(/^\/+/, '');
    let out = '^';
    for (let i = 0; i < src.length; i += 1) {
        const ch = src[i];
        if (ch === '*') {
            if (src[i + 1] === '*') {
                out += '.*';
                i += 1;
                if (src[i + 1] === '/') i += 1;
            } else {
                out += '[^/]*';
            }
        } else if (ch === '?') {
            out += '[^/]';
        } else if ('\\^$+{}[]()|'.includes(ch)) {
            out += `\\${ch}`;
        } else {
            out += ch;
        }
    }
    out += '$';
    return new RegExp(out, 'i');
}

const LOCAL_SKILL_READ_IO = 8;

export async function globLocalSkillFiles(
    rootPath: string,
    pattern: string,
    maxHits = 80,
    options?: { coding?: boolean; deep?: boolean; signal?: AbortSignal },
): Promise<string[]> {
    const regexes = expandGlobBraces(pattern || '**/*').map((p) => globToRegExp(p));
    const hits: string[] = [];
    let level: Array<{ rel: string; depth: number }> = [{ rel: '.', depth: 1 }];
    while (level.length && hits.length < maxHits) {
        options?.signal?.throwIfAborted();
        const batch = level.splice(0, LOCAL_SKILL_READ_IO);
        const next: Array<{ rel: string; depth: number }> = [];
        const listings = await Promise.all(batch.map(job => listLocalSkillDir(rootPath, job.rel, 'workspace', options)));
        for (const [index, entries] of listings.entries()) {
            const job = batch[index];
            for (const entry of entries) {
                if (entry.isSymlink) continue;
                if (entry.kind === 'dir') {
                    if (options?.deep || job.depth < LOCAL_SKILL_TREE_MAX_DEPTH + 2) next.push({ rel: entry.relPath, depth: job.depth + 1 });
                } else if (hits.length < maxHits && regexes.some((re) => re.test(entry.relPath.replace(/\\/g, '/')))) {
                    hits.push(entry.relPath);
                }
            }
        }
        level = next.concat(level);
    }
    return hits.slice(0, maxHits);
}

export async function readLocalSkillText(
    rootPath: string,
    relPath: string,
    options?: { offset?: number; limit?: number; full?: boolean; access?: LocalSkillPathAccess; coding?: boolean; fresh?: boolean },
): Promise<LocalSkillReadResult> {
    const abs = resolveInsideLocalSkillRoot(rootPath, relPath, options?.access ?? 'workspace');
    if (isLocalSkillImageFile(abs) && extOf(abs) !== 'svg') throw new Error('这是图片二进制，请用 view_image 查看像素，不要当文本读取。');
    // ponytail: same-turn cache. Commands and writes already drop it; pass fresh when a preview must see disk.
    if (options?.fresh) invalidateLocalSkillFileCache(rootPath, abs);
    const extractedDoc = isLocalSkillDocumentFile(abs);
    let raw = peekLocalSkillFileCache(rootPath, abs);
    let extracted = extractedDoc && raw != null;
    if (raw == null) {
        if (extractedDoc) {
            const { readFile } = await fsPlugin();
            const bytes = await readFile(toWindowsPath(abs));
            raw = await extractLocalSkillDocumentText(abs, bytes);
            putLocalSkillFileCache(rootPath, abs, raw);
            extracted = true;
        } else {
            if (isLocalSkillVideoFile(abs)) {
                throw new Error('这是视频素材，请发到画布 video-input，不要当文本读。');
            }
            if (!isLocalSkillCodeFile(abs) && extOf(abs) && !isLocalSkillImageFile(abs)) {
                throw new Error(
                    `无法把 .${extOf(abs)} 当纯文本读。图片请用 view_image；视频请发到画布。`,
                );
            }
            const { readTextFile } = await fsPlugin();
            raw = await readTextFile(toWindowsPath(abs));
            putLocalSkillFileCache(rootPath, abs, raw);
            extracted = false;
        }
    }
    const allLines = raw.split('\n');
    const offset = Math.max(0, Math.floor(options?.offset || 0));
    const limit = options?.limit && options.limit > 0 ? Math.floor(options.limit) : undefined;
    let content = offset > 0 ? allLines.slice(offset).join('\n') : raw;
    let truncated = false;
    if (options?.full) {
        content = raw; // keep full disk text for undo snapshots and real grep line numbers
    } else if (limit != null) {
        content = allLines.slice(offset, offset + limit).join('\n');
        truncated = offset + limit < allLines.length || offset > 0;
    } else if (content.length > LOCAL_SKILL_TEXT_READ_LIMIT) {
        const head = content.slice(0, Math.floor(LOCAL_SKILL_TEXT_READ_LIMIT * 0.7));
        const tail = content.slice(-Math.floor(LOCAL_SKILL_TEXT_READ_LIMIT * 0.2));
        content = `${head}\n\n…（已截断，共 ${allLines.length} 行 / ${raw.length} 字符，请用 offset/limit 分段读取）\n\n${tail}`;
        truncated = true;
    } else if (offset > 0) {
        truncated = true;
    }
    return {
        relPath: toLocalSkillRelPath(rootPath, abs),
        absPath: abs,
        content,
        truncated,
        nextOffset: !options?.full && limit != null && offset + limit < allLines.length ? offset + limit : undefined,
        lineCount: allLines.length,
        byteLength: raw.length,
        extracted,
    };
}

/** 按文件头魔数识别常见栅格图真实 MIME，避免扩展名与实际字节不符导致 API 报 media_type mismatch。 */
export function sniffLocalSkillImageMime(bytes: Uint8Array): string | null {
    if (bytes.byteLength < 4) return null;
    if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
    if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return 'image/png';
    if (bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x38) return 'image/gif';
    if (
        bytes.byteLength >= 12 &&
        bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 &&
        bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50
    ) return 'image/webp';
    if (bytes[0] === 0x42 && bytes[1] === 0x4d) return 'image/bmp';
    return null;
}

async function readLocalSkillMediaFile(
    rootPath: string,
    relPath: string,
    kind: 'image' | 'video' | 'audio',
    options?: { access?: LocalSkillPathAccess; maxBytes?: number },
): Promise<File> {
    const access = options?.access ?? 'workspace';
    const maxBytes = options?.maxBytes ?? (kind === 'video' ? 80 * 1024 * 1024 : 25 * 1024 * 1024);
    const abs = resolveInsideLocalSkillRoot(rootPath, relPath, access);
    if (kind === 'image' && !isLocalSkillImageFile(abs)) throw new Error('不是图片文件');
    if (kind === 'video' && !isLocalSkillVideoFile(abs)) throw new Error('不是视频文件');
    if (kind === 'audio' && !isLocalSkillAudioFile(abs)) throw new Error('不是音频文件');
    const { readFile } = await fsPlugin();
    const bytes = await readFile(toWindowsPath(abs));
    if (bytes.byteLength === 0) {
        throw new Error(kind === 'video' ? '视频文件为空' : kind === 'audio' ? '音频文件为空' : '图片文件为空');
    }
    if (bytes.byteLength > maxBytes) {
        const mb = Math.round(bytes.byteLength / 1024 / 1024);
        if (kind === 'audio') throw new Error(`音频过大（${mb}MB），请压缩或裁剪后重试`);
        throw new Error(kind === 'video' ? `视频过大（${mb}MB）` : `图片过大（${Math.round(bytes.byteLength / 1024)}KB），请换更小的图`);
    }
    const mime = kind === 'image' ? (sniffLocalSkillImageMime(bytes) || mimeForLocalSkillMedia(abs)) : mimeForLocalSkillMedia(abs);
    return new File([bytes], fileName(abs), { type: mime });
}

/** 读盘为 File，供发送到画布 / OSS 上传（比 view_image 的 2MB 限制更大）。 */
export async function readLocalSkillImageFile(
    rootPath: string,
    relPath: string,
    options?: { access?: LocalSkillPathAccess; maxBytes?: number },
): Promise<File> {
    return readLocalSkillMediaFile(rootPath, relPath, 'image', options);
}

export async function readLocalSkillVideoFile(
    rootPath: string,
    relPath: string,
    options?: { access?: LocalSkillPathAccess; maxBytes?: number },
): Promise<File> {
    return readLocalSkillMediaFile(rootPath, relPath, 'video', options);
}
export async function readLocalSkillAudioFile(rootPath: string, relPath: string, access: LocalSkillPathAccess = 'workspace'): Promise<File> {
    return readLocalSkillMediaFile(rootPath, relPath, 'audio', { access, maxBytes: LOCAL_SKILL_AUDIO_MAX_BYTES });
}

export async function readLocalSkillDocumentFile(rootPath: string, relPath: string, access: LocalSkillPathAccess = 'workspace'): Promise<File> {
    const abs = resolveInsideLocalSkillRoot(rootPath, relPath, access);
    if (!isLocalSkillDocumentFile(abs)) throw new Error('不是支持的文档文件');
    const { readFile } = await fsPlugin();
    const bytes = await readFile(toWindowsPath(abs));
    return new File([bytes], fileName(abs), { type: /\.pdf$/i.test(abs) ? 'application/pdf' : 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' });
}

export async function readLocalSkillImageBytes(
    rootPath: string,
    relPath: string,
    maxBytes = 2 * 1024 * 1024,
    access: LocalSkillPathAccess = 'workspace',
): Promise<{ absPath: string; relPath: string; mime: string; base64: string }> {
    const file = await readLocalSkillImageFile(rootPath, relPath, { access, maxBytes });
    const buf = await file.arrayBuffer();
    const bytes = new Uint8Array(buf);
    let binary = '';
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
        binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
    }
    const absPath = resolveInsideLocalSkillRoot(rootPath, relPath, access);
    return {
        absPath,
        relPath: toLocalSkillRelPath(rootPath, absPath),
        mime: file.type || 'image/png',
        base64: btoa(binary),
    };
}

const VISION_DIRECT_IMAGE_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);

/** 读取本地图片供对话视觉模型查看：保持原图不落公网 OSS，同时对超 2MB/2048px 或 BMP/SVG 自动压缩转码。 */
export async function readLocalSkillImageForVision(
    rootPath: string,
    relPath: string,
    access: LocalSkillPathAccess = 'workspace',
): Promise<{ absPath: string; relPath: string; dataUrl: string }> {
    const absPath = resolveInsideLocalSkillRoot(rootPath, relPath, access);
    const outRelPath = toLocalSkillRelPath(rootPath, absPath);
    const file = await readLocalSkillImageFile(rootPath, relPath, { access, maxBytes: 25 * 1024 * 1024 });
    const mime = file.type || 'image/png';
    if (typeof URL?.createObjectURL === 'function' && typeof Image === 'function' && typeof document !== 'undefined') {
        const { CHAT_API_IMAGE_COMPRESS_DEFAULTS } = await import('./agentAliyunOssMedia');
        const maxBytes = CHAT_API_IMAGE_COMPRESS_DEFAULTS.maxSizePerImage;
        const maxDim = CHAT_API_IMAGE_COMPRESS_DEFAULTS.maxDimension;
        const targetBytes = CHAT_API_IMAGE_COMPRESS_DEFAULTS.targetSizeBytes;
        const objectUrl = URL.createObjectURL(file);
        try {
            let needsCompress = !VISION_DIRECT_IMAGE_MIMES.has(mime) || file.size > maxBytes;
            if (!needsCompress) {
                try {
                    const { getImageDimensions } = await import('./image');
                    const dims = await getImageDimensions(objectUrl);
                    if (dims.w > maxDim || dims.h > maxDim) needsCompress = true;
                } catch {
                    needsCompress = true;
                }
            }
            if (needsCompress) {
                const { compressImageForAPI } = await import('./image');
                const dataUrl = await compressImageForAPI(objectUrl, targetBytes, maxBytes, maxDim);
                return { absPath, relPath: outRelPath, dataUrl };
            }
        } finally {
            URL.revokeObjectURL(objectUrl);
        }
    }
    const bytes = new Uint8Array(await file.arrayBuffer());
    let binary = '';
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
        binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
    }
    return { absPath, relPath: outRelPath, dataUrl: `data:${mime};base64,${btoa(binary)}` };
}

/** 文件大小和修改时间；读不到时为空串。用来判断回读之后文件有没有再被改过。 */
export async function localSkillFileStamp(rootPath: string, relPath: string, access: LocalSkillPathAccess = 'workspace'): Promise<string> {
    try {
        const { stat } = await fsPlugin();
        const info = await stat(toWindowsPath(resolveInsideLocalSkillRoot(rootPath, relPath, access)));
        return `${info.size}:${info.mtime ? new Date(info.mtime).getTime() : ''}`;
    } catch {
        return '';
    }
}

export async function grepLocalSkillPage(
    rootPath: string,
    pattern: string,
    glob = LOCAL_SKILL_DOCUMENT_GREP_GLOB,
    options?: { coding?: boolean; cursor?: string; signal?: AbortSignal },
) {
    const cursor = options?.cursor || '0:0';
    const [startFile, startLine] = cursor.split(':').map(Number);
    if (!/^\d+:\d+$/.test(cursor) || !Number.isSafeInteger(startFile + LOCAL_SKILL_GREP_MAX_FILES + 1) || !Number.isSafeInteger(startLine)) {
        throw new Error('请使用上次 grep 返回的 nextCursor 继续同一查询。');
    }
    let re: RegExp;
    try {
        re = new RegExp(pattern, 'i');
    } catch {
        re = new RegExp(pattern.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    }
    const end = startFile + LOCAL_SKILL_GREP_MAX_FILES;
    options?.signal?.throwIfAborted();
    const files = await globLocalSkillFiles(rootPath, glob, end + 1, { ...options, deep: true });
    const hits: LocalSkillGrepHit[] = [];
    const unreadableFiles: string[] = [];
    let scannedFiles = 0;
    let hitChars = 0;
    const page = (nextCursor?: string) => ({ complete: !nextCursor, nextCursor, scannedFiles, unreadableFiles, hits });
    for (let index = startFile; index < Math.min(end, files.length); index += LOCAL_SKILL_READ_IO) {
        options?.signal?.throwIfAborted();
        const batch = files.slice(index, Math.min(end, index + LOCAL_SKILL_READ_IO));
        const reads = await Promise.all(batch.map(rel => isLocalSkillReadableFile(rel)
            ? readLocalSkillText(rootPath, rel, { full: true, coding: options?.coding }).catch(() => null) : undefined));
        for (const [offset, read] of reads.entries()) {
            const rel = batch[offset];
            scannedFiles++;
            if (read === null) unreadableFiles.push(rel);
            if (read) {
                const lines = read.content.split('\n');
                const file = index + offset;
                for (let line = file === startFile ? startLine : 0; line < lines.length; line++) {
                    if (!re.test(lines[line])) continue;
                    const hit = { relPath: rel, line: line + 1, text: lines[line].slice(0, 240) };
                    const size = JSON.stringify(hit).length + 1;
                    if (hits.length && (hits.length >= LOCAL_SKILL_GREP_MAX_HITS || hitChars + size > LOCAL_SKILL_GREP_PAGE_CHARS)) return page(`${file}:${line}`);
                    hits.push(hit);
                    hitChars += size;
                }
            }
        }
    }
    return page(files.length > end ? `${end}:0` : undefined);
}

// The positional PTC API returns an array; model-facing tools use the paged result.
export async function grepLocalSkillFiles(rootPath: string, pattern: string, glob?: string, options?: { coding?: boolean }): Promise<LocalSkillGrepHit[]> {
    const hits: LocalSkillGrepHit[] = [];
    let cursor: string | undefined;
    do {
        const result = await grepLocalSkillPage(rootPath, pattern, glob, { ...options, cursor });
        hits.push(...result.hits.slice(0, LOCAL_SKILL_GREP_MAX_HITS - hits.length));
        cursor = result.nextCursor;
    } while (cursor && hits.length < LOCAL_SKILL_GREP_MAX_HITS);
    return hits;
}

export async function findLocalSkillInstructionFile(rootPath: string, coding = false): Promise<string | null> {
    const candidates = coding ? ['AGENTS.override.md', 'AGENTS.md'] : ['SKILL.md', 'SKILL', 'skill.md', 'AGENTS.md', 'agents.md'];
    for (const name of candidates) {
        const abs = resolveInsideLocalSkillRoot(rootPath, name);
        if (await localSkillPathExists(abs)) return name;
    }
    if (coding) return null;
    try {
        const top = await listLocalSkillDir(rootPath, '.');
        const hit = top.find((e) => e.kind === 'file' && /^skill(\.md)?$/i.test(e.name));
        return hit?.relPath ?? null;
    } catch {
        return null;
    }
}

function assertWritableFileTarget(rootPath: string, absPath: string): void {
    if (sameLocalSkillAbsPath(rootPath, absPath)) {
        throw new Error('不能把工作区根目录当成文件写入。请写到具体文件，例如 outputs/整理稿.md');
    }
    const name = fileName(absPath);
    if (!name || name === '.' || name === '..') {
        throw new Error('写入路径缺少文件名');
    }
}

function assertNotWorkspaceRoot(rootPath: string, absPath: string, action: string): void {
    if (sameLocalSkillAbsPath(rootPath, absPath)) {
        throw new Error(`不能${action}工作区根目录`);
    }
}

export async function writeLocalSkillText(
    rootPath: string,
    relPath: string,
    content: string,
    access: LocalSkillPathAccess = 'workspace',
    options?: { preservePath?: boolean; expectedContent?: string },
): Promise<LocalSkillWriteResult> {
    const requestedAbs = resolveInsideLocalSkillRoot(rootPath, relPath, access);
    if (options?.preservePath) invalidateLocalSkillFileCache(rootPath, requestedAbs);
    assertNotProtectedSystemPath(requestedAbs);
    assertWritableFileTarget(rootPath, requestedAbs);
    const requestedExisted = await localSkillPathExists(requestedAbs);
    if (!requestedExisted && options?.expectedContent !== undefined) throw new Error('文件在编辑过程中已删除，请重新读取。');
    if (requestedExisted) {
        const kind = await assertPathKind(requestedAbs);
        if (kind === 'dir') throw new Error(`不能覆盖文件夹：${relPath || '.'}`);
    }
    const parkedRel = options?.preservePath ? toLocalSkillRelPath(rootPath, requestedAbs) : parkLocalSkillGeneratedMarkdownRelPath(
        toLocalSkillRelPath(rootPath, requestedAbs),
        requestedExisted,
    );
    const abs =
        parkedRel && parkedRel !== toLocalSkillRelPath(rootPath, requestedAbs)
            ? resolveInsideLocalSkillRoot(rootPath, parkedRel, access)
            : requestedAbs;
    assertWritableFileTarget(rootPath, abs);
    if (isLocalSkillDocumentFile(abs)) {
        throw new Error('不要直接覆盖 pdf / xlsx / docx / wps 等二进制文件。请把抽取或修改后的内容 write_file 到 .csv、.md 或 .txt。');
    }
    const existed = await localSkillPathExists(abs);
    let previousContent: string | undefined;
    if (existed) {
        try {
            const prev = await readLocalSkillText(rootPath, toLocalSkillRelPath(rootPath, abs), {
                full: true,
                access,
                coding: options?.preservePath,
            });
            previousContent = prev.content;
        } catch (error) {
            if (options?.preservePath) throw error;
            previousContent = undefined;
        }
    }
    await ensureParentDir(abs);
    const transactionId = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
    const undoEntry = {
        id: `undo_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
        absPath: abs, rootPath, existed, previousContent, writtenContent: content,
        bytes: ((previousContent?.length || 0) + content.length) * 2,
    };
    if (options?.expectedContent !== undefined && (!existed || previousContent !== options.expectedContent)) throw new Error('文件在编辑过程中已变化，请重新读取后再修改。');
    const undoId = undoEntry.id;
    if (options?.preservePath) await writeLocalSkillRecord(`undo:${undoId}`, undoEntry);
    try {
        await atomicWriteLocalSkillText(abs, content, existed, transactionId, options?.expectedContent);
    } catch (error) {
        invalidateLocalSkillFileCache(rootPath, abs);
        if (options?.preservePath) await writeLocalSkillRecord(`undo:${undoId}`, undefined).catch(() => {});
        throw error;
    }
    rememberUndo(undoEntry);
    putLocalSkillFileCache(rootPath, abs, content);
    const stats = lineDiffStats(previousContent ?? '', content);
    const result: LocalSkillWriteResult = {
        undoId,
        transactionId,
        absPath: abs,
        relPath: toLocalSkillRelPath(rootPath, abs),
        added: existed ? stats.added : content.split('\n').length,
        removed: existed ? stats.removed : 0,
        created: !existed,
        atomic: true,
        preview: buildLocalSkillDiffPreview(toLocalSkillRelPath(rootPath, abs), previousContent ?? '', content, options?.preservePath ? 16000 : 1600),
    };
    emitLocalSkillFileWrite({ rootPath, relPath: result.relPath, absPath: abs });
    return result;
}

export type LocalSkillTransformImageResult = {
    absPath: string;
    relPath: string;
    width: number;
    height: number;
    aspect: string;
    mode: 'crop' | 'pad';
    created: boolean;
};

function parseAspectRatioValue(raw: unknown): number | null {
    if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0) return raw;
    const s = String(raw || '').trim();
    if (!s) return null;
    const m = s.match(/^(\d+(?:\.\d+)?)\s*[:/x×]\s*(\d+(?:\.\d+)?)$/i);
    if (m) {
        const a = Number(m[1]);
        const b = Number(m[2]);
        if (a > 0 && b > 0) return a / b;
    }
    const n = Number(s);
    return Number.isFinite(n) && n > 0 ? n : null;
}

function parsePadColor(raw: string | undefined): { r: number; g: number; b: number; a: number } {
    const s = String(raw || '').trim();
    if (/^transparent$/i.test(s)) return { r: 0, g: 0, b: 0, a: 0 };
    const hex = s.replace(/^#/, '');
    if (/^[0-9a-f]{3}$/i.test(hex)) {
        return {
            r: parseInt(hex[0] + hex[0], 16),
            g: parseInt(hex[1] + hex[1], 16),
            b: parseInt(hex[2] + hex[2], 16),
            a: 255,
        };
    }
    if (/^[0-9a-f]{6}$/i.test(hex)) {
        return {
            r: parseInt(hex.slice(0, 2), 16),
            g: parseInt(hex.slice(2, 4), 16),
            b: parseInt(hex.slice(4, 6), 16),
            a: 255,
        };
    }
    return { r: 0, g: 0, b: 0, a: 255 };
}

function sampleCornerColor(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
): { r: number; g: number; b: number; a: number } {
    const pts: Array<[number, number]> = [
        [0, 0],
        [Math.max(0, w - 1), 0],
        [0, Math.max(0, h - 1)],
        [Math.max(0, w - 1), Math.max(0, h - 1)],
    ];
    let r = 0;
    let g = 0;
    let b = 0;
    let a = 0;
    for (const [x, y] of pts) {
        const d = ctx.getImageData(x, y, 1, 1).data;
        r += d[0];
        g += d[1];
        b += d[2];
        a += d[3];
    }
    return {
        r: Math.round(r / 4),
        g: Math.round(g / 4),
        b: Math.round(b / 4),
        a: Math.round(a / 4),
    };
}

/** 按目标宽高比裁切或补边，直接覆盖/写出图片文件（不走脚本）。 */
export async function transformLocalSkillImage(
    rootPath: string,
    relPath: string,
    options: {
        aspect?: unknown;
        mode?: string;
        outputPath?: string;
        background?: string;
        access?: LocalSkillPathAccess;
    } = {},
): Promise<LocalSkillTransformImageResult> {
    const access = options.access ?? 'workspace';
    const srcAbs = resolveInsideLocalSkillRoot(rootPath, relPath, access);
    if (!isLocalSkillImageFile(srcAbs)) throw new Error('不是图片文件');
    const ext = extOf(srcAbs);
    if (ext === 'svg' || ext === 'gif') {
        throw new Error('暂不支持对该格式做像素变换，请用 png / jpg / webp');
    }
    const targetRatio = parseAspectRatioValue(options.aspect);
    if (!targetRatio) throw new Error('请提供目标比例，例如 aspect="2.49:1" 或 "9:16"');

    const outRel = String(options.outputPath || relPath).trim() || relPath;
    const outAbs = resolveInsideLocalSkillRoot(rootPath, outRel, access);
    const existed = await localSkillPathExists(outAbs);

    const file = await readLocalSkillImageFile(rootPath, relPath, { access, maxBytes: 40 * 1024 * 1024 });
    const bytes = new Uint8Array(await file.arrayBuffer());
    const bitmap = await createImageBitmap(new Blob([bytes], { type: file.type || mimeForLocalSkillMedia(srcAbs) }));
    const srcW = bitmap.width;
    const srcH = bitmap.height;
    if (srcW < 2 || srcH < 2) {
        bitmap.close();
        throw new Error('图片尺寸过小');
    }

    const srcRatio = srcW / srcH;
    const modeRaw = String(options.mode || '').trim().toLowerCase();
    const mode: 'crop' | 'pad' =
        modeRaw === 'crop' || modeRaw === 'cover'
            ? 'crop'
            : modeRaw === 'pad' || modeRaw === 'contain' || modeRaw === 'letterbox'
              ? 'pad'
              : srcRatio > targetRatio
                ? 'pad'
                : 'crop';

    let destW: number;
    let destH: number;
    let sx = 0;
    let sy = 0;
    let sw = srcW;
    let sh = srcH;
    let dx = 0;
    let dy = 0;
    let dw = srcW;
    let dh = srcH;

    if (mode === 'crop') {
        if (srcRatio > targetRatio) {
            sw = Math.max(1, Math.round(srcH * targetRatio));
            sx = Math.max(0, Math.round((srcW - sw) / 2));
        } else {
            sh = Math.max(1, Math.round(srcW / targetRatio));
            sy = Math.max(0, Math.round((srcH - sh) / 2));
        }
        destW = sw;
        destH = sh;
        dw = destW;
        dh = destH;
    } else if (srcRatio > targetRatio) {
        destW = srcW;
        destH = Math.max(1, Math.round(srcW / targetRatio));
        dy = Math.round((destH - srcH) / 2);
    } else {
        destH = srcH;
        destW = Math.max(1, Math.round(srcH * targetRatio));
        dx = Math.round((destW - srcW) / 2);
    }

    const MAX = 8192;
    if (destW > MAX || destH > MAX) {
        const scale = Math.min(MAX / destW, MAX / destH);
        destW = Math.max(1, Math.round(destW * scale));
        destH = Math.max(1, Math.round(destH * scale));
        dw = Math.max(1, Math.round(dw * scale));
        dh = Math.max(1, Math.round(dh * scale));
        dx = Math.round(dx * scale);
        dy = Math.round(dy * scale);
    }

    const canvas = document.createElement('canvas');
    canvas.width = destW;
    canvas.height = destH;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
        bitmap.close();
        throw new Error('无法创建画布');
    }

    if (mode === 'pad') {
        const tmp = document.createElement('canvas');
        tmp.width = srcW;
        tmp.height = srcH;
        const tctx = tmp.getContext('2d');
        if (!tctx) {
            bitmap.close();
            throw new Error('无法创建画布');
        }
        tctx.drawImage(bitmap, 0, 0);
        const sampled = options.background
            ? parsePadColor(options.background)
            : sampleCornerColor(tctx, srcW, srcH);
        ctx.fillStyle = `rgba(${sampled.r},${sampled.g},${sampled.b},${(sampled.a / 255).toFixed(3)})`;
        ctx.fillRect(0, 0, destW, destH);
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(tmp, 0, 0, srcW, srcH, dx, dy, dw, dh);
    } else {
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(bitmap, sx, sy, sw, sh, 0, 0, destW, destH);
    }
    bitmap.close();

    const outExt = extOf(outAbs);
    const mime =
        outExt === 'jpg' || outExt === 'jpeg'
            ? 'image/jpeg'
            : outExt === 'webp'
              ? 'image/webp'
              : 'image/png';
    const blob: Blob = await new Promise((resolve, reject) => {
        canvas.toBlob(
            (b) => (b ? resolve(b) : reject(new Error('导出图片失败'))),
            mime,
            mime === 'image/jpeg' ? 0.92 : undefined,
        );
    });

    await ensureParentDir(outAbs);
    const { writeFile } = await fsPlugin();
    await writeFile(toWindowsPath(outAbs), new Uint8Array(await blob.arrayBuffer()));

    return {
        absPath: outAbs,
        relPath: toLocalSkillRelPath(rootPath, outAbs),
        width: destW,
        height: destH,
        aspect: `${Math.round((destW / destH) * 1000) / 1000}:1`,
        mode,
        created: !existed,
    };
}

export type LocalSkillFsOpResult = {
    op: 'move' | 'copy' | 'delete' | 'mkdir';
    fromAbs: string;
    toAbs?: string;
    fromRel: string;
    toRel?: string;
};

function assertNotProtectedSystemPath(absPath: string): void {
    if (isProtectedLocalSystemPath(absPath)) {
        throw new Error('拒绝操作系统目录');
    }
}

async function assertPathKind(absPath: string): Promise<'dir' | 'file'> {
    const { stat } = await fsPlugin();
    const info = await stat(toWindowsPath(absPath));
    if (info.isDirectory) return 'dir';
    return 'file';
}

export async function moveLocalSkillPath(
    rootPath: string,
    fromPath: string,
    toPath: string,
    access: LocalSkillPathAccess = 'workspace',
): Promise<LocalSkillFsOpResult> {
    const fromAbs = resolveInsideLocalSkillRoot(rootPath, fromPath, access);
    const toAbs = resolveInsideLocalSkillRoot(rootPath, toPath, access);
    assertNotProtectedSystemPath(fromAbs);
    assertNotProtectedSystemPath(toAbs);
    assertNotWorkspaceRoot(rootPath, fromAbs, '移动');
    assertNotWorkspaceRoot(rootPath, toAbs, '覆盖');
    if (!(await localSkillPathExists(fromAbs))) throw new Error(`找不到源文件：${fromPath}`);
    if (await localSkillPathExists(toAbs)) throw new Error(`目标已存在：${toPath}。请先换临时名，或删掉冲突文件。`);
    await ensureParentDir(toAbs);
    const { rename } = await fsPlugin();
    await rename(toWindowsPath(fromAbs), toWindowsPath(toAbs));
    invalidateLocalSkillFileCache(rootPath, fromAbs);
    return {
        op: 'move',
        fromAbs,
        toAbs,
        fromRel: toLocalSkillRelPath(rootPath, fromAbs),
        toRel: toLocalSkillRelPath(rootPath, toAbs),
    };
}

async function copyTree(fromAbs: string, toAbs: string): Promise<void> {
    const { copyFile, mkdir, readDir } = await fsPlugin();
    const kind = await assertPathKind(fromAbs);
    if (kind === 'file') {
        await ensureParentDir(toAbs);
        await copyFile(toWindowsPath(fromAbs), toWindowsPath(toAbs));
        return;
    }
    await mkdir(toWindowsPath(toAbs), { recursive: true });
    const entries = await readDir(toWindowsPath(fromAbs));
    for (const entry of entries) {
        const name = String(entry.name || '');
        if (isSkippedLocalSkillEntryName(name)) continue;
        await copyTree(`${normalizeSlashes(fromAbs)}/${name}`, `${normalizeSlashes(toAbs)}/${name}`);
    }
}

export async function copyLocalSkillPath(
    rootPath: string,
    fromPath: string,
    toPath: string,
    access: LocalSkillPathAccess = 'workspace',
): Promise<LocalSkillFsOpResult> {
    const fromAbs = resolveInsideLocalSkillRoot(rootPath, fromPath, access);
    const toAbs = resolveInsideLocalSkillRoot(rootPath, toPath, access);
    assertNotProtectedSystemPath(fromAbs);
    assertNotProtectedSystemPath(toAbs);
    assertNotWorkspaceRoot(rootPath, fromAbs, '复制');
    assertNotWorkspaceRoot(rootPath, toAbs, '覆盖');
    if (!(await localSkillPathExists(fromAbs))) throw new Error(`找不到源文件：${fromPath}`);
    if (await localSkillPathExists(toAbs)) throw new Error(`目标已存在：${toPath}`);
    await copyTree(fromAbs, toAbs);
    return {
        op: 'copy',
        fromAbs,
        toAbs,
        fromRel: toLocalSkillRelPath(rootPath, fromAbs),
        toRel: toLocalSkillRelPath(rootPath, toAbs),
    };
}

export async function deleteLocalSkillPath(
    rootPath: string,
    relPath: string,
    access: LocalSkillPathAccess = 'workspace',
    recursive = false,
): Promise<LocalSkillFsOpResult> {
    const abs = resolveInsideLocalSkillRoot(rootPath, relPath, access);
    assertNotProtectedSystemPath(abs);
    assertNotWorkspaceRoot(rootPath, abs, '删除');
    if (!(await localSkillPathExists(abs))) throw new Error(`找不到：${relPath}`);
    const kind = await assertPathKind(abs);
    if (kind === 'dir' && !recursive) {
        throw new Error('删除文件夹需要 recursive=true');
    }
    const { remove } = await fsPlugin();
    await remove(toWindowsPath(abs), kind === 'dir' ? { recursive: true } : undefined);
    invalidateLocalSkillFileCache(rootPath, abs);
    return {
        op: 'delete',
        fromAbs: abs,
        fromRel: toLocalSkillRelPath(rootPath, abs),
    };
}

export function localSkillChildFolderRel(parentRel: string, name: string): string {
    const folder = String(name || '').trim();
    if (!folder || /[\\/]/.test(folder) || folder === '.' || folder === '..') {
        throw new Error('新建文件夹需要填写目录路径');
    }
    const parent = String(parentRel || '').replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
    return !parent || parent === '.' ? folder : `${parent}/${folder}`;
}

export function canUseNativeWorkspaceFs(): boolean {
    return typeof window !== 'undefined' && ('__TAURI__' in window || '__TAURI_INTERNALS__' in window);
}

/** Bind adopts the directory. A missing path is created first; an existing one is left unchanged. */
export async function ensureLocalSkillWorkspaceDirectory(absPath: string): Promise<void> {
    const target = String(absPath || '').trim();
    if (!target || !canUseNativeWorkspaceFs()) return;
    if (await localSkillPathExists(target)) return;
    const { mkdir } = await fsPlugin();
    await mkdir(toWindowsPath(target), { recursive: true });
}

export async function mkdirLocalSkillPath(
    rootPath: string,
    relPath: string,
    access: LocalSkillPathAccess = 'workspace',
): Promise<LocalSkillFsOpResult> {
    if (!String(relPath || '').trim()) throw new Error('新建文件夹需要填写目录路径');
    const abs = resolveInsideLocalSkillRoot(rootPath, relPath, access);
    assertNotProtectedSystemPath(abs);
    const { mkdir } = await fsPlugin();
    await mkdir(toWindowsPath(abs), { recursive: true });
    emitLocalSkillFileWrite({ rootPath, relPath: toLocalSkillRelPath(rootPath, abs), absPath: abs });
    return {
        op: 'mkdir',
        fromAbs: abs,
        fromRel: toLocalSkillRelPath(rootPath, abs),
        toAbs: abs,
        toRel: toLocalSkillRelPath(rootPath, abs),
    };
}

export async function applyLocalSkillEdit(
    rootPath: string,
    relPath: string,
    oldString: string,
    newString: string,
    access: LocalSkillPathAccess = 'workspace',
    options?: { coding?: boolean },
): Promise<LocalSkillWriteResult> {
    const current = await readLocalSkillText(rootPath, relPath, { full: true, fresh: true, access, coding: options?.coding });
    if (!oldString) {
        if (options?.coding) throw new Error('edit_file 必须提供非空原文；覆盖整个文件请使用 write_file');
        return writeLocalSkillText(rootPath, relPath, newString, access, { expectedContent: current.content });
    }
    if (!current.content.includes(oldString)) {
        throw new Error(`未在 ${relPath} 中找到要替换的原文`);
    }
    if (options?.coding && current.content.indexOf(oldString) !== current.content.lastIndexOf(oldString)) {
        throw new Error('原文出现多次，请增加上下文以唯一定位修改位置');
    }
    const next = current.content.replace(oldString, () => newString);
    return writeLocalSkillText(rootPath, relPath, next, access, { preservePath: options?.coding, expectedContent: current.content });
}

/** Full text saved when the file was written. Still available after the disk file is gone. */
export async function readLocalSkillWrittenContent(undoId: string): Promise<string | undefined> {
    if (!undoId) return undefined;
    const entry = undoById.get(undoId) || await readLocalSkillRecord<UndoEntry>(`undo:${undoId}`).catch(() => undefined);
    return typeof entry?.writtenContent === 'string' ? entry.writtenContent : undefined;
}

export async function undoLocalSkillWrite(undoId: string): Promise<{ ok: boolean; relPath: string; deleted?: boolean }> {
    const entry = undoById.get(undoId) || await readLocalSkillRecord<UndoEntry>(`undo:${undoId}`).catch(() => undefined);
    if (!entry) throw new Error('无法撤销：记录已过期或不存在');
    assertNotProtectedSystemPath(entry.absPath);
    assertNotWorkspaceRoot(entry.rootPath, entry.absPath, '撤销');
    const { remove, readTextFile } = await fsPlugin();
    const current = await readTextFile(toWindowsPath(entry.absPath)).catch(() => undefined);
    if (entry.writtenContent === undefined || current !== entry.writtenContent) throw new Error('无法撤销：文件已被后续修改或删除，为避免覆盖，请先检查当前内容。');
    const relPath = toLocalSkillRelPath(entry.rootPath, entry.absPath);
    if (!entry.existed) {
        await remove(toWindowsPath(entry.absPath));
        invalidateLocalSkillFileCache(entry.rootPath, entry.absPath);
        undoById.delete(undoId);
        undoBytes = Math.max(0, undoBytes - entry.bytes);
        await writeLocalSkillRecord(`undo:${undoId}`, undefined).catch(() => undefined);
        emitLocalSkillFileWrite({ rootPath: entry.rootPath, relPath, absPath: entry.absPath });
        return { ok: true, relPath, deleted: true };
    }
    const transactionId = `undo-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
    await atomicWriteLocalSkillText(entry.absPath, entry.previousContent ?? '', true, transactionId);
    putLocalSkillFileCache(entry.rootPath, entry.absPath, entry.previousContent ?? '');
    undoById.delete(undoId);
    undoBytes = Math.max(0, undoBytes - entry.bytes);
    await writeLocalSkillRecord(`undo:${undoId}`, undefined).catch(() => undefined);
    emitLocalSkillFileWrite({ rootPath: entry.rootPath, relPath, absPath: entry.absPath });
    return { ok: true, relPath };
}

export type LocalSkillCreatedFile = { relPath: string; createdUndoId: string; latestUndoId: string };

async function existingCleanupFile(rootPath: string, relPath: string): Promise<FileInfo | undefined> {
    const fs = await fsPlugin();
    const segments = relPath.replace(/\\/g, '/').split('/');
    if (segments.some(part => !part || /[. ]$|[<>:"|?*\u0000-\u001f]/.test(part) || ['.git', '.local-skill'].includes(part.toLowerCase()))) throw new Error('存档文件路径无效');
    let path = rootPath;
    for (let index = 0; index <= segments.length; index++) {
        if (index) path = joinPath(rootPath, segments.slice(0, index).join('/'));
        const info = await fs.lstat(toWindowsPath(path)).catch(async error => {
            if (!(await localSkillPathExists(path))) return null;
            throw error;
        });
        if (!info) return undefined; // Already absent, including after a partially successful cleanup.
        if (info.isSymlink || (index === segments.length ? !info.isFile : !info.isDirectory)) {
            throw new Error(`${relPath}：路径类型已改变或经过链接目录，已保留。`);
        }
        if (index === segments.length) return info;
    }
}

/** A command deliverable must have been created and last written within its recorded turn. */
export async function localSkillGeneratedFileStamp(root: string, rel: string, started: number, ended: number): Promise<string | undefined> {
    if (!canUseNativeWorkspaceFs()) return;
    const abs = resolveInsideLocalSkillRoot(root, rel);
    assertNotProtectedSystemPath(abs);
    const info = await existingCleanupFile(root, rel);
    const created = info?.birthtime?.getTime(), modified = info?.mtime?.getTime();
    if (info && created && modified && created >= started && created <= ended && modified >= started && modified <= ended) return [created, modified, info.size].join(':');
}

/** Remove only recorded files; rmdir is always non-recursive so unrelated contents survive. */
export async function removeLocalSkillOutputFiles(rootPath: string, outputs: {
    paths: string[];
    edits?: LocalSkillCreatedFile[];
    transcript?: { relPath: string; content: string };
    pruneFolder?: string;
}): Promise<string[]> {
    const { paths, edits = [], transcript, pruneFolder } = outputs;
    if (!canUseNativeWorkspaceFs()) {
        if (paths.length || edits.length) throw new Error('请在桌面版删除本地作品。');
        return [];
    }
    const fs = await fsPlugin();
    const dirs = new Set<string>();
    if (pruneFolder) {
        if (!isPathInsideLocalSkillRoot(rootPath, pruneFolder)) throw new Error('对话目录不在工作区内');
        assertNotProtectedSystemPath(pruneFolder);
        dirs.add(normalizeSlashes(pruneFolder));
    }
    const targets = [...new Set([...paths, ...(transcript ? [transcript.relPath] : [])])];
    const verify = async (rel: string) => {
        const abs = resolveInsideLocalSkillRoot(rootPath, rel);
        assertNotProtectedSystemPath(abs);
        if (!await existingCleanupFile(rootPath, rel)) return false;
        if (rel === transcript?.relPath && await fs.readTextFile(toWindowsPath(abs)) !== transcript.content) {
            throw new Error('磁盘上的对话存档与会话内容不同，请先移走需要保留的对话.md，再重试。');
        }
        return true;
    };
    for (const rel of targets) await verify(rel);
    const retained = edits.length ? await deleteLocalSkillCreatedFiles(rootPath, edits) : [];
    // Media history can list the same file. Only its recorded edit should control deletion.
    const editPaths = new Set(edits.map(edit => resolveInsideLocalSkillRoot(rootPath, edit.relPath).toLowerCase()));
    for (const rel of targets) {
        const abs = resolveInsideLocalSkillRoot(rootPath, rel);
        if (editPaths.has(abs.toLowerCase())) continue;
        if (await verify(rel)) {
            await fs.remove(toWindowsPath(abs));
            invalidateLocalSkillFileCache(rootPath, abs);
            emitLocalSkillFileWrite({ rootPath, absPath: abs, relPath: rel });
        }
    }
    if (pruneFolder && normalizeSlashes(pruneFolder) === normalizeSlashes(rootPath)) {
        for (const rel of [...targets, ...edits.map(edit => edit.relPath)]) {
            for (let dir = parentDir(resolveInsideLocalSkillRoot(rootPath, rel)); dir !== normalizeSlashes(rootPath) && isPathInsideLocalSkillRoot(rootPath, dir); dir = parentDir(dir)) dirs.add(dir);
        }
    }
    for (const dir of [...dirs].sort((a, b) => b.length - a.length)) {
        if (!await localSkillPathExists(dir)) continue;
        const target = toWindowsPath(dir);
        const info = await fs.lstat(target);
        if (info.isDirectory && !info.isSymlink && !(await fs.readDir(target)).length) await fs.remove(target);
    }
    return retained;
}

/** Conversation cleanup must prove creation and match the last recorded write, never delete a directory. */
export async function deleteLocalSkillCreatedFiles(rootPath: string, files: LocalSkillCreatedFile[]): Promise<string[]> {
    const fs = await fsPlugin();
    const key = (path: string) => normalizeSlashes(path).toLowerCase();
    const entryFor = (id: string) => undoById.get(id) || readLocalSkillRecord<UndoEntry>(`undo:${id}`);
    const targets = await Promise.all(files.map(async file => {
        const abs = resolveInsideLocalSkillRoot(rootPath, file.relPath);
        assertNotProtectedSystemPath(abs);
        assertNotWorkspaceRoot(rootPath, abs, '清理');
        const created = await entryFor(file.createdUndoId);
        const latest = await entryFor(file.latestUndoId);
        if (!created || !latest || created.existed || latest.writtenContent === undefined
            || [created, latest].some(entry => key(entry.rootPath) !== key(rootPath) || key(entry.absPath) !== key(abs))) {
            throw new Error(`${file.relPath}：缺少可核实的新建记录，已保留文件和对话。`);
        }
        return { abs, file, content: latest.writtenContent };
    }));
    const retained = new Set<string>();
    const verify = async (target: (typeof targets)[number]) => {
        if (!await existingCleanupFile(rootPath, target.file.relPath)) return false;
        if (await fs.readTextFile(toWindowsPath(target.abs)) !== target.content) {
            retained.add(target.file.relPath);
            return false;
        }
        return true;
    };
    // Only recheck files that matched during preflight, immediately before removal.
    const eligible = [];
    for (const target of targets) {
        if (await verify(target)) eligible.push(target);
    }
    for (const target of eligible) {
        if (!(await verify(target))) continue;
        await fs.remove(toWindowsPath(target.abs));
        invalidateLocalSkillFileCache(rootPath, target.abs);
        emitLocalSkillFileWrite({ rootPath, absPath: target.abs, relPath: target.file.relPath });
    }
    return [...retained];
}

let allowedAssetRoots = new Set<string>();
const allowAssetRootsInFlight = new Map<string, Promise<void>>();

/** Chat 关闭卸载后丢掉“已允许”缓存，重开时重新登记 asset protocol，避免 convertFileSrc 500。 */
export function invalidateLocalSkillAssetProtocolScopeCache(rootPath?: string): void {
    const root = normalizeSlashes(String(rootPath || '').trim());
    if (!root) {
        allowedAssetRoots.clear();
        return;
    }
    allowedAssetRoots.delete(root.toLowerCase());
}

/** 允许 WebView 用 convertFileSrc 预览 Skill 目录内的图片（不改缓存根）。 */
export async function ensureLocalSkillAssetProtocolScope(
    rootPath: string,
    options?: { force?: boolean },
): Promise<void> {
    const root = normalizeSlashes(String(rootPath || '').trim());
    if (!root) return;
    const key = root.toLowerCase();
    const force = Boolean(options?.force);
    const inFlight = allowAssetRootsInFlight.get(key);
    if (inFlight) {
        await inFlight;
        if (!force) return;
        if (allowedAssetRoots.has(key)) return;
    }
    if (!force && allowedAssetRoots.has(key)) return;

    const pending = (async () => {
        await invoke<string>('allow_asset_protocol_directory', { path: toWindowsPath(root) });
        allowedAssetRoots.add(key);
    })();
    allowAssetRootsInFlight.set(key, pending);
    try {
        await pending;
    } finally {
        if (allowAssetRootsInFlight.get(key) === pending) {
            allowAssetRootsInFlight.delete(key);
        }
    }
}

export async function convertLocalSkillRelPathToSrc(
    rootPath: string,
    relPath: string,
    options?: { forceScope?: boolean; hints?: import('./localSkillImageDisplay').LocalSkillImageDisplayHint[] },
): Promise<string | null> {
    const { resolveLocalSkillImageDisplaySrc } = await import('./localSkillImageDisplay');
    return resolveLocalSkillImageDisplaySrc(rootPath, relPath, { hints: options?.hints });
}

export function resolveLocalSkillClickTarget(rootPath: string, clicked: string): string {
    const t = String(clicked || '')
        .trim()
        .replace(/^["'`]+|["'`]+$/g, '');
    const root = String(rootPath || '').trim();
    if (!t) return root;
    if (/^[a-zA-Z]:[\\/]/.test(t) || t.startsWith('/')) return t;
    if (!root) return t;
    try {
        return resolveInsideLocalSkillRoot(root, t);
    } catch {
        return joinPath(root, t);
    }
}

export async function revealLocalSkillPath(absPath: string): Promise<void> {
    const target = toWindowsPath(absPath);
    const existed = await localSkillPathExists(target);
    const folder = existed ? target : parentDir(target);
    await invoke('open_folder_in_explorer', { path: folder });
}

export async function pickLocalSkillDirectory(): Promise<string | null> {
    const { open } = await import('@tauri-apps/plugin-dialog');
    const selected = await open({
        directory: true,
        multiple: false,
        title: '打开本地工作区文件夹',
    });
    if (!selected) return null;
    const path = Array.isArray(selected) ? selected[0] : selected;
    const trimmed = String(path || '').trim();
    return trimmed || null;
}

/** 指定额外读取路径（文件夹），不会更换当前工作区。 */
export async function pickLocalSkillReadPath(): Promise<string | null> {
    const { open } = await import('@tauri-apps/plugin-dialog');
    const selected = await open({
        directory: true,
        multiple: false,
        title: '指定要读取的文件夹（不会更换工作区）',
    });
    if (!selected) return null;
    const path = Array.isArray(selected) ? selected[0] : selected;
    const trimmed = String(path || '').trim();
    return trimmed || null;
}

/** Writes a client-held blob (e.g. a chat attachment) to a new workspace file. */
export async function writeLocalSkillBlob(
    rootPath: string,
    toPath: string,
    blob: Blob,
    access: LocalSkillPathAccess = 'workspace',
): Promise<{ toAbs: string; toRel: string; bytes: number }> {
    const toAbs = resolveInsideLocalSkillRoot(rootPath, toPath, access);
    assertNotProtectedSystemPath(toAbs);
    assertNotWorkspaceRoot(rootPath, toAbs, '覆盖');
    if (await localSkillPathExists(toAbs)) throw new Error(`目标已存在：${toPath}`);
    await ensureParentDir(toAbs);
    const { writeFile } = await fsPlugin();
    await writeFile(toWindowsPath(toAbs), new Uint8Array(await blob.arrayBuffer()));
    invalidateLocalSkillFileCache(rootPath, toAbs);
    return { toAbs, toRel: toLocalSkillRelPath(rootPath, toAbs), bytes: blob.size };
}






