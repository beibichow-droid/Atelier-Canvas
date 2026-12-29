import { useEffect, useRef } from 'react';
import type { Dispatch, SetStateAction } from 'react';
import type { ApiConfig } from '../config/api.types';
import type { Theme } from '../types';
import { registerAppToast } from '../utils/appToastBridge';
import { setGenerationNodeAnimationMode } from '../utils/canvasNodeGeneratingVisual';
import type { GenerationNodeAnimationMode } from '../utils/generationNodeAnimationMode';
import { migrateOldSettings } from '../utils/modelSettingsManager';
import { applyDocumentColorScheme, syncNativeWindowTheme } from './windowTheme';
import { notifyCanvasChromeChanged } from './canvasDisplay/canvasChromeStore';

type UseAppGlobalEffectsParams = {
    theme: Theme;
    enableGenerationNodeAnimation: boolean;
    generationNodeAnimationMode: GenerationNodeAnimationMode;
    setCanvasFadedIn: Dispatch<SetStateAction<boolean>>;
    apiConfigs: ApiConfig[];
    globalApiKey: string;
    toastSuccess: (message: string, duration?: number) => void;
    toastError: (message: string, duration?: number) => void;
};

export function useAppGlobalEffects({
    theme,
    enableGenerationNodeAnimation,
    generationNodeAnimationMode,
    setCanvasFadedIn,
    apiConfigs,
    globalApiKey,
    toastSuccess,
    toastError,
}: UseAppGlobalEffectsParams) {
    const initializationRef = useRef(false);

    useEffect(() => {
        setGenerationNodeAnimationMode(generationNodeAnimationMode);
    }, [generationNodeAnimationMode, enableGenerationNodeAnimation]);

    useEffect(() => {
        registerAppToast((type, message, duration) => {
            if (type === 'success') toastSuccess(message, duration);
            else if (type === 'error') toastError(message, duration);
            else if (type === 'warning') toastError(message, duration);
            else toastSuccess(message, duration);
        });
        return () => registerAppToast(null);
    }, [toastSuccess, toastError]);

    useEffect(() => {
        applyDocumentColorScheme(theme, document.documentElement, document.body);
        void syncNativeWindowTheme(theme);
        notifyCanvasChromeChanged();
    }, [theme]);

    useEffect(() => {
        const base = import.meta.env.BASE_URL || './';
        const normalized = base.endsWith('/') ? base : `${base}/`;
        document.documentElement.style.setProperty('--app-doodle-cursor', `url('${normalized}doodle-cursor.svg') 16 16`);
    }, []);

    useEffect(() => {
        const timer = setTimeout(() => setCanvasFadedIn(true), 80);
        return () => clearTimeout(timer);
    }, [setCanvasFadedIn]);

    useEffect(() => {
        migrateOldSettings();
    }, []);

    useEffect(() => {
        try {
            localStorage.removeItem('qiaodoumayi_canvas_state_compact');
            localStorage.removeItem('qiaodoumayi_canvas_state_comprehensive');
            localStorage.removeItem('qiaodoumayi_right_toolbar_collapsed');
        } catch {}
    }, []);

    useEffect(() => {
        if (initializationRef.current) return;
        initializationRef.current = true;
        import('../utils/cleanupExpiredCanvasCaches').then(({ cleanupExpiredCanvasCaches }) => {
            cleanupExpiredCanvasCaches();
        }).catch(() => {});

        Promise.all([
            import('../utils/environment').then(({ initializeEnvironment }) => {
                return initializeEnvironment().catch(() => {
                    // 静默处理
                });
            })
        ]).then(() => {
            setTimeout(() => {
                import('../utils/memoryMonitor').then(({ memoryMonitor }) => {
                    memoryMonitor.start();
                    if (typeof window !== 'undefined') {
                        (window as any).memoryMonitor = memoryMonitor;
                    }
                }).catch(() => {
                    // 静默处理
                });
                import('../utils/idleMemoryCleanup').then(({ initIdleMemoryCleanup }) => {
                    initIdleMemoryCleanup();
                }).catch(() => {});
                import('../utils/canvasJsSuspend').then(({ initCanvasJsSuspend }) => {
                    initCanvasJsSuspend();
                }).catch(() => {});
            }, 5000);
        }).catch(() => {
            // 静默处理
        });

        setTimeout(() => {
            import('../utils/performanceOptimizationManager').then(({ initializePerformanceOptimization }) => {
                initializePerformanceOptimization();
            }).catch(() => {
                // 静默处理
            });

            import('../utils/finalOptimizationManager').then(({ initializeFinalOptimization }) => {
                initializeFinalOptimization();
            }).catch(() => {
                // 静默处理
            });
        }, 4000);
    }, []);

    useEffect(() => {
        const originalError = console.error;
        console.error = (...args: any[]) => {
            const message = args[0]?.toString() || '';
            if (
                message.includes('ERR_FILE_NOT_FOUND') ||
                message.includes('ERR_CONNECTION_REFUSED') ||
                (message.includes('blob:http') && message.includes('net::'))
            ) {
                return;
            }
            originalError.apply(console, args);
        };

        return () => {
            console.error = originalError;
        };
    }, []);

    useEffect(() => {
        const timer = setTimeout(() => {
            import('../services/geminiMarkerService').then(({ initGeminiMarkerService }) => {
                initGeminiMarkerService(apiConfigs, globalApiKey);
                console.log('[App] Gemini 标记分析服务已初始化');
            });
        }, 2000);
        return () => clearTimeout(timer);
    }, [apiConfigs, globalApiKey]);
}
