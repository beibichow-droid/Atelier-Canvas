import { isAssetFolderGroup, ROOT_GROUP } from './workspaceDiskFiles';
import { groupFilesByFolder, type WorkspaceFile } from './workspaceFiles';

export type GenerationInfo = { prompt?: string; referencePaths: string[] };
/** 一组素材：标题、说明（取组内第一条生成提示词）和文件。 */
export type AssetGroup = ReturnType<typeof groupFilesByFolder>[number] & { description?: string };

/** 系统目录不当作素材组：生成结果和对话附件只是存放位置，不代表某个角色或场景。 */
const SYSTEM_GROUP = /^(outputs|inputs)(\/|$)/;
const norm = (path: string) => path.replace(/\\/g, '/');

/**
 * 资产组（Flova 项目文件：一组 = 一个角色 / 场景 / 道具及其全部衍生图）：
 * - 参考图在素材文件夹里（如 角色/岛主/）时，以它为参考生成的图都归进这个文件夹组；
 * - 参考图在系统目录（outputs、inputs、根目录）时，按最上游的原图单独成组，组名用原图名；
 * - 没有参考关系的文件仍按文件夹分组。
 */
export function buildAssetGroups(files: readonly WorkspaceFile[], infoOf: (file: WorkspaceFile) => GenerationInfo | undefined): AssetGroup[] {
    const byPath = new Map(files.filter(file => file.relPath).map(file => [file.relPath!, file]));
    const rootOf = new Map<string, string>();
    const resolve = (path: string, seen = new Set<string>()): string => {
        const cached = rootOf.get(path);
        if (cached) return cached;
        const file = byPath.get(path);
        const parent = file ? infoOf(file)?.referencePaths.map(norm).find(ref => byPath.has(ref)) : undefined;
        if (!parent || seen.has(path)) { rootOf.set(path, path); return path; }
        seen.add(path);
        const root = resolve(parent, seen);
        rootOf.set(path, root);
        return root;
    };
    const folderOf = (root: string) => {
        const group = byPath.get(root)?.group;
        return group && group !== ROOT_GROUP && !SYSTEM_GROUP.test(group) ? group : undefined;
    };
    const derivedRoots = new Set(files.filter(file => file.relPath && resolve(file.relPath) !== file.relPath).map(file => resolve(file.relPath!)));
    const members = new Map<string, WorkspaceFile[]>();
    const intoFolder = new Map<string, WorkspaceFile[]>();
    for (const file of files) {
        if (!file.relPath || file.kind === 'document') continue;
        const root = resolve(file.relPath);
        if (!derivedRoots.has(root)) continue;
        const folder = folderOf(root);
        if (folder) {
            if (file.group !== folder) intoFolder.set(folder, [...(intoFolder.get(folder) ?? []), file]);
            continue;
        }
        members.set(root, [...(members.get(root) ?? []), file]);
    }
    const describe = (list: readonly WorkspaceFile[]) => {
        const prompt = list.map(file => infoOf(file)?.prompt?.trim()).find(Boolean);
        if (!prompt) return undefined;
        const text = prompt.replace(/\s+/g, ' ').trim();
        return text.length > 42 ? `${text.slice(0, 42)}…` : text;
    };
    const taken = new Set([...members.values(), ...intoFolder.values()].flat().map(file => file.id));
    const assets: AssetGroup[] = [...members.entries()].map(([root, list]) => {
        const head = byPath.get(root);
        const title = (head?.name || root).replace(/\.[a-z0-9]{2,5}$/i, '');
        // 原图在前，衍生图按路径排在后面。
        const ordered = [...list].sort((a, b) => (a.relPath === root ? -1 : b.relPath === root ? 1 : (a.relPath || '').localeCompare(b.relPath || '')));
        return { key: `asset:${root}`, title, source: 'disk', files: ordered, description: describe(ordered) };
    });
    const folders: AssetGroup[] = groupFilesByFolder(files.filter(file => !taken.has(file.id))).map(group => {
        const all = [...group.files, ...(group.source === 'disk' ? intoFolder.get(group.title) ?? [] : [])];
        return { ...group, files: all, description: intoFolder.has(group.title) ? describe(all) : undefined };
    });
    // 素材文件夹（角色、场景、道具）排最前，其次是按原图归的组，最后是其他文件夹。
    const isAssetFolder = (group: AssetGroup) => group.source === 'disk' && isAssetFolderGroup(group.title);
    return [...folders.filter(isAssetFolder), ...assets, ...folders.filter(group => !isAssetFolder(group))];
}
