import { useEffect, useRef } from 'react';

interface KlingCallbackData {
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

interface UseKlingCallbackParams {
    onCallback?: (data: KlingCallbackData) => void;
}

/**
 * 可灵 O1 Callback 处理 Hook
 * 用于接收和处理可灵 O1 的异步任务完成通知
 */
export const useKlingCallback = ({ onCallback }: UseKlingCallbackParams = {}) => {
    const callbackHandlerRef = useRef<((event: MessageEvent) => void) | null>(null);

    useEffect(() => {
        // 创建 callback 处理函数
        const handleCallback = (event: MessageEvent) => {
            try {
                const data = event.data as KlingCallbackData;
                
                if (data && data.task_id) {
                    console.log('[KlingCallback] 收到 callback 数据:', {
                        task_id: data.task_id,
                        task_status: data.task_status,
                        has_videos: !!data.task_result?.videos?.length,
                        has_images: !!data.task_result?.images?.length
                    });
                    
                    // 调用外部处理函数
                    if (onCallback) {
                        onCallback(data);
                    }
                }
            } catch (error) {
                console.error('[KlingCallback] 处理 callback 数据失败:', error);
            }
        };

        callbackHandlerRef.current = handleCallback;

        // 监听 callback 事件
        window.addEventListener('message', handleCallback);

        return () => {
            window.removeEventListener('message', handleCallback);
        };
    }, [onCallback]);

    return {
        // 手动触发 callback（用于测试）
        triggerCallback: (data: KlingCallbackData) => {
            if (callbackHandlerRef.current) {
                callbackHandlerRef.current(new MessageEvent('message', { data }));
            }
        }
    };
};
