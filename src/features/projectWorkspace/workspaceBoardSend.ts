import type { WorkspaceFile } from './workspaceFiles';
import { workspaceCanvasPath } from './workspaceDiskFiles';
import type { WorkspaceVideoImport } from './workspaceVideoPrompt';

export type BoardSendItem = { file: WorkspaceFile; relPath: string; prompt?: string; model?: string; markdown?: string };
export type BoardSendPlan = { items: BoardSendItem[]; video?: WorkspaceVideoImport };

export function planBoardSend(
    files: readonly WorkspaceFile[], records: ReadonlyMap<string, GenerationRecordInfo>, video?: WorkspaceVideoImport,
): BoardSendPlan {
    const items: BoardSendItem[] = [];
    const seen = new Set<string>();
    for (const file of files) {
        const relPath = workspaceCanvasPath(file);
        if (file.source !== 'disk' || file.kind !== 'image' || !relPath || seen.has(relPath)) continue;
        seen.add(relPath);
        const record = records.get(file.id);
        items.push({ file, relPath, prompt: record?.prompt, model: record?.model });
    }
    return { items, video };
}

export type GenerationRecordInfo = { prompt?: string; model?: string; ratio?: string; resolution?: string; referencePaths: string[] };

/** 读生成记录（`<id>.json`）：提示词、模型、比例和参考图路径。没有记录或读不到时不在结果里。 */
export async function loadGenerationInfo(rootPath: string, files: readonly WorkspaceFile[]): Promise<Map<string, GenerationRecordInfo>> {
    const { readLocalSkillText } = await import('../../utils/localSkillWorkspace');
    const result = new Map<string, GenerationRecordInfo>();
    for (const file of files) if (file.generation) result.set(file.id, file.generation);
    const text = (value: unknown) => (typeof value === 'string' && value.trim() ? value : undefined);
    await Promise.all(files.filter(file => file.metaRelPath).map(async file => {
        try {
            const raw = JSON.parse((await readLocalSkillText(rootPath, file.metaRelPath!, { full: true, coding: true })).content) as Record<string, unknown>;
            result.set(file.id, {
                prompt: text(raw.prompt), model: text(raw.model), ratio: text(raw.ratio), resolution: text(raw.resolution),
                referencePaths: Array.isArray(raw.referencePaths) ? raw.referencePaths.filter((item): item is string => typeof item === 'string') : [],
            });
        } catch { /* 记录损坏或已删除：当作没有记录 */ }
    }));
    return result;
}

/** 只要参考图路径的旧接口。 */
export async function loadReferencePaths(rootPath: string, files: readonly WorkspaceFile[]): Promise<Map<string, string[]>> {
    const info = await loadGenerationInfo(rootPath, files);
    return new Map([...info].map(([id, item]) => [id, item.referencePaths]));
}
