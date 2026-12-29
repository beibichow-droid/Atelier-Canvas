import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { HistoryItem } from '../../types';
import { taskRuntimeStore } from '../../stores/taskRuntimeStore';
import {
    buildTaskCompletionNotice, getTaskNotificationsEnabled, sendTaskCompletionNotification, setTaskNotificationsEnabled,
    startTaskCompletionNotifications,
    createTaskCompletionNotifier, getTaskNotificationCategoryEnabled, setTaskNotificationCategoryEnabled,
} from '../taskCompletionNotification';

const native = vi.hoisted(() => ({ invoke: vi.fn(), supported: true }));
vi.mock('@tauri-apps/api/core', () => ({ invoke: native.invoke }));
vi.mock('../tauriProxy', () => ({ isTauriEnvironment: () => native.supported }));
let stop: () => void;
const item = (id: string, status: HistoryItem['status'] = 'generating') => ({
    id, status, type: 'image', url: '', prompt: 'private prompt', time: '', timestamp: 1,
    sourceNodeId: id, modelName: 'GPT Image 2', durationMs: 12500,
} as HistoryItem);
const complete = (id: string) => {
    taskRuntimeStore.syncHistoryItem(item(id));
    taskRuntimeStore.syncHistoryItem(item(id, 'completed'));
};

beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-09-27T13:14:00Z'));
    const values = new Map<string, string>();
    vi.stubGlobal('localStorage', {
        getItem: (key: string) => values.get(key) ?? null,
        setItem: (key: string, value: string) => values.set(key, value),
    });
    native.invoke.mockReset().mockResolvedValue(undefined);
    native.supported = true;
    taskRuntimeStore.reset();
    stop = startTaskCompletionNotifications();
});
afterEach(() => { stop(); taskRuntimeStore.reset(); vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

it('defaults off and persists the switch across runtime restarts', async () => {
    expect(getTaskNotificationsEnabled()).toBe(false);
    complete('off');
    await vi.runAllTimersAsync();
    expect(native.invoke).not.toHaveBeenCalled();
    setTaskNotificationsEnabled(true);
    stop();
    stop = startTaskCompletionNotifications();
    expect(getTaskNotificationsEnabled()).toBe(true);
    complete('enabled');
    await vi.runAllTimersAsync();
    expect(native.invoke).toHaveBeenCalledExactlyOnceWith('show_task_completion_notification', {
        notice: buildTaskCompletionNotice(item('enabled'), Date.now() - 350),
    });
});

it('ignores cold history, failures and progress; keeps a separate card for each completed task without duplicate resource updates', async () => {
    setTaskNotificationsEnabled(true);
    taskRuntimeStore.syncHistoryItem(item('old', 'completed'));
    taskRuntimeStore.syncHistoryItem(item('failed'));
    taskRuntimeStore.syncHistoryItem(item('failed', 'failed'));
    taskRuntimeStore.syncHistoryItem(item('progress'));
    taskRuntimeStore.setProgress('progress', 100);
    await vi.runAllTimersAsync();
    expect(native.invoke).not.toHaveBeenCalled();
    complete('one');
    taskRuntimeStore.syncHistoryItem(item('two'));
    taskRuntimeStore.syncHistoryItem({ ...item('two', 'completed'), type: 'video', modelName: 'Seedance 2.0' });
    taskRuntimeStore.syncHistoryItem({ ...item('one', 'completed'), url: 'https://example.com/result.png' });
    await vi.advanceTimersByTimeAsync(349);
    expect(native.invoke).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(native.invoke).toHaveBeenCalledTimes(2);
    const notices = native.invoke.mock.calls.map(call => call[1].notice);
    expect(notices[0].title).toBe('图片生成任务已完成');
    expect(notices[0].body).toBe('模型：GPT Image 2 · 任务 #one');
    expect(notices[1].title).toBe('视频生成任务已完成');
    expect(notices[1].body).toBe('模型：Seedance 2.0 · 任务 #two');
    expect(notices[0].detail).toContain('用时 12.5s');
    expect(JSON.stringify(notices)).not.toContain('private prompt');
    expect(JSON.stringify(notices)).not.toContain('https://');
});

it('drops pending notifications on disable even if immediately enabled again', async () => {
    setTaskNotificationsEnabled(true);
    complete('pending');
    setTaskNotificationsEnabled(false);
    setTaskNotificationsEnabled(true);
    await vi.runAllTimersAsync();
    expect(native.invoke).not.toHaveBeenCalled();
    complete('next');
    await vi.runAllTimersAsync();
    expect(native.invoke).toHaveBeenCalledTimes(1);
});

it('also respects the disabled switch for the test button', async () => {
    setTaskNotificationsEnabled(false);
    await sendTaskCompletionNotification();
    expect(native.invoke).not.toHaveBeenCalled();
});

it('does not invoke or request browser permissions outside the desktop app', async () => {
    native.supported = false;
    setTaskNotificationsEnabled(true);
    complete('browser');
    await sendTaskCompletionNotification();
    await vi.runAllTimersAsync();
    expect(native.invoke).not.toHaveBeenCalled();
});

it('keeps generation successful when the OS notification fails and allows later notifications', async () => {
    const warning = vi.spyOn(console, 'warn').mockImplementation(() => {});
    native.invoke.mockRejectedValueOnce(new Error('OS unavailable'));
    setTaskNotificationsEnabled(true);
    complete('first');
    await vi.runAllTimersAsync();
    expect(warning).toHaveBeenCalledTimes(1);
    expect(taskRuntimeStore.getTaskSnapshot('first')?.status).toBe('completed');
    complete('second');
    await vi.runAllTimersAsync();
    expect(native.invoke).toHaveBeenCalledTimes(2);
});

it('sends the test without creating a generation task and cleans up on dispose', async () => {
    setTaskNotificationsEnabled(true);
    await sendTaskCompletionNotification();
    expect(native.invoke).toHaveBeenCalledExactlyOnceWith('show_task_completion_notification', {
        notice: expect.objectContaining({ title: '任务完成通知测试' }),
    });
    expect(taskRuntimeStore.getLatestTerminalSnapshot()).toBeNull();
    native.invoke.mockClear();
    complete('pending');
    stop();
    complete('after-unmount');
    await vi.runAllTimersAsync();
    expect(native.invoke).not.toHaveBeenCalled();
});

it('uses the existing frozen duration, identifies the tool and never derives completion time from submission time', () => {
    const notice = buildTaskCompletionNotice({ ...item('task-12345678'), studioTool: 'layer-split',
        modelName: '  GPT\nImage 2  ', durationMs: 1200, generationTime: '1.2s', startTime: Date.now() - 60_000,
    });
    expect(notice.title).toBe('图层拆分任务已完成');
    expect(notice.body).toBe('模型：GPT Image 2 · 任务 #12345678');
    expect(notice.detail).toContain('用时 1.2s');
    expect(notice.detail).not.toContain('60.0s');
    const missing = buildTaskCompletionNotice({ id: 'old', type: 'audio', modelName: '' });
    expect(missing.body).toContain('未记录模型');
    expect(missing.detail).not.toContain('用时');
});

it('persists independent categories and drops only the disabled category from the queue', async () => {
    setTaskNotificationsEnabled(true);
    expect(getTaskNotificationCategoryEnabled('analysis')).toBe(true);
    createTaskCompletionNotifier('analysis', { id: 'text', label: '文字分析', modelName: 'Qwen' })();
    createTaskCompletionNotifier('chat', { id: 'reply', label: '对话', modelName: 'Chat model' })();
    complete('image');
    setTaskNotificationCategoryEnabled('analysis', false);
    setTaskNotificationCategoryEnabled('analysis', true);
    setTaskNotificationCategoryEnabled('generation', false);
    await vi.runAllTimersAsync();
    expect(native.invoke.mock.calls.map(call => call[1].notice.title)).toEqual(['对话任务已完成']);
    stop(); stop = startTaskCompletionNotifications();
    expect(getTaskNotificationCategoryEnabled('generation')).toBe(false);
    expect(getTaskNotificationCategoryEnabled('chat')).toBe(true);
    complete('muted-image');
    await vi.runAllTimersAsync();
    expect(native.invoke).toHaveBeenCalledTimes(1);
});

it('notifies once per completed run and allows another run; abort and a missing success callback stay silent', async () => {
    setTaskNotificationsEnabled(true);
    const controller = new AbortController();
    const cancelled = createTaskCompletionNotifier('analysis', { id: 'cancelled', label: '文字分析', signal: controller.signal });
    createTaskCompletionNotifier('analysis', { id: 'failed', label: '文字分析' });
    const finished = createTaskCompletionNotifier('analysis', { id: 'same-node', label: '文字分析', modelName: 'Qwen' });
    await vi.advanceTimersByTimeAsync(12500);
    expect(native.invoke).not.toHaveBeenCalled();
    controller.abort(); cancelled();
    finished(); finished();
    await vi.runAllTimersAsync();
    expect(native.invoke).toHaveBeenCalledTimes(1);
    expect(native.invoke.mock.calls[0][1].notice).toMatchObject({ title: '文字分析任务已完成', detail: expect.stringContaining('12.5s') });
    createTaskCompletionNotifier('analysis', { id: 'same-node', label: '文字分析' })();
    await vi.runAllTimersAsync();
    expect(native.invoke).toHaveBeenCalledTimes(2);
});

it('waits for every submitted Agent node instead of notifying on submission or intermediate completion', async () => {
    setTaskNotificationsEnabled(true);
    setTaskNotificationCategoryEnabled('generation', false);
    taskRuntimeStore.beginNodeGenerating('first');
    taskRuntimeStore.syncHistoryItem(item('second'));
    createTaskCompletionNotifier('agent', { id: 'agent', label: 'Agent' })(['first', 'second']);
    await vi.runAllTimersAsync();
    expect(native.invoke).not.toHaveBeenCalled();
    complete('first');
    await vi.runAllTimersAsync();
    expect(native.invoke).not.toHaveBeenCalled();
    taskRuntimeStore.syncHistoryItem(item('second', 'completed'));
    await vi.runAllTimersAsync();
    expect(native.invoke).toHaveBeenCalledTimes(1);
    expect(native.invoke.mock.calls[0][1].notice.title).toBe('Agent任务已完成');
    taskRuntimeStore.syncHistoryItem({ ...item('second', 'completed'), url: 'updated' });
    await vi.runAllTimersAsync();
    expect(native.invoke).toHaveBeenCalledTimes(1);
});

it.each(['failed', 'removed', 'cancelled'] as const)('does not report Agent completion when background work is %s', async reason => {
    setTaskNotificationsEnabled(true);
    setTaskNotificationCategoryEnabled('generation', false);
    const controller = new AbortController();
    taskRuntimeStore.syncHistoryItem(item('child'));
    createTaskCompletionNotifier('agent', { id: 'agent', label: 'Agent', signal: controller.signal })(['child']);
    if (reason === 'failed') taskRuntimeStore.syncHistoryItem(item('child', 'failed'));
    if (reason === 'removed') taskRuntimeStore.remove('child');
    if (reason === 'cancelled') controller.abort();
    complete('child');
    await vi.runAllTimersAsync();
    expect(native.invoke).not.toHaveBeenCalled();
});

it('remembers a failed child when another task on the same node is still running', async () => {
    setTaskNotificationsEnabled(true);
    setTaskNotificationCategoryEnabled('generation', false);
    taskRuntimeStore.syncHistoryItem({ ...item('one'), sourceNodeId: 'shared' });
    taskRuntimeStore.syncHistoryItem({ ...item('two'), sourceNodeId: 'shared' });
    createTaskCompletionNotifier('agent', { id: 'agent', label: 'Agent' })(['shared']);
    taskRuntimeStore.syncHistoryItem({ ...item('one', 'failed'), sourceNodeId: 'shared' });
    taskRuntimeStore.syncHistoryItem({ ...item('two', 'completed'), sourceNodeId: 'shared' });
    await vi.runAllTimersAsync();
    expect(native.invoke).not.toHaveBeenCalled();
});
