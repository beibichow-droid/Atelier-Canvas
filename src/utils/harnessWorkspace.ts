import { documentDir, join } from '@tauri-apps/api/path';
import { mkdir } from '@tauri-apps/plugin-fs';
import { getStudioHarnessSettings } from './studioHarnessSettings';
import { localSkillChildFolderRel } from './localSkillWorkspace';

export async function harnessWorkspaceParent(): Promise<string> {
    return getStudioHarnessSettings().workspaceParent || await join(await documentDir(), 'Atelier 工作区');
}

export async function createHarnessWorkspaceDirectory(name?: string): Promise<string> {
    const folder = name?.trim() || `工作区-${new Date().toISOString().slice(0, 10)}-${crypto.randomUUID().slice(0, 8)}`;
    if (folder.length > 80 || /[<>:"|?*\u0000-\u001f]|[. ]$/.test(folder) || /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(folder)) throw new Error('工作区名称包含不可用字符或过长');
    const child = localSkillChildFolderRel('', folder);
    const parent = await harnessWorkspaceParent();
    await mkdir(parent, { recursive: true });
    const path = await join(parent, child);
    // Exclusive creation: a new workspace must never silently adopt an existing project.
    await mkdir(path);
    return path;
}
