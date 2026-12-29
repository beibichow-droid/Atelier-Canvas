import { taskRuntimeStore } from '../stores/taskRuntimeStore';
import { isTauriEnvironment } from './tauriProxy';
import type { HistoryItem } from '../types';
import { formatHistoryDurationMs } from './historyTaskLifecycle';
import { invoke } from '@tauri-apps/api/core';

const STORAGE_KEY = 'qiaodoumayi_task_completion_notifications';
const listeners = new Set<() => void>();
export type TaskNotificationCategory = 'generation' | 'analysis' | 'agent' | 'chat';
const completionListeners = new Set<(category: TaskNotificationCategory, notice: TaskCompletionNotice) => void>();

export type TaskCompletionNotice = { title: string; body: string; detail: string };

const TASK_LABELS = { image: '图片生成', video: '视频生成', audio: '音频生成', '3d': '3D 生成' };
const TOOL_LABELS: Partial<Record<NonNullable<HistoryItem['studioTool']>, string>> = {
    'product-clone': '爆款复刻',
    'image-wash': '质感增强',
    'image-upscale': '图像放大',
    'cutout-repair': '智能抠补',
    'local-edit': '局部修改',
    'dual-alpha': '黑白图抠图',
    'layer-split': '图层拆分', product: '产品图生成', relight: '重新打光', instruct: '指令改图', tile: '图片平铺', pattern: '图案工具',
    'see-through': '角色分层',
    'eight-directions': '角色八方向',
    'scene-generation': '场景生成',
    'image-matte': '抠图去背',
    'video-frames': '视频转序列帧',
    'free-sequence': '自由序列',
    'sprite-hop': '涂鸦精灵',
    'starter-character': '基础像素角色',
    'hd2d-character': '标准 HD2D 角色',
    'effect-library': '特效序列',
    'tile-adjust': '瓦片调整',
    'sprite-sheet-adjust': '序列图调整',
    'gif-merge': 'GIF 排序合并',
    'hd2d-optimize': 'HD2D 模型优化',
    'map-stitch': '地图拼接',
    'layer-composer': '智能图层合成',
    'image-process': '一键与精细处理',
    'asset-flow': '斜视与散切',
    'frame-tween': '光流补帧',
    'pixel-optimize': '像素转化与优化',
    'storyboard-image': '分镜图片生成', 'storyboard-video': '分镜视频生成',
};
const cleanLabel = (value: unknown, max: number) => typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : '';

export function buildTaskCompletionNotice(item: Pick<HistoryItem, 'id' | 'type' | 'modelName' | 'studioTool' | 'durationMs' | 'generationTime' | 'startTime'>, finishedAt = Date.now(), taskLabel?: string): TaskCompletionNotice {
    const label = taskLabel || (item.studioTool && TOOL_LABELS[item.studioTool]) || TASK_LABELS[item.type] || '生成';
    const model = cleanLabel(item.modelName, 80) || '未记录模型';
    const durationMs = item.durationMs ?? (item.startTime && item.startTime <= finishedAt ? finishedAt - item.startTime : undefined);
    const duration = cleanLabel(item.generationTime, 24) || formatHistoryDurationMs(durationMs);
    const time = new Date(finishedAt).toLocaleString('zh-CN', {
        month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false,
    });
    return {
        title: `${label}任务已完成`,
        body: `模型：${model} · 任务 #${cleanLabel(item.id, 120).slice(-8)}`,
        detail: `${time} 完成${duration ? ` · 用时 ${duration}` : ''}`,
    };
}

export function getTaskNotificationsEnabled(): boolean {
    try { return localStorage.getItem(STORAGE_KEY) === 'true'; } catch { return false; }
}

export function setTaskNotificationsEnabled(enabled: boolean): void {
    localStorage.setItem(STORAGE_KEY, String(enabled));
    listeners.forEach(listener => listener());
}

export function getTaskNotificationCategoryEnabled(category: TaskNotificationCategory): boolean {
    try { return localStorage.getItem(`${STORAGE_KEY}_${category}`) !== 'false'; } catch { return true; }
}

export function setTaskNotificationCategoryEnabled(category: TaskNotificationCategory, enabled: boolean): void {
    localStorage.setItem(`${STORAGE_KEY}_${category}`, String(enabled));
    listeners.forEach(listener => listener());
}

