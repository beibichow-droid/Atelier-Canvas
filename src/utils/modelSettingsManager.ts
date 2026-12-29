/**
 * 模型设置管理器
 * 负责管理每个模型独立的参数配置
 */

import { DEFAULT_API_CONFIGS } from '../config/api.constants';
import { getCustomModelConfig } from '../config/customModelTemplates';

export interface ModelSettings {
    resolution: string;
    ratio: string;
}

export interface ModelSettingsStore {
    [modelId: string]: ModelSettings;
}

/**
 * 获取模型的默认分辨率
 */
function getDefaultResolution(modelId: string, type: 'Image' | 'Video'): string {
    // 从配置中查找模型
    const modelConfig = getCustomModelConfig(modelId) || DEFAULT_API_CONFIGS.find(c => c.id === modelId);
    
    if (modelConfig?.resolutions && modelConfig.resolutions.length > 0) {
        // 使用模型配置中的第一个分辨率作为默认值
        return modelConfig.resolutions[0];
    }
    
    // 如果没有配置，使用类型默认值
    return type === 'Image' ? '1K' : '1080P';
}

/**
 * 获取指定模型的设置
 */
export function getModelSettings(modelId: string, type: 'Image' | 'Video'): ModelSettings & { model: string } {
    const custom = getCustomModelConfig(modelId);
    const defaultRatio = custom?.customProtocol && custom.ratios?.length ? custom.ratios[0] : type === 'Image' ? '1:1' : '16:9';
    try {
        const modelSettingsStr = localStorage.getItem('modelSettings');
        
        if (modelSettingsStr) {
            const modelSettings: ModelSettingsStore = JSON.parse(modelSettingsStr);
            
            if (modelSettings[modelId]) {
                return {
                    model: modelId,
                    ...modelSettings[modelId],
                    ...(custom?.customProtocol ? {
                        ratio: custom.ratios?.length && !custom.ratios.includes(modelSettings[modelId].ratio) ? defaultRatio : modelSettings[modelId].ratio,
                        resolution: custom.resolutions?.length && !custom.resolutions.includes(modelSettings[modelId].resolution) ? custom.resolutions[0] : modelSettings[modelId].resolution,
                    } : {}),
                };
            }
        }
        
        // 返回默认值 - 使用模型配置中的分辨率
        const defaultResolution = getDefaultResolution(modelId, type);
        return { model: modelId, resolution: defaultResolution, ratio: defaultRatio };
    } catch (e) {
        console.error('[ModelSettings] Failed to get model settings:', e);
        // 返回默认值
        const defaultResolution = getDefaultResolution(modelId, type);
        return { model: modelId, resolution: defaultResolution, ratio: defaultRatio };
    }
}

/**
 * 获取当前选中的模型及其设置
 */
export function getCurrentModelSettings(type: 'Image' | 'Video'): (ModelSettings & { model: string }) | null {
    try {
        const storageKey = type === 'Image' ? 'selectedImageModel' : 'selectedVideoModel';
        const selectedModelStr = localStorage.getItem(storageKey);
        
        if (!selectedModelStr) {
            return null;
        }
        
        const modelId = JSON.parse(selectedModelStr);
        return getModelSettings(modelId, type);
    } catch (e) {
        console.error('[ModelSettings] Failed to get current model settings:', e);
        return null;
    }
}

/**
 * 数据迁移：从旧的全局设置迁移到新的按模型设置
 * 只在第一次运行时执行
 */
export function migrateOldSettings(): void {
    try {
        // 检查是否已经迁移过
        const migrated = localStorage.getItem('modelSettingsMigrated');
        if (migrated === 'true') {
            return;
        }
        
        console.log('[ModelSettings] Starting migration from old settings...');
        
        const modelSettings: ModelSettingsStore = {};
        
        // 迁移图片设置
        const imageDefaultsStr = localStorage.getItem('globalImageDefaults');
        if (imageDefaultsStr) {
            try {
                const imageDefaults = JSON.parse(imageDefaultsStr);
                if (imageDefaults.model) {
                    modelSettings[imageDefaults.model] = {
                        resolution: imageDefaults.resolution || '1K',
                        ratio: imageDefaults.ratio || '1:1'
                    };
                    
                    // 设置选中的模型
                    localStorage.setItem('selectedImageModel', JSON.stringify(imageDefaults.model));
                    console.log('[ModelSettings] Migrated image settings for model:', imageDefaults.model);
                }
            } catch (e) {
                console.error('[ModelSettings] Failed to migrate image settings:', e);
            }
        }
        
        // 迁移视频设置
        const videoDefaultsStr = localStorage.getItem('globalVideoDefaults');
        if (videoDefaultsStr) {
            try {
                const videoDefaults = JSON.parse(videoDefaultsStr);
                if (videoDefaults.model) {
                    modelSettings[videoDefaults.model] = {
                        resolution: videoDefaults.resolution || '1080P',
                        ratio: videoDefaults.ratio || '16:9'
                    };
                    
                    // 设置选中的模型
                    localStorage.setItem('selectedVideoModel', JSON.stringify(videoDefaults.model));
                    console.log('[ModelSettings] Migrated video settings for model:', videoDefaults.model);
                }
            } catch (e) {
                console.error('[ModelSettings] Failed to migrate video settings:', e);
            }
        }
        
        // 保存迁移后的设置
        if (Object.keys(modelSettings).length > 0) {
            localStorage.setItem('modelSettings', JSON.stringify(modelSettings));
            console.log('[ModelSettings] Migration completed. Settings:', modelSettings);
        }
        
        // 标记已迁移
        localStorage.setItem('modelSettingsMigrated', 'true');
    } catch (e) {
        console.error('[ModelSettings] Migration failed:', e);
    }
}
