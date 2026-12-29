import { findLocalSkillInstructionFile, isPathInsideLocalSkillRoot, listLocalSkillDir, moveLocalSkillPath, readLocalSkillText, resolveInsideLocalSkillRoot, toLocalSkillRelPath, writeLocalSkillText } from './localSkillWorkspace';

const PROJECT_SKILL_DIRS = ['.dsh/skills', '.agents/skills', '.claude/skills', 'skills'] as const;

export type WorkspaceSkillSource = (typeof PROJECT_SKILL_DIRS)[number];

export type WorkspaceSkillRecord = {
    path: string;
    name: string;
    description: string;
    source: WorkspaceSkillSource;
    enabled: boolean;
    deletable: boolean;
};

function skillFrontmatter(content: string): string {
    return content.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/)?.[1] || '';
}

function skillField(metadata: string, key: string): string {
    const raw = metadata.match(new RegExp(`^${key}:\\s*([^\\r\\n]+)`, 'm'))?.[1]?.trim() || '';
    const quoted = raw.match(/^"(.*)"$/) || raw.match(/^'(.*)'$/);
    return (quoted ? quoted[1] : raw).trim();
}

export function skillModelInvocationDisabled(content: string): boolean {
    const value = skillField(skillFrontmatter(content), 'disable-model-invocation').toLowerCase();
    return value === 'true' || value === 'yes';
}

export function withSkillModelInvocation(content: string, enabled: boolean): string {
    const line = `disable-model-invocation: ${enabled ? 'false' : 'true'}`;
    const match = content.match(/^---\r?\n[\s\S]*?\r?\n---/);
    if (!match) return `---\n${line}\n---\n\n${content}`;
    const block = /^disable-model-invocation:\s*.*$/m.test(match[0])
        ? match[0].replace(/^disable-model-invocation:\s*.*$/m, line)
        : match[0].replace(/\r?\n---$/, `\n${line}\n---`);
    return block + content.slice(match[0].length);
}

