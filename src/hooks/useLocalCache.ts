/**
 * useLocalCache - 本地缓存服务器 Hook
 * 从 App.tsx 抽取的本地缓存服务器检测逻辑
 * 优化：指数退避策略，防止内存泄漏
 */

import { useState, useEffect, useRef } from 'react';
import { LOCAL_CACHE_CONFIG } from '../config';
import type { LocalServerConfig } from '../types';
import { createLogger } from '../utils/logger';
import { isTauriEnvironment } from '../utils/tauriProxy';

const logger = createLogger('LocalCache');

function shouldSkipLocalCacheServerProbe(): boolean {
    if (typeof window === 'undefined') return false;
    const w = window as unknown as {
        __LINGO_ELECTRON_NATIVE_SHELL__?: unknown;
        __LINGO_SIDECAR__?: unknown;
    };
    return Boolean(
        w.__LINGO_ELECTRON_NATIVE_SHELL__ ||
            w.__LINGO_SIDECAR__ ||
            /\bElectron\b/i.test(navigator.userAgent) ||
            isTauriEnvironment()
    );
}

// 指数退避配置
const BACKOFF_CONFIG = {
    INITIAL_DELAY: 1000,      // 首次失败等待 1s
    MAX_DELAY: 30000,         // 最大等待 30s
    MULTIPLIER: 2,            // 每次失败延迟翻倍
    MAX_FAILURES: 5,          // 最大失败次数后使用最大延迟
};

export const useLocalCache = () => {
    const [localCacheServerConnected, setLocalCacheServerConnected] = useState(false);
    const [localServerConfig, setLocalServerConfig] = useState<LocalServerConfig>({
        imageSavePath: '',
        videoSavePath: '',
        convertPngToJpg: true,
        pilAvailable: false,
        jpgQuality: 95
    });
    const [localCacheSettingsOpen, setLocalCacheSettingsOpen] = useState(false);
    
    // 失败计数和退避策略
    const failureCountRef = useRef(0);
    const timeoutIdRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const lastLoggedStateRef = useRef<boolean | null>(null);

    // 检查本地缓存服务器
    useEffect(() => {
        if (shouldSkipLocalCacheServerProbe()) {
            return;
        }

        let isMounted = true;
        
        const checkLocalCacheServer = async () => {
            if (!isMounted) return;
            
            try {
                const controller = new AbortController();
                const timeoutId = setTimeout(() => controller.abort(), 2000); // 2秒超时
                
                const res = await fetch(`${LOCAL_CACHE_CONFIG.SERVER_URL}/ping`, { 
                    method: 'GET',
                    signal: controller.signal
                });
                clearTimeout(timeoutId);
                
                if (res.ok && isMounted) {
                    const data = await res.json();
                    setLocalCacheServerConnected(true);
                    setLocalServerConfig(prev => ({
                        ...prev,
                        imageSavePath: data.image_save_path || '',
                        videoSavePath: data.video_save_path || '',
                        convertPngToJpg: data.convert_png_to_jpg !== false,
                        pilAvailable: data.pil_available || false
                    }));
                    
                    // 重置失败计数
                    failureCountRef.current = 0;
                    
                    // 只在状态改变时记录日志
                    if (lastLoggedStateRef.current !== true) {
                        logger.info('本地缓存服务器已连接');
                        lastLoggedStateRef.current = true;
                    }
                    
                    // 连接成功后使用正常间隔
                    scheduleNextCheck(LOCAL_CACHE_CONFIG.PING_INTERVAL);
                } else {
                    handleDisconnect();
                }
            } catch (error) {
                // 静默失败：不输出错误对象，防止内存堆积
                // 只在状态改变时记录简单信息
                if (isMounted) {
                    handleDisconnect();
                }
            }
        };
        
        const handleDisconnect = () => {
            if (!isMounted) return;
            
            setLocalCacheServerConnected(false);
            // 失败计数封顶到 MAX_FAILURES：之后退避直接按最大延迟轮询，不再无限增长
            failureCountRef.current = Math.min(
                failureCountRef.current + 1,
                BACKOFF_CONFIG.MAX_FAILURES,
            );
            
            // 只在状态改变时记录日志
            if (lastLoggedStateRef.current !== false) {
                logger.info('本地缓存服务器未连接');
                lastLoggedStateRef.current = false;
            }
            
            // 指数退避：计算下次检查延迟
            const backoffDelay = Math.min(
                BACKOFF_CONFIG.INITIAL_DELAY * Math.pow(BACKOFF_CONFIG.MULTIPLIER, failureCountRef.current - 1),
                BACKOFF_CONFIG.MAX_DELAY
            );
            
            scheduleNextCheck(backoffDelay);
        };
        
        const scheduleNextCheck = (delay: number) => {
            if (!isMounted) return;
            
            // 清除旧的定时器
            if (timeoutIdRef.current) {
                clearTimeout(timeoutIdRef.current);
            }
            
            // 设置新的定时器
            timeoutIdRef.current = setTimeout(() => {
                if (isMounted) {
                    checkLocalCacheServer();
                }
            }, delay);
        };
        
        // 【内存优化】首次检查延迟 3 秒，避免启动时立即发起网络请求
        scheduleNextCheck(3000);
        
        return () => {
            isMounted = false;
            if (timeoutIdRef.current) {
                clearTimeout(timeoutIdRef.current);
                timeoutIdRef.current = null;
            }
        };
    }, []);

    return {
        localCacheServerConnected,
        setLocalCacheServerConnected,
        localServerConfig,
        setLocalServerConfig,
        localCacheSettingsOpen,
        setLocalCacheSettingsOpen,
    };
};
