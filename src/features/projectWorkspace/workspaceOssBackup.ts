import {
    assertMediaHostingBackupReady, isMediaHostingNotFoundError, mediaHostingDeleteObject, mediaHostingGetBytes,
    mediaHostingListObjectKeys, mediaHostingPutBytes,
} from '../../utils/mediaHostingBackupStorage';
import { resolveWorkspaceBase } from './workspaceHarnessPersistence';
import type { WorkspaceProject } from './workspaceProjects';

/**
 * 工作台项目的云端备份：与画布项目备份走同一套图床凭证和上传接口，
 * 但放在独立的云端根目录 Workspace/，不和画布的 project management/、PS 的 PS/ 混用。
 * 每个项目上传两部分：files/ = 项目文件夹（文档、素材、生成记录），threads/ = 对话与画板布局。
 */
export const WORKSPACE_CLOUD_ROOT = 'Workspace/';
export const WORKSPACE_CLOUD_CHANGED = 'atelier-workspace-cloud-changed';
const INDEX_KEY = `${WORKSPACE_CLOUD_ROOT}projects-index.json`;
const SYNC_KEY = 'qiaodoumayi_workspace_oss_sync';
const VALID_KEY = /^[a-zA-Z0-9_-]{1,80}$/;

export type WorkspaceCloudProject = WorkspaceProject & { fileCount: number; bytes: number; uploadedAt: number };
export type WorkspaceCloudProgress = { percent: number; message: string };

