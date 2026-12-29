import { flushCacheDirectoryState } from './cacheDirectorySwitch';
import { isTeachingMode, PENDING_TEACHING_MODE_KEY } from './teachingMode';
import { studioActivitySnapshot } from '../app/studioShell/studioActivity';
import { taskRuntimeStore } from '../stores/taskRuntimeStore';

const savers = new Set<() => Promise<void>>();
export function registerTeachingModeSaver(save: () => Promise<void>): () => void {
    savers.add(save);
    return () => { savers.delete(save); };
}

export async function switchTeachingMode(): Promise<void> {
    const activity = studioActivitySnapshot();
    if (Object.values(activity).some(ids => ids.size) || taskRuntimeStore.hasActiveGeneratingTasks()) throw new Error('请等待当前对话和生成任务完成后再切换教学模式。');
    const { hasChatComposerDrafts } = await import('./chatComposerStore');
    if (hasChatComposerDrafts()) throw new Error('画布对话中还有未发送的草稿，请先发送或清空后再切换，避免草稿丢失。');
    for (const save of savers) await save();
    await flushCacheDirectoryState();
    const { flushDiskLocalStorage } = await import('./cacheDirLocalStorage');
    await flushDiskLocalStorage();
    localStorage.setItem(PENDING_TEACHING_MODE_KEY, isTeachingMode() ? '0' : '1');
    window.location.reload();
}
