import { isLocalSkillAudioFile, isLocalSkillImageFile, isLocalSkillVideoFile } from '../../utils/localSkillAssetKinds';
import { globLocalSkillFiles, readLocalSkillText } from '../../utils/localSkillWorkspace';
import type { WorkspaceFile, WorkspaceFileKind } from './workspaceFiles';

const DOCUMENT_EXT = /\.(md|markdown|txt|prompt|ya?ml|json|csv)$/i;
/** 一次最多列出的文件数；更大的目录让 Agent 用 glob/grep 查找。 */
const MAX_FILES = 600;
export const ROOT_GROUP = '项目根目录';

export function diskFileKind(name: string): WorkspaceFileKind | null {
    if (DOCUMENT_EXT.test(name)) return 'document';
    if (isLocalSkillImageFile(name)) return 'image';
    if (isLocalSkillVideoFile(name)) return 'video';
    if (isLocalSkillAudioFile(name)) return 'audio';
    return null;
}

/** 技能包制作文件夹：productions/<制作名>/，每个制作单独成组。 */
export const PRODUCTIONS_DIR = 'productions';
/** 制作文件夹里的技能快照只给 Agent 读，不在文件栏列出。 */
const SKILL_SNAPSHOT = /^productions\/[^/]+\/skill(?:\/|$)/i;

/** 分组跟着一级文件夹走，和 Flova 按「素材组」归类的效果一致；outputs 和 productions 再按二级文件夹分。 */
/** 素材文件夹：里面每个子文件夹是一个角色、场景或道具，各自成组。 */
const ASSET_DIRS = /^(角色|人物|characters?|场景|scenes?|道具|props?|资产|assets?)$/i;
export function isAssetFolderGroup(group: string): boolean {
    const [top, sub] = group.split('/');
    return !!sub && ASSET_DIRS.test(top);
}

export function diskFileGroup(relPath: string): string {
    const parts = relPath.replace(/\\/g, '/').split('/').filter(Boolean);
    if (parts.length < 2) return ROOT_GROUP;
    if (ASSET_DIRS.test(parts[0]) && parts.length > 2) return `${parts[0]}/${parts[1]}`;
    return (parts[0] === 'outputs' || parts[0] === PRODUCTIONS_DIR) && parts.length > 2 ? `${parts[0]}/${parts[1]}` : parts[0];
}

/** 分组标题：制作文件夹只显示制作名。 */
export function diskGroupTitle(group: string): string {
    if (isAssetFolderGroup(group)) return group.split('/')[1];
    return group.startsWith(`${PRODUCTIONS_DIR}/`) ? group.slice(PRODUCTIONS_DIR.length + 1) : group;
}

export function diskFileTag(relPath: string, kind: WorkspaceFileKind): string | undefined {
    if (relPath === 'DESIGN.md') return '视觉规范';
    if (relPath === 'REFERENCES.md') return '资产索引';
    const name = relPath.split('/').pop() || relPath;
    if (/^skill\.md$/i.test(name)) return 'Skill';
    if (/^agents\.md$/i.test(name)) return '指令';
    if (kind === 'document') return '参考文档';
    return relPath.startsWith('outputs/') ? 'AI 生成' : undefined;
}

export function toDiskFile(relPath: string): WorkspaceFile | null {
    const rel = relPath.replace(/\\/g, '/');
    const name = rel.split('/').pop() || rel;
    const kind = diskFileKind(name);
    if (!kind) return null;
    return {
        id: `disk:${rel}`, kind, name, source: 'disk', relPath: rel,
        group: diskFileGroup(rel), tag: diskFileTag(rel, kind),
        thumbUrl: '', mediaUrl: '', excerpt: '',
        generated: rel.startsWith('outputs/'), uploaded: false,
    };
}

/** Harness 生成素材的命名：`outputs/<类型>/<id>-<序号>.<扩展名>`，或落在角色/场景/道具文件夹里。同目录有 `<id>.json` 和 `<id>.prompt.md`。 */
const GENERATED_DIR = '(?:outputs/(?:images|videos|audio)|(?:角色|人物|characters?|场景|scenes?|道具|props?|资产|assets?)/[^/]+)';
const GENERATED_MEDIA = new RegExp(`^(${GENERATED_DIR}/)(.+)-\\d+\\.[a-z0-9]+$`, 'i');
const GENERATED_SIDECAR = new RegExp(`^(${GENERATED_DIR}/.+)\\.(?:json|prompt\\.md)$`, 'i');

