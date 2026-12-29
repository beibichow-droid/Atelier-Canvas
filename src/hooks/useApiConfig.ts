// API 配置 React Hook
// 提供响应式的 API 配置管理

import { useState, useEffect, useCallback } from 'react';
import { apiConfigManager } from '../config';
import type { ApiConfig, ApiType, ApiEndpoint } from '../config';
import { DEFAULT_API_CONFIGS_REVISION } from '../config/api.constants';

/**
 * 使用 API 配置的 Hook
 * 【性能优化】合并 6 个 useState 为单个状态对象，减少 setState 调用
 */
export function useApiConfig() {
    // 【性能优化】合并所有状态到单个对象，减少 setState 调用次数
    const [state, setState] = useState(() => ({
        configs: apiConfigManager.getConfigs(),
        globalApiKey: apiConfigManager.getGlobalApiKey(),
        globalBaseUrl: apiConfigManager.getGlobalBaseUrl(),
        activeEndpoint: apiConfigManager.getActiveEndpoint(),
        jimengSuperResUrl: apiConfigManager.getJimengSuperResUrl(),
        jimengSuperResApiKey: apiConfigManager.getJimengSuperResApiKey(),
    }));

    // 应用启动时合并默认配置，确保新增模型（如 MiniMax M2.5 Highspeed）能显示在模型接口配置和 Chat 选择器中
    useEffect(() => {
        apiConfigManager.syncWithDefaults();
    }, [DEFAULT_API_CONFIGS_REVISION]);

    // 订阅配置变更
    useEffect(() => {
        const unsubscribe = apiConfigManager.subscribe(() => {
            setState({
                configs: apiConfigManager.getConfigs(),
                globalApiKey: apiConfigManager.getGlobalApiKey(),
                globalBaseUrl: apiConfigManager.getGlobalBaseUrl(),
                activeEndpoint: apiConfigManager.getActiveEndpoint(),
                jimengSuperResUrl: apiConfigManager.getJimengSuperResUrl(),
                jimengSuperResApiKey: apiConfigManager.getJimengSuperResApiKey(),
            });
        });
        return unsubscribe;
    }, []);

    // 按类型获取配置
    const getConfigsByType = useCallback((type: ApiType) => {
        return state.configs.filter(c => c.type === type);
    }, [state.configs]);

    // 根据 ID 获取配置
    const getConfigById = useCallback((id: string) => {
        return state.configs.find(c => c.id === id);
    }, [state.configs]);

    // 获取有效的 API Key
    const getEffectiveApiKey = useCallback((configId: string) => {
        return apiConfigManager.getEffectiveApiKey(configId);
    }, []);

    // 更新单个配置
    const updateConfig = useCallback((id: string, updates: Partial<ApiConfig>) => {
        apiConfigManager.updateConfig(id, updates);
    }, []);

    // 批量更新配置
    const updateConfigs = useCallback((newConfigs: ApiConfig[]) => {
        apiConfigManager.updateConfigs(newConfigs);
    }, []);

    // 设置全局 API Key
    const setGlobalApiKey = useCallback((key: string) => {
        apiConfigManager.setGlobalApiKey(key);
    }, []);

    // 设置全局 BASE URL（仅顶部输入，不联动下方模型）
    const setGlobalBaseUrl = useCallback((url: string) => {
        apiConfigManager.setGlobalBaseUrl(url);
    }, []);

    // 顶部 GLOBAL BASE URL 下拉点选：批量同步第三方模型
    const applyGlobalBaseUrlFromPicker = useCallback((url: string) => {
        apiConfigManager.applyGlobalBaseUrlFromPicker(url);
    }, []);

    // 切换 API 端点
    const switchEndpoint = useCallback((endpointId: string) => {
        apiConfigManager.switchEndpoint(endpointId);
    }, []);

    // 即梦智能超清工具：独立官方接口（不与其他模型共用）
    const setJimengSuperResUrl = useCallback((url: string) => {
        apiConfigManager.setJimengSuperResUrl(url);
    }, []);
    const setJimengSuperResApiKey = useCallback((key: string) => {
        apiConfigManager.setJimengSuperResApiKey(key);
    }, []);

    // 添加自定义配置
    const addCustomConfig = useCallback((config: Omit<ApiConfig, 'isCustom'>) => {
        apiConfigManager.addCustomConfig(config);
    }, []);

    // 删除自定义配置
    const removeCustomConfig = useCallback((id: string) => {
        apiConfigManager.removeCustomConfig(id);
    }, []);

    // 重置为默认配置
    const resetToDefaults = useCallback(() => {
        apiConfigManager.resetToDefaults();
    }, []);

    // 与默认配置合并（仅补充缺失的默认模型，保留已有 key/url）
    const syncWithDefaults = useCallback(() => {
        apiConfigManager.syncWithDefaults();
    }, []);

    // 获取所有端点
    const getEndpoints = useCallback((): ApiEndpoint[] => {
        return apiConfigManager.getEndpoints();
    }, []);

    return {
        // 状态
        configs: state.configs,
        globalApiKey: state.globalApiKey,
        globalBaseUrl: state.globalBaseUrl,
        activeEndpoint: state.activeEndpoint,
        jimengSuperResUrl: state.jimengSuperResUrl,
        jimengSuperResApiKey: state.jimengSuperResApiKey,

        // 获取方法
        getConfigsByType,
        getConfigById,
        getEffectiveApiKey,
        getEndpoints,

        // 更新方法
        updateConfig,
        updateConfigs,
        setGlobalApiKey,
        setGlobalBaseUrl,
        applyGlobalBaseUrlFromPicker,
        switchEndpoint,
        setJimengSuperResUrl,
        setJimengSuperResApiKey,
        addCustomConfig,
        removeCustomConfig,
        resetToDefaults,
        syncWithDefaults,
    };
}
