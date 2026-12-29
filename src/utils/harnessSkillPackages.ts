import { appDataDir, join } from '@tauri-apps/api/path';
import * as fs from '@tauri-apps/plugin-fs';
import { useSyncExternalStore } from 'react';
import { emitLocalSkillFileWrite } from './localSkillFileEvents';
import { ensureHarnessDirectory, harnessImportPath, harnessSkillPackages, readHarnessSkillFolder, readHarnessSkillZip, type SkillFiles } from './harnessSkillImport';

/**
 * 技能包：完整的技能文件夹（SKILL.md + references/scripts/...）。
 * - 包本身只读：导入 ZIP 时解压到应用数据目录，选文件夹时只记路径，不改原文件。
 * - 每次制作在工作区 productions/ 下新建一个制作文件夹，里面放技能快照 skill/ 和全部产出；
 *   Agent 按快照里的指示执行，产出只写进制作文件夹。
 */
export type HarnessSkillPackage = {
    id: string;
    name: string;
    version: string;
    description: string;
    origin: 'zip' | 'folder';
    /** 读取技能文件的目录：ZIP 为应用数据里的解压副本，文件夹为原路径。 */
    dir: string;
    /** 用户选的 ZIP 或文件夹路径。 */
    sourcePath: string;
    addedAt: number;
    lastUsedAt: number;
};

export type HarnessSkillRun = {
    packageId: string;
    packageName: string;
    version: string;
    rootPath: string;
    /** 工作区内相对路径，如 productions/tnex-ai-director-2-22-20260503-1912 */
    runDir: string;
    createdAt: number;
};

const PACKAGES_KEY = 'qiaodoumayi_harness_skill_packages';
const RUNS_KEY = 'qiaodoumayi_harness_skill_runs';
export const HARNESS_SKILL_PACKAGES_CHANGED_EVENT = 'qiaodoumayi-harness-skill-packages-changed';
const MAX_EXPORT_BYTES = 1024 * 1024 * 1024;

function readJson<T>(key: string, fallback: T): T {
    try { return JSON.parse(localStorage.getItem(key) || '') as T; } catch { return fallback; }
}

function writeJson(key: string, value: unknown): void {
    localStorage.setItem(key, JSON.stringify(value));
    revision++;
    if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(HARNESS_SKILL_PACKAGES_CHANGED_EVENT));
}

let revision = 0;

export function listHarnessSkillPackages(): HarnessSkillPackage[] {
    const value = readJson<HarnessSkillPackage[]>(PACKAGES_KEY, []);
    return (Array.isArray(value) ? value : []).filter(item => item?.id && item.dir).sort((a, b) => b.lastUsedAt - a.lastUsedAt);
}

export function getHarnessSkillPackage(id: string | null | undefined): HarnessSkillPackage | undefined {
    return id ? listHarnessSkillPackages().find(item => item.id === id) : undefined;
}

function savePackages(packages: HarnessSkillPackage[]): void { writeJson(PACKAGES_KEY, packages); }

/** 只移出历史列表，不删除任何文件。 */
export function forgetHarnessSkillPackage(id: string): void {
    savePackages(listHarnessSkillPackages().filter(item => item.id !== id));
}

function touchPackage(id: string): void {
    savePackages(listHarnessSkillPackages().map(item => (item.id === id ? { ...item, lastUsedAt: Date.now() } : item)));
}

