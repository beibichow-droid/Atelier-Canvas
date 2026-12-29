import { useEffect } from 'react';
import { connectKlingCallbackServer, disconnectKlingCallbackServer } from '../services/klingCallbackClient';

interface UseKlingCallbackConnectionParams {
    enabled?: boolean;
    serverUrl?: string;
}

/**
 * 可灵 O1 Callback 连接 Hook
 * 在应用启动时自动连接到 callback 服务器
 */
export const useKlingCallbackConnection = ({ 
    enabled = true, 
    serverUrl = '/api/kling-callback-stream' 
}: UseKlingCallbackConnectionParams = {}) => {
    useEffect(() => {
        if (!enabled) {
            return;
        }

        console.log('[useKlingCallbackConnection] 初始化 callback 连接');
        
        // 延迟连接，确保应用已完全加载
        const timer = setTimeout(() => {
            connectKlingCallbackServer(serverUrl);
        }, 1000);

        return () => {
            clearTimeout(timer);
            disconnectKlingCallbackServer();
        };
    }, [enabled, serverUrl]);
};
