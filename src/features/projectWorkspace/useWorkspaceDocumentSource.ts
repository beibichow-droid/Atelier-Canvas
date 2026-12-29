import { useEffect, useMemo, useState } from 'react';
import type { CanvasNode } from '../../types';
import { readLocalSkillText, writeLocalSkillText } from '../../utils/localSkillWorkspace';
import type { WorkspaceDocumentSource } from './useWorkspaceDocument';
import { documentMaxLength, documentSettingsPatch, readDocumentContent, type WorkspaceFile } from './workspaceFiles';

/** 工作区文本文件读写上限，与画布文字节点相同。 */
const DISK_MAX = 200_000;

/**
 * 把「当前选中的文档」统一成一个读写源：
 * 画布节点读 settings 正文、写回 updateNode；工作区文件读磁盘、原子写回同一路径。
 * revision 变化（Agent 写过文件、一轮结束）时重读磁盘，让冲突检测能看到外部修改。
 */
export function useWorkspaceDocumentSource(file: WorkspaceFile | undefined, node: CanvasNode | undefined, rootPath: string | null,
    updateNode: (nodeId: string, updates: Partial<CanvasNode>) => void, revision: number, onDiskWritten: () => void): { source: WorkspaceDocumentSource | null; error: string } {
    const disk = file?.source === 'disk' && file.kind === 'document' && rootPath && file.relPath ? file.relPath : '';
    const [text, setText] = useState<{ key: string; content: string | null; error: string }>({ key: '', content: null, error: '' });
    const key = disk ? `${rootPath}|${disk}` : '';

    useEffect(() => {
        if (!disk || !rootPath) return;
        let cancelled = false;
        readLocalSkillText(rootPath, disk, { full: true, coding: true, fresh: true })
            .then(result => { if (!cancelled) setText({ key, content: result.content, error: '' }); })
            .catch(error => { if (!cancelled) setText({ key, content: null, error: error instanceof Error ? error.message : String(error) }); });
        return () => { cancelled = true; };
    }, [key, disk, rootPath, revision]);

    const canvasLive = node ? readDocumentContent(node) : null;
    const source = useMemo<WorkspaceDocumentSource | null>(() => {
        if (file?.kind !== 'document') return null;
        if (file.source === 'canvas' && node) {
            return {
                id: node.id, live: canvasLive, max: documentMaxLength(node),
                write: content => {
                    const patch = documentSettingsPatch(node, content);
                    if (patch) updateNode(node.id, { settings: { ...patch, aiGenerated: false } as CanvasNode['settings'] });
                },
            };
        }
        if (disk && rootPath) {
            return {
                id: file.id, live: text.key === key ? text.content : null, max: DISK_MAX,
                write: async content => {
                    await writeLocalSkillText(rootPath, disk, content, 'workspace', { preservePath: true });
                    setText({ key, content, error: '' });
                    onDiskWritten();
                },
            };
        }
        return null;
    }, [file, node, canvasLive, disk, rootPath, text, key, updateNode, onDiskWritten]);

    return { source, error: text.key === key ? text.error : '' };
}
