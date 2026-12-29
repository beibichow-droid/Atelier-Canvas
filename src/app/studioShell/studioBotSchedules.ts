import { canonicalWorkspaceRoot } from '../../utils/conversationBinding';
import { readHarnessSchedules, type HarnessSchedule } from '../../utils/studioHarnessSchedules';
import { botIsRunning, botTaskChatId, getStudioBots, loadStudioBots } from './studioBots';

export const botScheduleScope = (root: string, chatId: string) => `studio-bot:${encodeURIComponent(canonicalWorkspaceRoot(root))}:${encodeURIComponent(chatId)}`;
export const botScheduleRoot = (schedule: HarnessSchedule) => decodeURIComponent(schedule.scope.split(':')[1] || '');
export async function readBotSchedules(chatId: string) {
    return (await readHarnessSchedules()).filter(row => row.scope.startsWith('studio-bot:') && row.scope.split(':')[2] === encodeURIComponent(chatId));
}
export async function dispatchBotSchedule(schedule: HarnessSchedule): Promise<void | 'busy'> {
    await loadStudioBots();
    const [surface, rootKey, chatKey] = schedule.scope.split(':');
    if (surface !== 'studio-bot' || !rootKey || !chatKey) throw new Error('定时任务缺少 Bot 或工作区');
    const state = getStudioBots(), chat = state.conversations.find(chat => chat.id === decodeURIComponent(chatKey));
    if (!chat || chat.archived) throw new Error('定时任务所属对话不存在');
    if (state.tasks.some(task => botTaskChatId(task) === chat.id && botIsRunning(task.status))) return 'busy';
    const { sendBotTask } = await import('./studioBotRuntime');
    await sendBotTask(chat.adminId, schedule.prompt, [], chat.id, { automatic: true, rootPath: decodeURIComponent(rootKey), scheduleId: schedule.id, referenceSnapshots: schedule.references });
}
