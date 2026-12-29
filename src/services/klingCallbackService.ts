/**
 * 可灵 O1 Callback 服务
 * 用于处理可灵 O1 的异步任务完成通知
 */

interface KlingCallbackData {
    task_id: string;
    task_status: 'submitted' | 'processing' | 'succeed' | 'success' | 'failed' | 'failure';
    task_status_msg?: string;
    created_at: number;
    updated_at: number;
    task_result?: {
        images?: Array<{ index: number; url: string }>;
        videos?: Array<{ id: string; url: string; duration: string }>;
    };
}

// 存储 callback 处理函数的 Map
const callbackHandlers = new Map<string, (data: KlingCallbackData) => void>();
const MAX_CALLBACK_HANDLERS = 512;

// 存储待处理的 callback 数据
const pendingCallbacks = new Map<string, KlingCallbackData>();
const MAX_PENDING_CALLBACKS = 256;

function isTerminalCallback(data: KlingCallbackData): boolean {
    return (
        data.task_status === 'succeed' ||
        data.task_status === 'success' ||
        data.task_status === 'failed' ||
        data.task_status === 'failure'
    );
}

function rememberPendingCallback(data: KlingCallbackData): void {
    // 同一个任务只保留最新快照；长会话里未知/过期 callback 不能无限占用 JS 堆。
    pendingCallbacks.delete(data.task_id);
    pendingCallbacks.set(data.task_id, data);
    while (pendingCallbacks.size > MAX_PENDING_CALLBACKS) {
        const oldest = pendingCallbacks.keys().next().value as string | undefined;
        if (!oldest) break;
        pendingCallbacks.delete(oldest);
    }
}

/**
 * 注册 callback 处理函数
 */
export const registerKlingCallback = (taskId: string, handler: (data: KlingCallbackData) => void) => {
    console.log('[KlingCallbackService] 注册 callback 处理函数:', taskId);
    callbackHandlers.delete(taskId);
    callbackHandlers.set(taskId, handler);
    while (callbackHandlers.size > MAX_CALLBACK_HANDLERS) {
        const oldest = callbackHandlers.keys().next().value as string | undefined;
        if (!oldest) break;
        callbackHandlers.delete(oldest);
    }

    // 如果已经有待处理的 callback 数据，立即处理
    const pendingData = pendingCallbacks.get(taskId);
    if (pendingData) {
        console.log('[KlingCallbackService] 处理待处理的 callback 数据:', taskId);
        pendingCallbacks.delete(taskId);
        try {
            handler(pendingData);
        } finally {
            if (isTerminalCallback(pendingData)) callbackHandlers.delete(taskId);
        }
    }
};

/**
 * 注销 callback 处理函数
 */
export const unregisterKlingCallback = (taskId: string) => {
    console.log('[KlingCallbackService] 注销 callback 处理函数:', taskId);
    callbackHandlers.delete(taskId);
};

/**
 * 处理 callback 数据
 */
export const handleKlingCallback = (data: KlingCallbackData) => {
    console.log('[KlingCallbackService] 收到 callback 数据:', {
        task_id: data.task_id,
        task_status: data.task_status,
        has_videos: !!data.task_result?.videos?.length,
        has_images: !!data.task_result?.images?.length
    });

    const handler = callbackHandlers.get(data.task_id);
    if (handler) {
        console.log('[KlingCallbackService] 调用已注册的处理函数');
        try {
            handler(data);
        } finally {
            // 成功/失败后闭包会持有 node、connections、API 响应；必须立即释放。
            if (isTerminalCallback(data)) callbackHandlers.delete(data.task_id);
        }
    } else {
        console.log('[KlingCallbackService] 没有找到处理函数，存储为待处理数据');
        rememberPendingCallback(data);
    }
};

/** 仅供诊断/测试，避免暴露 callback 内容本身。 */
export const getKlingCallbackRegistryStatus = () => ({
    handlers: callbackHandlers.size,
    pending: pendingCallbacks.size,
});

/**
 * 获取 callback URL
 * 用于在创建任务时设置 callback_url
 */
export const getKlingCallbackUrl = (): string => {
    // 获取 callback 服务器 URL（从环境变量或使用默认值）
    const callbackServerUrl = import.meta.env.VITE_KLING_CALLBACK_URL || 
                             (typeof window !== 'undefined' && (window as any).__KLING_CALLBACK_URL__) ||
                             `${window.location.origin}`;
    
    // 返回完整的 callback URL
    return `${callbackServerUrl}/api/kling-callback`;
};

/**
 * 清空所有 callback 处理函数和待处理数据
 */
export const clearAllKlingCallbacks = () => {
    console.log('[KlingCallbackService] 清空所有 callback 处理函数和待处理数据');
    callbackHandlers.clear();
    pendingCallbacks.clear();
};