const native = (path: string) => (/^[a-zA-Z]:\//.test(path) ? path.replace(/\//g, '\\') : path);
const join = (a: string, b: string) => `${a.replace(/[\\/]+$/, '')}/${b.replace(/^[\\/]+/, '')}`;
const projectPrefix = (key: string) => `${WORKSPACE_CLOUD_ROOT}projects/${key}/`;

function assertKey(key: string) {
    if (!VALID_KEY.test(key)) throw new Error('创作台项目编号无效');
}

/** 已备份标记：key → 上传时项目的 updatedAt；本地再改动后显示「待更新备份」。 */
export function readWorkspaceSyncMarks(): Record<string, number> {
    try { return JSON.parse(localStorage.getItem(SYNC_KEY) || '{}') as Record<string, number>; } catch { return {}; }
}
function writeSyncMark(key: string, value: number | null) {
    const marks = readWorkspaceSyncMarks();
    if (value == null) delete marks[key]; else marks[key] = value;
    try { localStorage.setItem(SYNC_KEY, JSON.stringify(marks)); } catch { /* 标记丢了只影响状态显示 */ }
}

const MIME: Record<string, string> = {
    png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif', mp4: 'video/mp4', webm: 'video/webm',
    mp3: 'audio/mpeg', wav: 'audio/wav', json: 'application/json', md: 'text/markdown', txt: 'text/plain',
};
const mimeOf = (path: string) => MIME[path.split('.').pop()?.toLowerCase() || ''] || 'application/octet-stream';

/** 递归列出目录下的文件（相对路径，正斜杠）；跳过写到一半的 .tmp。 */
async function listFiles(dir: string): Promise<string[]> {
    const { exists, readDir } = await import('@tauri-apps/plugin-fs');
    if (!await exists(native(dir))) return [];
    const out: string[] = [];
    const walk = async (rel: string) => {
        for (const entry of await readDir(native(rel ? join(dir, rel) : dir))) {
            const next = rel ? `${rel}/${entry.name}` : entry.name;
            if (entry.isDirectory) await walk(next);
            else if (entry.isFile && !entry.name.endsWith('.tmp')) out.push(next);
        }
    };
    await walk('');
    return out;
}

async function localParts(key: string): Promise<Array<{ dir: string; cloud: string }>> {
    const base = await resolveWorkspaceBase();
    if (!base) throw new Error('工作台目录只在桌面版可用');
    return [{ dir: join(base, key), cloud: 'files' }, { dir: join(join(base, '.threads'), key), cloud: 'threads' }];
}

async function readIndex(): Promise<WorkspaceCloudProject[]> {
    try {
        const parsed = JSON.parse(new TextDecoder().decode(await mediaHostingGetBytes(INDEX_KEY))) as { projects?: WorkspaceCloudProject[] };
        return Array.isArray(parsed.projects) ? parsed.projects.filter(item => item && VALID_KEY.test(item.key)) : [];
    } catch (error) {
        if (isMediaHostingNotFoundError(error)) return [];
        throw error;
    }
}
async function writeIndex(projects: WorkspaceCloudProject[]) {
    await mediaHostingPutBytes(INDEX_KEY, new TextEncoder().encode(JSON.stringify({ version: 1, projects }, null, 2)), 'application/json');
}

/** 云端工作台项目列表（读 Workspace/projects-index.json）。 */
export async function listWorkspaceCloudProjects(): Promise<WorkspaceCloudProject[]> {
    assertMediaHostingBackupReady();
    return (await readIndex()).sort((a, b) => b.updatedAt - a.updatedAt);
}

/**
 * 上传整个工作台项目。先删掉云端已不存在于本地的文件，再逐个上传，最后更新索引，
 * 这样中途失败时索引仍指向上一次完整的备份。
 */
export async function uploadWorkspaceProject(project: WorkspaceProject, onProgress?: (progress: WorkspaceCloudProgress) => void): Promise<void> {
    const cfg = assertMediaHostingBackupReady();
    assertKey(project.key);
    const { readFile } = await import('@tauri-apps/plugin-fs');
    onProgress?.({ percent: 2, message: '正在收集项目文件…' });
    const files: Array<{ abs: string; cloudKey: string }> = [];
    for (const part of await localParts(project.key)) {
        for (const rel of await listFiles(part.dir)) files.push({ abs: join(part.dir, rel), cloudKey: `${projectPrefix(project.key)}${part.cloud}/${rel}` });
    }
    if (!files.length) throw new Error('这个创作台项目还没有文件，无需备份');
    const wanted = new Set(files.map(file => file.cloudKey));
    try {
        const { keys } = await mediaHostingListObjectKeys(projectPrefix(project.key), cfg);
        for (const stale of keys.filter(item => !wanted.has(item) && !item.endsWith('/'))) await mediaHostingDeleteObject(stale, cfg).catch(() => {});
    } catch { /* 列表失败只会留下旧文件，不影响这次备份 */ }
    let bytes = 0;
    for (let index = 0; index < files.length; index++) {
        const file = files[index];
        onProgress?.({ percent: 5 + Math.round(((index + 1) / files.length) * 88), message: `上传 ${index + 1}/${files.length}: ${file.cloudKey.split('/').pop()}` });
        const data = await readFile(native(file.abs));
        bytes += data.byteLength;
        await mediaHostingPutBytes(file.cloudKey, data, mimeOf(file.abs), cfg);
    }
    onProgress?.({ percent: 96, message: '正在更新云端索引…' });
    const index = (await readIndex()).filter(item => item.key !== project.key);
    await writeIndex([{ ...project, fileCount: files.length, bytes, uploadedAt: Date.now() }, ...index]);
    writeSyncMark(project.key, project.updatedAt);
    window.dispatchEvent(new CustomEvent(WORKSPACE_CLOUD_CHANGED));
    onProgress?.({ percent: 100, message: '上传完成' });
}

/** 把云端项目下载到本地工作台目录（覆盖同名文件），返回云端记录供调用方登记到本地项目列表。 */
export async function downloadWorkspaceProject(key: string, onProgress?: (progress: WorkspaceCloudProgress) => void): Promise<WorkspaceCloudProject> {
    const cfg = assertMediaHostingBackupReady();
    assertKey(key);
    const record = (await readIndex()).find(item => item.key === key);
    if (!record) throw new Error('云端没有这个创作台项目');
    const { mkdir, writeFile } = await import('@tauri-apps/plugin-fs');
    const parts = await localParts(key);
    onProgress?.({ percent: 2, message: '正在读取云端文件列表…' });
    const { keys } = await mediaHostingListObjectKeys(projectPrefix(key), cfg);
    const targets = keys.flatMap(cloudKey => {
        const rel = cloudKey.slice(projectPrefix(key).length);
        const part = parts.find(item => rel.startsWith(`${item.cloud}/`));
        const inner = part ? rel.slice(part.cloud.length + 1) : '';
        // 只接受项目目录内的相对路径，防止云端 key 里带 .. 写到别处。
        if (!part || !inner || inner.split('/').some(segment => !segment || segment === '..' || segment === '.')) return [];
        return [{ cloudKey, abs: join(part.dir, inner) }];
    });
    for (let index = 0; index < targets.length; index++) {
        const target = targets[index];
        onProgress?.({ percent: 5 + Math.round(((index + 1) / Math.max(1, targets.length)) * 92), message: `下载 ${index + 1}/${targets.length}: ${target.abs.split('/').pop()}` });
        const data = await mediaHostingGetBytes(target.cloudKey, cfg);
        await mkdir(native(target.abs.slice(0, target.abs.lastIndexOf('/'))), { recursive: true });
        await writeFile(native(target.abs), data);
    }
    writeSyncMark(key, record.updatedAt);
    onProgress?.({ percent: 100, message: '同步到本地完成' });
    return record;
}

/** 从云端永久删除这个工作台项目（本地不动）。 */
export async function deleteWorkspaceCloudProject(key: string): Promise<void> {
    const cfg = assertMediaHostingBackupReady();
    assertKey(key);
    const { keys } = await mediaHostingListObjectKeys(projectPrefix(key), cfg);
    for (const item of keys) {
        try { await mediaHostingDeleteObject(item, cfg); } catch (error) { if (!isMediaHostingNotFoundError(error)) throw error; }
    }
    await writeIndex((await readIndex()).filter(item => item.key !== key));
    writeSyncMark(key, null);
    window.dispatchEvent(new CustomEvent(WORKSPACE_CLOUD_CHANGED));
}

/** 卡片封面：项目里最新的一张图片（生成图优先）。 */
export async function workspaceProjectCover(key: string): Promise<Blob | null> {
    const base = await resolveWorkspaceBase();
    if (!base || !VALID_KEY.test(key)) return null;
    const dir = join(base, key);
    const images = (await listFiles(dir)).filter(path => /\.(png|jpe?g|webp|gif)$/i.test(path));
    if (!images.length) return null;
    const pick = images.filter(path => path.startsWith('outputs/')).sort().pop() || images.sort().pop()!;
    const { readFile } = await import('@tauri-apps/plugin-fs');
    return new Blob([await readFile(native(join(dir, pick)))], { type: mimeOf(pick) });
}