export function workspaceSkillFolderName(name: string): string {
    const folder = String(name || '').trim();
    if (!folder || folder === '.' || folder === '..' || folder.startsWith('.') || /[\\/:*?"<>|\s]/.test(folder) || folder.length > 48) {
        throw new Error('技能名称只能使用字母、数字、中文、下划线或连字符');
    }
    return folder;
}

/** 只有当前工作区 .agents/skills 里的技能可以移入回收目录。 */
export function workspaceSkillArchiveSource(skillPath: string): string | null {
    const path = String(skillPath || '').replace(/\\/g, '/');
    const folder = path.match(/^\.agents\/skills\/([^/]+)\/SKILL\.md$/i);
    if (folder && folder[1] !== '.trash' && !folder[1].startsWith('.')) return `.agents/skills/${folder[1]}`;
    const flat = path.match(/^\.agents\/skills\/([^/]+\.md)$/i);
    if (flat && !flat[1].startsWith('.')) return `.agents/skills/${flat[1]}`;
    return null;
}
const LOCAL_INSTRUCTION_FILES = ['AGENTS.local.md', 'CLAUDE.local.md'];

export async function listWorkspaceSkillRecords(root: string): Promise<WorkspaceSkillRecord[]> {
    const skills: WorkspaceSkillRecord[] = [];
    for (const directory of PROJECT_SKILL_DIRS) {
        const entries = await listLocalSkillDir(root, directory).catch(() => []);
        for (const entry of entries.filter(item => item.name !== '.trash' && !item.name.startsWith('.') && (item.kind === 'dir' || (item.kind === 'file' && /\.md$/i.test(item.name))))) {
            const path = entry.kind === 'dir' ? `${entry.relPath}/SKILL.md` : entry.relPath;
            const file = await readLocalSkillText(root, path, { limit: 35, coding: true }).catch(() => null);
            if (!file) continue;
            const metadata = skillFrontmatter(file.content);
            const declaredName = skillField(metadata, 'name');
            const described = metadata.match(/^description:\s*([^\r\n]+)(?:\r?\n([ \t]+[^\r\n]+))?/m);
            const description = described && !/^["']/.test(described[1].trim())
                ? [described[1], described[2]].filter(Boolean).join(' ')
                : skillField(metadata, 'description');
            if (entry.kind === 'file' && (!declaredName || !description)) continue;
            skills.push({
                path,
                name: declaredName || entry.name,
                description: (description || '使用前请加载技能正文').slice(0, 400),
                source: directory,
                enabled: !skillModelInvocationDisabled(file.content),
                deletable: Boolean(workspaceSkillArchiveSource(path)),
            });
        }
    }
    return skills;
}

export async function listWorkspaceSkills(root: string) {
    const names = new Set<string>();
    return (await listWorkspaceSkillRecords(root)).filter((skill) => {
        if (!skill.enabled || names.has(skill.name)) return false;
        names.add(skill.name);
        return true;
    }).map(({ path, name, description }) => ({ path, name, description }));
}

export async function setWorkspaceSkillEnabled(root: string, skillPath: string, enabled: boolean): Promise<void> {
    const rel = toLocalSkillRelPath(root, resolveInsideLocalSkillRoot(root, skillPath, 'workspace'));
    if (!/^(?:\.dsh\/skills|\.agents\/skills|\.claude\/skills|skills)\/(?:[^/]+\/SKILL\.md|[^/]+\.md)$/i.test(rel)) {
        throw new Error('只能启停工作区里的 SKILL.md');
    }
    const file = await readLocalSkillText(root, rel, { full: true, coding: true });
    const next = withSkillModelInvocation(file.content, enabled);
    if (next !== file.content) await writeLocalSkillText(root, rel, next, 'workspace', { preservePath: true });
}

export async function createWorkspaceSkill(root: string, name: string, description: string): Promise<string> {
    const folder = workspaceSkillFolderName(name);
    const summary = String(description || '').trim().replace(/[\r\n]+/g, ' ').slice(0, 200);
    if (!summary) throw new Error('请填写技能说明');
    const rel = `.agents/skills/${folder}/SKILL.md`;
    const existing = await readLocalSkillText(root, rel, { limit: 1, coding: true }).catch(() => null);
    if (existing) throw new Error('同名技能已存在');
    const content = `---\nname: ${folder}\ndescription: ${JSON.stringify(summary)}\n---\n\n`;
    await writeLocalSkillText(root, rel, content, 'workspace', { preservePath: true });
    return rel;
}

export async function archiveWorkspaceSkill(root: string, skillPath: string): Promise<void> {
    const from = workspaceSkillArchiveSource(skillPath);
    if (!from) throw new Error('只能删除 .agents/skills 中的技能');
    const base = from.split('/').pop() || 'skill';
    await moveLocalSkillPath(root, from, `.agents/skills/.trash/${base}-${Date.now().toString(36)}`);
}

/** 画布 Skill 库：本地缓存 + 本地浏览。只给目录，正文留给 load。 */
export async function listCanvasLibrarySkills(): Promise<Array<{ path: string; name: string; description: string; source: 'canvas' }>> {
    const { getSavedSkills } = await import('../config/savedSkills');
    const { ensureLocalFileSkillIndex, getLocalFileSkillIndex } = await import('../config/localFileSkills');
    const saved = getSavedSkills().map((skill) => ({
        path: `canvas:${skill.id}`,
        name: skill.name,
        description: (skill.description || skill.content.replace(/\s+/g, ' ').slice(0, 120) || '画布 Skill').slice(0, 400),
        source: 'canvas' as const,
    }));
    const indexed = await ensureLocalFileSkillIndex().catch(() => getLocalFileSkillIndex());
    const files = indexed.map((entry) => ({
        path: `canvas:${entry.id}`,
        name: entry.name,
        description: [entry.rootLabel, entry.category].filter(Boolean).join(' / ') || '画布本地 Skill',
        source: 'canvas' as const,
    }));
    const seen = new Set<string>();
    return [...saved, ...files].filter((item) => {
        if (seen.has(item.path)) return false;
        seen.add(item.path);
        return true;
    });
}

export async function loadCanvasLibrarySkill(pathOrId: string): Promise<{ path: string; name: string; content: string; source: 'canvas'; basePath?: string }> {
    const token = String(pathOrId || '').trim().replace(/^canvas:/, '');
    if (!token) throw new Error('请选择 list_skills 返回的画布 Skill 路径');
    const { getSavedSkills } = await import('../config/savedSkills');
    const saved = getSavedSkills().find((item) => item.id === token || item.name.trim() === token);
    if (saved) {
        const content = saved.content.trim();
        if (!content) throw new Error('画布 Skill 正文为空');
        return { path: `canvas:${saved.id}`, name: saved.name, content, source: 'canvas' };
    }
    const { ensureLocalFileSkillIndex, findLocalFileSkill, readLocalFileSkillContent } = await import('../config/localFileSkills');
    await ensureLocalFileSkillIndex().catch(() => undefined);
    const entry = findLocalFileSkill(token, token);
    if (!entry) throw new Error('未找到画布 Skill');
    const content = (await readLocalFileSkillContent(entry.absPath)).trim();
    if (!content) throw new Error('画布 Skill 正文为空');
    const filePath = entry.absPath.replace(/\\/g, '/');
    return { path: `canvas:${entry.id}`, name: entry.name, content, source: 'canvas', basePath: filePath.slice(0, filePath.lastIndexOf('/')) || '/' };
}

export async function loadWorkspaceSkill(root: string, path: string) {
    const rel = toLocalSkillRelPath(root, resolveInsideLocalSkillRoot(root, path, 'workspace'));
    if (!/^(?:\.dsh\/skills|\.agents\/skills|\.claude\/skills|skills)\/(?:[^/]+\/SKILL\.md|[^/]+\.md)$/i.test(rel)) throw new Error('请选择 list_skills 返回的工作区技能路径');
    const file = await readLocalSkillText(root, rel, { full: true, coding: true });
    if (skillModelInvocationDisabled(file.content)) throw new Error('该技能已停用');
    return { path: rel, basePath: `${root.replace(/\\/g, '/').replace(/\/$/, '')}/${rel.slice(0, rel.lastIndexOf('/'))}`, content: file.content };
}

export async function loadLocalSkillResource(skill: { basePath?: string }, resource: string) {
    if (!skill.basePath) throw new Error('该技能仅保存正文，没有关联的本地目录，无法读取附带文件。请导入完整技能文件夹或 ZIP；不能声称已读取引用文档。');
    if (!resource.trim()) throw new Error('请提供技能附带文件的相对路径');
    const absolute = resolveInsideLocalSkillRoot(skill.basePath, resource, 'workspace');
    const relative = toLocalSkillRelPath(skill.basePath, absolute);
    const file = await readLocalSkillText(skill.basePath, relative, { full: true, coding: true });
    return { resource: relative, content: file.content };
}

/** 短于这个长度的已选技能可以整段放进首条消息。更长的只发索引，正文用 load_skill 按任务读取。 */
export const BOUND_SKILL_INLINE_CHARS = 1200;

function skillDescriptionExcerpt(content: string): string {
    const block = content.match(/^---\r?\n([\s\S]*?)\r?\n---/)?.[1] || '';
    const described = (block.match(/^description:\s*([^\r\n]+)/m)?.[1] || '').trim().replace(/^(["'])(.*)\1$/, '$2').trim();
    const body = content.replace(/^---[\s\S]*?\r?\n---\s*/, '').replace(/\s+/g, ' ').trim();
    return (described || body).slice(0, 240);
}

/**
 * 已选技能或技能包放进用户消息的说明。
 * 短正文整段附上；长正文只给路径、简介和长度，避免第一轮把整份技能读进上下文。
 */
export function formatBoundSkillPreface(skill: { path: string; name: string; content: string; source?: string; basePath?: string }, header?: string): string {
    const intro = header || `【已选用画布 Skill：${skill.name}】用户当前请求优先于技能说明。生图使用当前 Harness 的 generate_image 工具，结果保存到 SQL 历史并在对话展示，不创建画布节点。`;
    const files = skill.basePath
        ? '附带文档未放入本条消息。任务用到时用 load_skill，保持上述 path 并传 resource 相对路径。'
        : '该技能仅有正文，没有附带文件目录；若主文要求的引用不可用，须说明缺少的部分，不能声称已全部读取。';
    if (skill.content.length <= BOUND_SKILL_INLINE_CHARS) {
        return `${intro}\n${JSON.stringify({ path: skill.path, name: skill.name, content: skill.content, ...(skill.basePath ? { basePath: skill.basePath } : {}), ...(skill.source ? { source: skill.source } : {}) })}\n技能正文已完整提供。\n${files}`;
    }
    const card = { path: skill.path, name: skill.name, description: skillDescriptionExcerpt(skill.content), totalChars: skill.content.length, hasResources: Boolean(skill.basePath) };
    return `${intro}\n${JSON.stringify(card)}\n技能正文有 ${card.totalChars} 字，本条消息只带索引。需要规则或步骤时用 load_skill，path="${skill.path}"。返回 truncated 时，只有后文和当前任务有关才用 nextOffset 再读一段。按任务读取，不必先读完整份再回答。\n${files}`;
}

/** 正文不设总长度上限；每次只向模型发送一段，按 nextOffset 可读到结尾。 */
export function localSkillContentPage(content: string, options?: { offset?: number; limit?: number }) {
    const offset = Math.min(content.length, Math.max(0, Math.floor(Number(options?.offset) || 0)));
    const limit = Math.max(2, Math.min(16000, Math.floor(Number(options?.limit) || 16000)));
    let end = Math.min(content.length, offset + limit);
    // Keep a surrogate pair together when it falls on a page boundary.
    if (end < content.length && /[\uD800-\uDBFF]/.test(content[end - 1]) && /[\uDC00-\uDFFF]/.test(content[end])) end--;
    return { content: content.slice(offset, end), offset, nextOffset: end < content.length ? end : null, totalChars: content.length, truncated: end < content.length };
}

async function instructionFiles(root: string, directory: string, candidates: string[]): Promise<string[]> {
    const rules: string[] = [];
    const contents = new Set<string>();
    for (const name of candidates) {
        const rel = directory ? `${directory}/${name}` : name;
        const file = await readLocalSkillText(root, rel, { coding: true }).catch(() => null);
        const content = file?.content.trim();
        if (!content || contents.has(content)) continue;
        contents.add(content);
        rules.push(`【${directory ? `仅适用于 ${directory}/ 的项目规则` : '工作区根目录本地规则'}：${rel}】\n${content.slice(0, 12000)}`);
    }
    return rules;
}

export async function localSkillRootInstructionOverlays(root: string): Promise<string> {
    return (await instructionFiles(root, '', LOCAL_INSTRUCTION_FILES)).join('\n\n');
}

export async function localSkillNestedInstructions(root: string, path: string, seen: Set<string>): Promise<string> {
    const abs = resolveInsideLocalSkillRoot(root, path, 'full');
    if (!isPathInsideLocalSkillRoot(root, abs)) return '';
    const parts = toLocalSkillRelPath(root, abs).split('/').slice(0, -1);
    const rules: string[] = [];
    for (let i = 1; i <= parts.length; i++) {
        const directory = parts.slice(0, i).join('/');
        if (seen.has(directory)) continue;
        const fileName = await findLocalSkillInstructionFile(resolveInsideLocalSkillRoot(root, directory), true);
        seen.add(directory);
        rules.push(...await instructionFiles(root, directory, [...(fileName ? [fileName] : []), 'CLAUDE.md', ...LOCAL_INSTRUCTION_FILES]));
    }
    return rules.join('\n\n');
}
