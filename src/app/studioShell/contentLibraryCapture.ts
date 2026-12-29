import { historySqliteGetById, historySqliteUpsert } from '../../utils/historySqlite';
import { conversationScopeKey } from '../../utils/conversationBinding';
import { collectStudioThreadCreatedFiles } from './studioHomeLocalSkillMessages';
import type { StudioHomeLocalSkillMessage } from './studioHomeLocalSkillMessages';
import { getHarnessImages, observeHarnessImageHistory } from './studioHarnessImages';
import { stoppedLibraryHistory } from './contentLibraryGeneration';
import type { HarnessContent, LibraryContent } from './contentLibraryTypes';
import { exportStudioHomeChat } from './studioHomeChat';
import { exportStudioHomeHarness } from './studioHomeLocalSkill';

export async function captureLibraryThread(kind: 'chat' | 'harness', threadId: string, includeFiles: boolean): Promise<LibraryContent> {
    if (kind === 'chat') return exportStudioHomeChat(threadId);
    const content = await exportStudioHomeHarness(threadId);
    const scope = conversationScopeKey('studio-home', content.rootPath, threadId);
    const ids = new Set(content.messages.flatMap(message => message.imageGenerations?.flatMap(ref => ref.historyIds) || []));
    for (const id of ids) {
        const item = getHarnessImages().find(record => record.item.id === id)?.item || await historySqliteGetById(id);
        if (!item) throw new Error('部分 Harness 生成记录暂不可读取，请恢复缓存目录后重试');
        if (item.harnessImage?.scope !== scope) throw new Error('生成记录不属于此会话，已停止保存');
        content.history.push(item);
    }
    if (includeFiles) {
        try {
        const { resolveInsideLocalSkillRoot } = await import('../../utils/localSkillWorkspace');
        const fs = await import('@tauri-apps/plugin-fs');
        for (const file of collectStudioThreadCreatedFiles(content.messages)) {
            const parts = file.relPath.replace(/\\/g, '/').split('/');
            const absolute = resolveInsideLocalSkillRoot(content.rootPath, file.relPath);
            for (let index = 0; index <= parts.length; index++) {
                const path = index ? resolveInsideLocalSkillRoot(content.rootPath, parts.slice(0, index).join('/')) : content.rootPath;
                const info = await fs.lstat(path);
                if (info.isSymlink || (index === parts.length ? !info.isFile : !info.isDirectory)) throw new Error(`生成文件路径已变化：${file.relPath}`);
            }
            const bytes = await fs.readFile(absolute);
            const url = URL.createObjectURL(new Blob([bytes]));
            content.files.push({ name: file.relPath, url });
        }
        } catch (error) { content.files.forEach(file => URL.revokeObjectURL(file.url)); throw error; }
    }
    return content;
}

export async function restoreHarnessLibraryImages(content: HarnessContent, messages: StudioHomeLocalSkillMessage[], root: string, thread: string): Promise<void> {
    const scope = conversationScopeKey('studio-home', root, thread);
    const ids = new Map(content.history.map(item => [item.id, crypto.randomUUID()]));
    const requests = new Map<string, string>();
    const request = (id: string) => { if (!requests.has(id)) requests.set(id, crypto.randomUUID()); return requests.get(id)!; };
    const history = stoppedLibraryHistory(content.history).map(item => ({ ...item, id: ids.get(item.id)!, sourceNodeId: undefined,
        harnessImage: item.harnessImage ? { ...item.harnessImage, scope, requestId: request(item.harnessImage.requestId) } : undefined }));
    if (history.length && await historySqliteUpsert(history) !== history.length) throw new Error('生成记录恢复失败，请检查本地缓存目录；原存档已保留');
    for (const message of messages) if (message.imageGenerations) message.imageGenerations = message.imageGenerations.map(ref => ({ ...ref, requestId: request(ref.requestId), historyIds: ref.historyIds.map(id => ids.get(id)!).filter(Boolean) }));
    observeHarnessImageHistory(history, true, true);
}