function frontmatterField(content: string, key: string): string {
    const block = content.match(/^---\r?\n([\s\S]*?)\r?\n---/)?.[1] || '';
    return (block.match(new RegExp(`^${key}:\\s*([^\\r\\n]+)`, 'm'))?.[1] || '').trim().replace(/^(["'])(.*)\1$/, '$2').trim();
}

/** 版本取根目录 VERSION 第一行，没有时取 frontmatter 的 version。 */
export function harnessSkillPackageMeta(files: SkillFiles): { version: string; description: string } {
    const decode = (bytes?: Uint8Array) => (bytes ? new TextDecoder().decode(bytes) : '');
    const skill = decode(files.get('SKILL.md'));
    const versionFile = [...files.keys()].find(path => path.toLowerCase() === 'version');
    const fromFile = decode(versionFile ? files.get(versionFile) : undefined).split(/\r?\n/)[0].trim();
    return {
        version: (fromFile.length <= 32 ? fromFile : '') || frontmatterField(skill, 'version'),
        description: frontmatterField(skill, 'description').slice(0, 200),
    };
}

function normalizePath(path: string): string {
    return path.replace(/\\/g, '/').replace(/\/+$/, '');
}

async function writeSkillTree(directory: string, pack: { files: SkillFiles; directories: string[] }): Promise<void> {
    await fs.mkdir(directory, { recursive: true });
    for (const relative of pack.directories) await fs.mkdir(await join(directory, ...harnessImportPath(relative).split('/')), { recursive: true });
    for (const [relative, bytes] of pack.files) {
        const parts = harnessImportPath(relative).split('/');
        if (parts.length > 1) await fs.mkdir(await join(directory, ...parts.slice(0, -1)), { recursive: true });
        await fs.writeFile(await join(directory, ...parts), bytes);
    }
}

/**
 * 导入技能包：路径以 .zip 结尾按 ZIP 解压到应用数据目录，否则按文件夹登记（不复制）。
 * 一个 ZIP 或文件夹里有多个 SKILL.md 时全部登记，返回第一个。
 */
export async function importHarnessSkillPackage(path: string): Promise<HarnessSkillPackage[]> {
    const source = String(path || '').trim().replace(/^["']|["']$/g, '');
    if (!source) throw new Error('请填写技能包路径');
    const zip = /\.zip$/i.test(source);
    if (!(await fs.exists(source))) throw new Error(`找不到技能包：${source}`);
    const files = zip ? await readHarnessSkillZip(await fs.readFile(source)) : await readHarnessSkillFolder(source);
    const packages = harnessSkillPackages(files);
    const existing = listHarnessSkillPackages();
    const now = Date.now();
    const added: HarnessSkillPackage[] = [];
    for (const pack of packages) {
        const meta = harnessSkillPackageMeta(pack.files);
        let dir: string;
        if (zip) {
            const reuse = existing.find(item => item.origin === 'zip' && item.name === pack.name && item.version === meta.version);
            if (reuse && await fs.exists(reuse.dir)) dir = reuse.dir;
            else {
                const base = await join(await appDataDir(), 'skill-packages');
                await fs.mkdir(base, { recursive: true });
                const folder = `${pack.name}-${meta.version || 'v'}-${now.toString(36)}`.replace(/[^\w.\-一-龥]/g, '_');
                const staging = await join(base, `.import-${crypto.randomUUID()}`);
                try {
                    await writeSkillTree(staging, pack);
                    dir = await join(base, folder);
                    await fs.rename(staging, dir);
                } catch (error) {
                    if (await fs.exists(staging)) await fs.remove(staging, { recursive: true }).catch(() => undefined);
                    throw error;
                }
            }
        } else dir = pack.root ? await join(source, ...pack.root.replace(/\/$/, '').split('/')) : source;
        const same = existing.find(item => normalizePath(item.dir).toLowerCase() === normalizePath(dir).toLowerCase());
        added.push({
            id: same?.id || `pkg_${crypto.randomUUID()}`, name: pack.name, version: meta.version, description: meta.description,
            origin: zip ? 'zip' : 'folder', dir, sourcePath: source, addedAt: same?.addedAt || now, lastUsedAt: now,
        });
    }
    const ids = new Set(added.map(item => item.id));
    savePackages([...added, ...existing.filter(item => !ids.has(item.id))]);
    return added;
}

/** 读取包的当前内容（文件夹来源每次都按原路径重读，拿到最新版本）。 */
async function readPackage(pkg: HarnessSkillPackage) {
    if (!(await fs.exists(pkg.dir))) throw new Error(`技能包目录不存在：${pkg.dir}，请重新导入`);
    const packages = harnessSkillPackages(await readHarnessSkillFolder(pkg.dir));
    return packages.find(pack => !pack.root) || packages[0];
}

export function harnessSkillRunFolderName(name: string, at = new Date()): string {
    const pad = (value: number) => String(value).padStart(2, '0');
    const stamp = `${at.getFullYear()}${pad(at.getMonth() + 1)}${pad(at.getDate())}-${pad(at.getHours())}${pad(at.getMinutes())}`;
    const safe = name.replace(/[\\/:*?"<>|\s]+/g, '-').replace(/^[.-]+|[.-]+$/g, '').slice(0, 40) || 'skill';
    return `${safe}-${stamp}`;
}

function runManifest(pkg: HarnessSkillPackage, runDir: string, createdAt: number): string {
    return [
        `# ${pkg.name} 制作文件夹`,
        '',
        `- 技能包：${pkg.name}${pkg.version ? ` ${pkg.version}` : ''}`,
        `- 来源：${pkg.sourcePath}`,
        `- 创建时间：${new Date(createdAt).toLocaleString()}`,
        `- 位置：${runDir}`,
        '',
        '`skill/` 是创建时的技能快照，只读，执行时以它为准。其余子文件夹由对话按技能指示创建，所有剧本解析、资产、分镜、提示词、状态文件和交付物都写在这个文件夹里，不写回技能包。',
        '',
    ].join('\n');
}

function readRuns(): Record<string, HarnessSkillRun> {
    const value = readJson<Record<string, HarnessSkillRun>>(RUNS_KEY, {});
    return value && typeof value === 'object' ? value : {};
}

export function getHarnessSkillRun(scope: string | null | undefined): HarnessSkillRun | undefined {
    return scope ? readRuns()[scope] : undefined;
}

export function clearHarnessSkillRun(scope: string): void {
    const runs = readRuns();
    if (!runs[scope]) return;
    delete runs[scope];
    writeJson(RUNS_KEY, runs);
}

/** 新建制作文件夹：productions/<技能名-时间>/，写入技能快照 skill/ 和 RUN.md。 */
export async function startHarnessSkillRun(scope: string, rootPath: string, packageId: string): Promise<HarnessSkillRun> {
    const pkg = getHarnessSkillPackage(packageId);
    if (!pkg) throw new Error('技能包已从列表移除，请重新选择');
    const pack = await readPackage(pkg);
    const productions = await ensureHarnessDirectory(rootPath, 'productions');
    let folder = harnessSkillRunFolderName(pkg.name);
    for (let index = 2; await fs.exists(await join(productions, folder)); index++) folder = `${harnessSkillRunFolderName(pkg.name)}-${index}`;
    const directory = await join(productions, folder);
    const runDir = `productions/${folder}`;
    const createdAt = Date.now();
    await writeSkillTree(await join(directory, 'skill'), pack);
    await fs.writeTextFile(await join(directory, 'RUN.md'), runManifest(pkg, runDir, createdAt));
    await fs.writeTextFile(await join(directory, 'run.json'), JSON.stringify({ packageId: pkg.id, name: pkg.name, version: pkg.version, sourcePath: pkg.sourcePath, createdAt }, null, 2));
    emitLocalSkillFileWrite({ rootPath, relPath: `${runDir}/RUN.md`, absPath: await join(directory, 'RUN.md') });
    const run: HarnessSkillRun = { packageId: pkg.id, packageName: pkg.name, version: pkg.version, rootPath, runDir, createdAt };
    writeJson(RUNS_KEY, { ...readRuns(), [scope]: run });
    touchPackage(pkg.id);
    return run;
}

/** 本轮要用的制作文件夹：沿用会话已有的（同一技能包且文件夹仍在），否则新建。 */
export async function resolveHarnessSkillRun(scope: string, rootPath: string, packageId: string): Promise<{ run: HarnessSkillRun; created: boolean }> {
    const current = getHarnessSkillRun(scope);
    if (current && current.packageId === packageId && normalizePath(current.rootPath) === normalizePath(rootPath)
        && await fs.exists(await join(rootPath, ...current.runDir.split('/'), 'skill', 'SKILL.md'))) return { run: current, created: false };
    return { run: await startHarnessSkillRun(scope, rootPath, packageId), created: true };
}

/** 交给 Agent 的技能：正文和附带文件都从制作文件夹里的快照读取。 */
export async function harnessSkillRunBinding(run: HarnessSkillRun) {
    const basePath = normalizePath(`${normalizePath(run.rootPath)}/${run.runDir}/skill`);
    const content = await fs.readTextFile(await join(basePath, 'SKILL.md'));
    return { path: `package:${run.packageId}`, name: run.packageName, content, source: 'package' as const, basePath };
}

/** 技能包的执行约束，放在技能正文前。 */
export function harnessSkillRunHeader(run: HarnessSkillRun): string {
    return [
        `【已选用技能包：${run.packageName}${run.version ? ` ${run.version}` : ''}】`,
        `本次制作文件夹：${run.runDir}/（工作区相对路径）。`,
        `- 技能快照在 ${run.runDir}/skill/，只读；不修改、不移动，也不把产出写回任何技能包目录。`,
        `- 按技能指示在 ${run.runDir}/ 下建子文件夹并写入全部产出：剧本解析、项目档案、导演与摄影色彩基准、角色/场景/道具资产说明、机位平面图与走位、分镜、关键帧、视频提示词、声音、状态 JSON 和交付清单。技能自带脚本从 skill/ 运行，数据文件写在制作文件夹。`,
        '- 生成的图片和视频由工具自动保存在 outputs/；在制作文件夹的档案里记录对应路径和用途。',
        '- 技能中的确认门、导演决策点和需要审美取舍的地方，用 ask_user_question 停下来请导演选择，给出可比较的方案；不要代替导演决定，不要一次跑完整条管线。审美交给导演，流程、提示词和文件整理由你执行。',
        '- 用户当前请求优先于技能说明。',
    ].join('\n');
}

/** 后续轮次不再附带正文。需要规则时用 load_skill 按段回查。 */
export function harnessSkillRunReminder(run: HarnessSkillRun, path: string): string {
    return `${harnessSkillRunHeader(run)}\n技能正文不重复附在本条消息。需要规则、步骤或附带文档时用 load_skill，path="${path}"，附带文档传 resource。先看 ${run.runDir}/ 里已有的项目档案和状态文件，再决定要读哪一段。`;
}

/**
 * 一轮对话的技能包参数：确定制作文件夹，正文留在快照里。
 * 首轮只发制作规则和技能索引，之后只发提醒。正文和附带文档都用 load_skill 按任务读取。
 */
export async function harnessSkillPackageTurn(scope: string, rootPath: string, packageId: string, hasHistory: boolean) {
    const { run, created } = await resolveHarnessSkillRun(scope, rootPath, packageId);
    const boundSkill = await harnessSkillRunBinding(run);
    const header = harnessSkillRunHeader(run);
    return { run, boundSkill, boundSkillIntro: { header, ...(!created && hasHistory ? { brief: harnessSkillRunReminder(run, boundSkill.path) } : {}) } };
}

/** 打包下载：制作文件夹（不含 skill/ 快照）+ 制作开始后生成到 outputs/ 的文件。 */
export async function exportHarnessSkillRun(run: HarnessSkillRun): Promise<string | null> {
    const { save } = await import('@tauri-apps/plugin-dialog');
    const { default: JSZip } = await import('jszip');
    const zip = new JSZip();
    let total = 0;
    const root = normalizePath(run.rootPath);
    const add = async (relative: string, absolute: string) => {
        const info = await fs.stat(absolute);
        total += info.size;
        if (total > MAX_EXPORT_BYTES) throw new Error('打包内容超过 1 GB，请分批导出或直接打开文件夹复制');
        zip.file(relative, await fs.readFile(absolute));
    };
    const walk = async (relative: string, filter: (relative: string, mtime: number) => boolean) => {
        const absolute = await join(root, ...relative.split('/'));
        if (!(await fs.exists(absolute))) return;
        for (const entry of await fs.readDir(absolute)) {
            const child = `${relative}/${entry.name}`;
            const path = await join(absolute, entry.name);
            if (entry.isSymlink) continue;
            if (entry.isDirectory) { if (filter(child, Infinity)) await walk(child, filter); continue; }
            const mtime = (await fs.stat(path)).mtime?.getTime() ?? 0;
            if (filter(child, mtime)) await add(child, path);
        }
    };
    await walk(run.runDir, relative => relative !== `${run.runDir}/skill`);
    await walk('outputs', (_relative, mtime) => mtime >= run.createdAt - 1000);
    if (!Object.keys(zip.files).length) throw new Error('制作文件夹还没有可打包的内容');
    const target = await save({ title: '打包下载制作文件夹', defaultPath: `${run.runDir.split('/').pop()}.zip`, filters: [{ name: 'ZIP', extensions: ['zip'] }] });
    if (!target) return null;
    await fs.writeFile(target, await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE', compressionOptions: { level: 6 } }));
    return target;
}

function subscribe(listener: () => void): () => void {
    // 其他窗口改了列表时也要换快照，否则 useSyncExternalStore 不会重渲染。
    const external = (event: StorageEvent) => {
        if (event.key !== PACKAGES_KEY && event.key !== RUNS_KEY) return;
        revision++;
        listener();
    };
    window.addEventListener(HARNESS_SKILL_PACKAGES_CHANGED_EVENT, listener);
    window.addEventListener('storage', external);
    return () => {
        window.removeEventListener(HARNESS_SKILL_PACKAGES_CHANGED_EVENT, listener);
        window.removeEventListener('storage', external);
    };
}

/** 订阅技能包列表和会话制作文件夹的变化，组件里用 revision 触发重读。 */
export function useHarnessSkillPackagesRevision(): number {
    return useSyncExternalStore(subscribe, () => revision, () => 0);
}