/** 每次用户操作创建一次；只在结果成功写回后调用，后台生成继续沿用运行时终态。 */
export function createTaskCompletionNotifier(category: TaskNotificationCategory, task: {
    id: string; label: string; modelName?: string; startTime?: number; signal?: AbortSignal;
}): (pendingNodeIds?: string[]) => void {
    const startTime = task.startTime ?? Date.now();
    let finished = false;
    return (pendingNodeIds = []) => {
        if (finished) return;
        finished = true;
        if (task.signal?.aborted || !getTaskNotificationsEnabled() || !getTaskNotificationCategoryEnabled(category) || !isTauriEnvironment()) return;
        const nodeIds = [...new Set(pendingNodeIds)];
        const unsubscribers: (() => void)[] = [];
        const dispose = () => {
            unsubscribers.splice(0).forEach(unsubscribe => unsubscribe());
            task.signal?.removeEventListener('abort', dispose);
        };
        const check = () => {
            if (task.signal?.aborted) { dispose(); return; }
            const snapshots = nodeIds.map(id => taskRuntimeStore.getNodeSnapshot(id));
            if (snapshots.some((snapshot, index) => snapshot.status === 'failed' ||
                (snapshot.status === 'idle' && !taskRuntimeStore.getNodeGeneratingSnapshot(nodeIds[index])))) {
                dispose();
                return;
            }
            if (nodeIds.some(id => taskRuntimeStore.getNodeGeneratingSnapshot(id))) return;
            dispose();
            const notice = buildTaskCompletionNotice({ id: task.id, modelName: task.modelName || '', type: 'image', startTime }, Date.now(), task.label);
            completionListeners.forEach(listener => listener(category, notice));
        };
        if (nodeIds.length) unsubscribers.push(taskRuntimeStore.subscribeTerminal(task => {
            if (task.status === 'failed' && task.nodeId && nodeIds.includes(task.nodeId)) dispose();
        }));
        for (const id of nodeIds) unsubscribers.push(taskRuntimeStore.subscribeNode(id, check));
        task.signal?.addEventListener('abort', dispose, { once: true });
        check();
    };
}

export function subscribeTaskNotifications(listener: () => void): () => void {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
}

export async function sendTaskCompletionNotification(notice?: TaskCompletionNotice): Promise<void> {
    if (!getTaskNotificationsEnabled() || !isTauriEnvironment()) return;
    await invoke('show_task_completion_notification', { notice: notice ?? {
        title: '任务完成通知测试',
        body: '这里会显示使用的模型和任务编号',
        detail: `${new Date().toLocaleTimeString('zh-CN', { hour12: false })} · 正式通知会显示完成时间与耗时`,
    } });
}

/** 只监听运行中任务的完成边沿；读取旧历史、进度和后续资源回写不会触发。 */
export function startTaskCompletionNotifications(): () => void {
    const pending: { category: TaskNotificationCategory; notice: TaskCompletionNotice }[] = [];
    let timer: ReturnType<typeof setTimeout> | undefined;
    const clearPending = () => {
        clearTimeout(timer);
        timer = undefined;
        pending.length = 0;
    };
    const unsubscribeSetting = subscribeTaskNotifications(() => {
        if (!getTaskNotificationsEnabled()) clearPending();
        else for (let index = pending.length - 1; index >= 0; index--) {
            if (!getTaskNotificationCategoryEnabled(pending[index].category)) pending.splice(index, 1);
        }
    });
    const enqueue = (category: TaskNotificationCategory, notice: TaskCompletionNotice) => {
        if (!getTaskNotificationsEnabled() || !getTaskNotificationCategoryEnabled(category) || !isTauriEnvironment()) return;
        pending.push({ category, notice });
        if (timer !== undefined) return;
        timer = setTimeout(() => {
            const notices = pending.slice();
            clearPending();
            for (const { category, notice } of notices) {
                if (!getTaskNotificationCategoryEnabled(category)) continue;
                void sendTaskCompletionNotification(notice).catch(error => {
                    console.warn('[TaskNotification] 系统通知发送失败', error);
                });
            }
        }, 350);
    };
    completionListeners.add(enqueue);
    const unsubscribeTask = taskRuntimeStore.subscribeTerminal((task, item) => {
        if (task.status === 'completed') enqueue('generation', buildTaskCompletionNotice(item ?? { id: task.taskId, type: 'image', modelName: '' }));
    });
    return () => { unsubscribeTask(); unsubscribeSetting(); completionListeners.delete(enqueue); clearPending(); };
}
