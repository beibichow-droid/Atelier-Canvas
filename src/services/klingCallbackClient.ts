/**
 * 可灵 O1 Callback 客户端
 * 用于连接到 callback 服务器并接收实时通知
 */

import { handleKlingCallback } from './klingCallbackService';

interface KlingCallbackData {
    type?: string;
    task_id: string;
    task_status: 'submitted' | 'processing' | 'succeed' | 'failed';
    task_status_msg?: string;
    created_at: number;
    updated_at: number;
    task_result?: {
        images?: Array<{ index: number; url: string }>;
        videos?: Array<{ id: string; url: string; duration: string }>;
    };
}

let eventSource: EventSource | null = null;
let reconnectAttempts = 0;
const MAX_RECONNECT_ATTEMPTS = 5;
const RECONNECT_DELAY = 3000; // 3 秒

/**
 * 连接到 callback 服务器
 */
export const connectKlingCallbackServer = (serverUrl: string = '/api/kling-callback-stream') => {
    if (eventSource) {
        console.log('[KlingCallbackClient] 已经连接到服务器');
        return;
    }

    console.log('[KlingCallbackClient] 正在连接到服务器:', serverUrl);

    try {
        eventSource = new EventSource(serverUrl);

        // 连接打开
        eventSource.onopen = () => {
            console.log('[KlingCallbackClient] 已连接到服务器');
            reconnectAttempts = 0;
        };

        // 接收消息
        eventSource.onmessage = (event) => {
            try {
                const data = JSON.parse(event.data) as KlingCallbackData;
                
                if (data.type === 'connected') {
                    console.log('[KlingCallbackClient] 连接确认');
                } else if (data.task_id) {
                    console.log('[KlingCallbackClient] 收到 callback 数据:', {
                        task_id: data.task_id,
                        task_status: data.task_status
                    });
                    
                    // 处理 callback 数据
                    handleKlingCallback(data);
                }
            } catch (error) {
                console.error('[KlingCallbackClient] 解析消息失败:', error);
            }
        };

        // 错误处理
        eventSource.onerror = () => {
            console.error('[KlingCallbackClient] 连接错误');
            eventSource?.close();
            eventSource = null;

            // 尝试重新连接
            if (reconnectAttempts < MAX_RECONNECT_ATTEMPTS) {
                reconnectAttempts++;
                console.log(`[KlingCallbackClient] 将在 ${RECONNECT_DELAY}ms 后进行第 ${reconnectAttempts} 次重新连接`);
                setTimeout(() => {
                    connectKlingCallbackServer(serverUrl);
                }, RECONNECT_DELAY);
            } else {
                console.error('[KlingCallbackClient] 达到最大重新连接次数，放弃连接');
            }
        };
    } catch (error) {
        console.error('[KlingCallbackClient] 连接失败:', error);
    }
};

/**
 * 断开连接
 */
export const disconnectKlingCallbackServer = () => {
    if (eventSource) {
        console.log('[KlingCallbackClient] 断开连接');
        eventSource.close();
        eventSource = null;
        reconnectAttempts = 0;
    }
};

/**
 * 检查连接状态
 */
export const isKlingCallbackConnected = (): boolean => {
    return eventSource !== null && eventSource.readyState === EventSource.OPEN;
};

/**
 * 获取连接状态
 */
export const getKlingCallbackStatus = () => {
    return {
        connected: isKlingCallbackConnected(),
        readyState: eventSource?.readyState,
        reconnectAttempts
    };
};