/**
 * 生成记录的两个附属文件不单独列出（与 Flova 一样，项目里只看到素材本身），
 * 改为挂在素材上，预览时读出提示词和参数。没有对应素材的附属文件照常显示。
 */
export function attachGenerationSidecars(files: WorkspaceFile[]): WorkspaceFile[] {
    const media = new Map<string, WorkspaceFile[]>();
    for (const file of files) {
        const match = file.kind !== 'document' ? GENERATED_MEDIA.exec(file.relPath ?? '') : null;
        if (!match) continue;
        const base = `${match[1]}${match[2]}`;
        media.set(base, [...(media.get(base) ?? []), file]);
    }
    const sidecarBases = new Set<string>();
    const result: WorkspaceFile[] = [];
    for (const file of files) {
        const sidecar = file.kind === 'document' ? GENERATED_SIDECAR.exec(file.relPath ?? '') : null;
        if (sidecar && media.has(sidecar[1])) {
            if (file.relPath!.toLowerCase().endsWith('.json')) sidecarBases.add(sidecar[1]);
            continue;
        }
        result.push(file);
    }
    return result.map(file => {
        const match = file.kind !== 'document' ? GENERATED_MEDIA.exec(file.relPath ?? '') : null;
        const base = match ? `${match[1]}${match[2]}` : '';
        return base && sidecarBases.has(base) ? { ...file, metaRelPath: `${base}.json` } : file;
    });
}

type OssDisplay = { ossUrl?: string; thumbUrl?: string };

/** 生成记录里只有 OSS 地址、还没有本地文件时，左栏用这个地址显示，和画布节点一样。 */
export function ossImagesFromRecord(relPath: string, record: { displays?: OssDisplay[] }): WorkspaceFile[] {
    const displays = Array.isArray(record.displays) ? record.displays : [];
    const base = relPath.replace(/\.json$/i, '').split('/').pop() || 'image';
    return displays.flatMap((slot, index) => {
        const oss = String(slot?.ossUrl || '').trim();
        const thumb = String(slot?.thumbUrl || '').trim();
        const full = /^https?:/i.test(oss) ? oss : /^https?:/i.test(thumb) ? thumb : '';
        const preview = /^https?:/i.test(thumb) ? thumb : full;
        if (!full) return [];
        return [{
            id: `disk:${relPath}#${index}`, kind: 'image' as const, name: `${base}-${index + 1}`, source: 'disk' as const,
            relPath, canvasPath: `${relPath}#${index}`, metaRelPath: relPath, group: diskFileGroup(relPath), tag: 'AI 生成',
            thumbUrl: preview, mediaUrl: full, excerpt: '', generated: true, uploaded: false,
        }];
    });
}

export async function materializeOssDisplays(rootPath: string, files: WorkspaceFile[]): Promise<WorkspaceFile[]> {
    const result: WorkspaceFile[] = [];
    const hidden = new Set<string>();
    for (const file of files) {
        const rel = file.relPath || '';
        if (file.kind !== 'document' || !rel.toLowerCase().endsWith('.json') || !GENERATED_SIDECAR.test(rel)) continue;
        let record: { displays?: OssDisplay[] };
        try { record = JSON.parse((await readLocalSkillText(rootPath, rel, { fresh: true })).content); }
        catch { continue; }
        const images = ossImagesFromRecord(rel, record);
        if (!images.length) continue;
        hidden.add(rel);
        hidden.add(rel.replace(/\.json$/i, '.prompt.md'));
        result.push(...images);
    }
    return [...files.filter(file => !hidden.has(file.relPath || '')), ...result];
}

/** 生成文件名里的历史记录 id。左栏和对话用这个 id 查同一条资源，不各自存一份地址。 */
export function generationHistoryId(relPath: string): string | null {
    const rel = relPath.replace(/\\/g, '/');
    const media = GENERATED_MEDIA.exec(rel);
    if (media) return media[2];
    const sidecar = rel.toLowerCase().endsWith('.json') ? GENERATED_SIDECAR.exec(rel) : null;
    return sidecar ? sidecar[1].split('/').pop() || null : null;
}

