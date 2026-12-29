import { useEffect } from 'react';
import type { CloseRequestedEvent } from '@tauri-apps/api/window';

/**
 * Tauri窗口关闭警告Hook
 * 在用户尝试关闭窗口时，检查是否有未保存的内容并显示警告
 */

// 检测是否在Tauri环境中
const isTauriEnv = () => {
    try {
        return (
            typeof window !== 'undefined' && 
            (
                '__TAURI_INTERNALS__' in window ||
                '__TAURI__' in window ||
                window.location.protocol === 'tauri:'
            )
        );
    } catch {
        return false;
    }
};

interface UseWindowCloseWarningOptions {
    /**
     * 是否启用关闭警告
     */
    enabled?: boolean;
    
    /**
     * 自定义检查函数，返回true表示有未保存的内容
     */
    checkUnsavedChanges?: () => boolean;
    
    /**
     * 自定义警告消息
     */
    message?: string;
}

export const useWindowCloseWarning = (options: UseWindowCloseWarningOptions = {}) => {
    const {
        enabled = true,
        checkUnsavedChanges,
        message = '你有未保存的内容，确定要关闭吗？'
    } = options;

    useEffect(() => {
        if (!enabled) return;

        const isTauri = isTauriEnv();

        // 处理函数
        const handleBeforeUnload = (e: BeforeUnloadEvent) => {
            // 检查是否有未保存的内容
            const hasUnsavedChanges = checkUnsavedChanges ? checkUnsavedChanges() : true;
            
            if (hasUnsavedChanges) {
                // 标准的浏览器行为
                e.preventDefault();
                e.returnValue = message;
                return message;
            }
        };

        // Tauri特定的窗口关闭处理
        const setupTauriCloseHandler = async () => {
            if (!isTauri) return;

            try {
                // 动态导入Tauri API（Tauri v2 使用 getCurrentWindow 替代 appWindow）
                const { getCurrentWindow } = await import('@tauri-apps/api/window');
                const currentWindow = getCurrentWindow();

                // 监听窗口关闭事件
                const unlisten = await currentWindow.onCloseRequested(async (event: CloseRequestedEvent) => {
                    // 检查是否有未保存的内容
                    const hasUnsavedChanges = checkUnsavedChanges ? checkUnsavedChanges() : true;
                    
                    if (hasUnsavedChanges) {
                        // 阻止默认关闭行为
                        event.preventDefault();
                        
                        // 显示确认对话框
                        const { ask } = await import('@tauri-apps/plugin-dialog');
                        const confirmed = await ask(message, {
                            title: '确认关闭',
                            kind: 'warning',
                            okLabel: '关闭',
                            cancelLabel: '取消'
                        });
                        
                        if (confirmed) {
                            // 用户确认关闭，退出应用
                            await currentWindow.close();
                        }
                    }
                });

                return unlisten;
            } catch (error) {
                console.error('[WindowCloseWarning] Failed to setup Tauri handler:', error);
            }
        };

        // 浏览器环境：使用beforeunload事件
        if (!isTauri) {
            window.addEventListener('beforeunload', handleBeforeUnload);
        }

        // Tauri环境：使用Tauri API
        let tauriUnlisten: (() => void) | undefined;
        if (isTauri) {
            setupTauriCloseHandler().then(unlisten => {
                tauriUnlisten = unlisten;
            });
        }

        // 清理函数
        return () => {
            if (!isTauri) {
                window.removeEventListener('beforeunload', handleBeforeUnload);
            }
            if (tauriUnlisten) {
                tauriUnlisten();
            }
        };
    }, [enabled, checkUnsavedChanges, message]);
};

/**
 * 简化版：基于节点数量的关闭警告
 */
export const useNodeCountCloseWarning = (nodeCount: number, threshold: number = 0) => {
    useWindowCloseWarning({
        enabled: nodeCount > threshold,
        checkUnsavedChanges: () => nodeCount > threshold,
        message: `画布上有 ${nodeCount} 个节点，确定要关闭吗？\n\n建议先保存工作流或导出项目。`
    });
};

/**
 * 基于最后保存时间的关闭警告
 */
export const useTimeSinceLastSaveWarning = (lastSaveTime: number | null, warningThresholdMs: number = 5 * 60 * 1000) => {
    useWindowCloseWarning({
        enabled: true,
        checkUnsavedChanges: () => {
            if (!lastSaveTime) return true; // 从未保存过
            const timeSinceLastSave = Date.now() - lastSaveTime;
            return timeSinceLastSave > warningThresholdMs; // 超过阈值时间未保存
        },
        message: '你有未保存的更改，确定要关闭吗？\n\n建议先保存工作流。'
    });
};