async function withSettingExcerpt(rootPath: string, file: WorkspaceFile): Promise<WorkspaceFile> {
    if (file.kind !== 'document' || !/^设定\.md$/i.test(file.name) || !file.relPath) return file;
    try {
        const text = (await readLocalSkillText(rootPath, file.relPath, { limit: 6 })).content;
        const flat = text.replace(/[#>*_`]+/g, ' ').replace(/\s+/g, ' ').trim();
        const excerpt = flat.length > 42 ? `${flat.slice(0, 42)}…` : flat;
        return excerpt ? { ...file, excerpt } : file;
    } catch { return file; }
}

export async function listWorkspaceDiskFiles(rootPath: string): Promise<WorkspaceFile[]> {
    const paths = (await globLocalSkillFiles(rootPath, '**/*', MAX_FILES, { coding: true }))
        .filter(path => !SKILL_SNAPSHOT.test(path.replace(/\\/g, '/')));
    const listed = attachGenerationSidecars(paths.map(toDiskFile).filter((file): file is WorkspaceFile => !!file));
    const shown = await materializeOssDisplays(rootPath, listed);
    const withText = await Promise.all(shown.map(file => withSettingExcerpt(rootPath, file)));
    return withText.sort((a, b) => a.group.localeCompare(b.group, 'zh') || a.relPath!.localeCompare(b.relPath!, 'zh'));
}

/** 工作区目录比较用：统一斜杠、去尾斜杠、忽略大小写（Windows）。 */
export function sameWorkspaceRoot(a: string, b: string): boolean {
    const norm = (value: string) => value.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
    return norm(a) === norm(b);
}

export function joinWorkspacePath(rootPath: string, relPath: string): string {
    return `${rootPath.replace(/[\\/]+$/, '')}/${relPath.replace(/^[\\/]+/, '')}`;
}

export function workspaceCanvasPath(file: WorkspaceFile): string {
    return file.canvasPath || file.relPath || '';
}

export function findWorkspaceCanvasCopy(copies: ReadonlyMap<string, string>, file: WorkspaceFile): string | undefined {
    return copies.get(workspaceCanvasPath(file)) || (file.relPath && isLocalSkillImageFile(file.relPath) ? copies.get(file.relPath) : undefined);
}

/**
 * 两边打通：从工作区发送到画布的节点带着 `_localSkillRoot` / `_localSkillPath`。
 * 这样的节点不再单独列在「画布节点」里，而是挂到对应的工作区文件上（定位、引用都指向同一素材）。
 */
export function linkCanvasCopies(disk: readonly WorkspaceFile[], canvas: readonly WorkspaceFile[], nodes: ReadonlyArray<{ id: string; settings?: Record<string, unknown> | unknown }>, rootPath: string | null): WorkspaceFile[] {
    if (!rootPath) return [...disk, ...canvas];
    const linked = workspaceCanvasCopies(nodes, rootPath);
    if (!linked.size) return [...disk, ...canvas];
    const used = new Set<string>();
    const merged = disk.map(file => {
        const nodeId = findWorkspaceCanvasCopy(linked, file);
        if (!nodeId) return file;
        used.add(nodeId);
        return { ...file, canvasNodeId: nodeId };
    });
    return [...merged, ...canvas.filter(file => !used.has(file.id))];
}

export function workspaceCanvasCopies(nodes: ReadonlyArray<{ id: string; settings?: unknown }>, rootPath: string): Map<string, string> {
    const linked = new Map<string, string>();
    for (const node of nodes) {
        const settings = (node.settings || {}) as Record<string, unknown>;
        const root = typeof settings._localSkillRoot === 'string' ? settings._localSkillRoot : '';
        const rel = typeof settings._localSkillPath === 'string' ? settings._localSkillPath.replace(/\\/g, '/') : '';
        if (root && rel && sameWorkspaceRoot(root, rootPath) && !linked.has(rel)) linked.set(rel, node.id);
    }
    return linked;
}
