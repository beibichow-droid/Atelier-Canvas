import { RoundedSelect } from '../UI/RoundedSelect';
import React, { useState, useEffect } from 'react';
import { Settings, ChevronDown, ChevronUp } from 'lucide-react';
import type { ApiConfig } from '../../config/api.types';
import { useLocalStorage } from '../../hooks/useLocalStorage';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


interface GlobalDefaultsPanelProps {
    apiConfigs: ApiConfig[];
    isDark: boolean;
    isChatOpen?: boolean; // 新增：chat 是否打开
}

export const GlobalDefaultsPanel: React.FC<GlobalDefaultsPanelProps> = ({
    apiConfigs,
    isDark,
    isChatOpen = false, // 默认为 false
}) => {
    useUiLanguage();
    const [isExpanded, setIsExpanded] = useState(false);
    
    // 【新增】当 chat 打开时，自动关闭全局设置面板
    useEffect(() => {
        if (isChatOpen && isExpanded) {
            setIsExpanded(false);
        }
    }, [isChatOpen]);
    
    // 改为按模型存储参数：modelSettings[modelId] = { resolution, ratio }
    const [modelSettings, setModelSettings] = useLocalStorage<Record<string, { resolution: string; ratio: string }>>('modelSettings', {});
    
    // 当前选中的模型
    const [selectedImageModel, setSelectedImageModel] = useLocalStorage('selectedImageModel', 'qwen-image-edit');
    const [selectedVideoModel, setSelectedVideoModel] = useLocalStorage('selectedVideoModel', 'sora-2');
    
    const imageModels = apiConfigs.filter(m => m.type === 'Image');
    
    const videoModels = apiConfigs.filter(m => m.type === 'Video');
    
    // 获取当前选中图片模型的分辨率选项
    const getImageResolutionOptions = (modelId: string): string[] => {
        const model = imageModels.find(m => m.id === modelId);
        // 如果模型配置中有 resolutions，使用它；否则使用默认值
        if (model?.resolutions && model.resolutions.length > 0) {
            return model.resolutions;
        }
        // 默认图片分辨率选项
        return ['512', '1K', '2K', '4K'];
    };
    
    // 获取当前选中视频模型的分辨率选项
    const getVideoResolutionOptions = (modelId: string): string[] => {
        const model = videoModels.find(m => m.id === modelId);
        // 如果模型配置中有 resolutions，使用它；否则使用默认值
        if (model?.resolutions && model.resolutions.length > 0) {
            return model.resolutions;
        }
        // 默认视频分辨率选项
        return ['720P', '1080P', '2K', '4K'];
    };
    
    // 当前图片模型的分辨率选项
    const currentImageResolutionOptions = getImageResolutionOptions(selectedImageModel);
    // 当前视频模型的分辨率选项
    const currentVideoResolutionOptions = getVideoResolutionOptions(selectedVideoModel);
    
    // 当前图片模型的设置 - 直接在 useMemo 中计算
    const currentImageSettings = React.useMemo(() => {
        if (modelSettings[selectedImageModel]) {
            return modelSettings[selectedImageModel];
        }
        // 返回默认值 - 使用该模型支持的第一个分辨率
        const resOptions = getImageResolutionOptions(selectedImageModel);
        const defaultSettings = { 
            resolution: resOptions[0] || '1K', 
            ratio: '1:1' 
        };
        return defaultSettings;
    }, [selectedImageModel, modelSettings]);
    
    // 当前视频模型的设置 - 直接在 useMemo 中计算
    const currentVideoSettings = React.useMemo(() => {
        if (modelSettings[selectedVideoModel]) {
            return modelSettings[selectedVideoModel];
        }
        // 返回默认值 - 使用该模型支持的第一个分辨率
        const resOptions = getVideoResolutionOptions(selectedVideoModel);
        const defaultSettings = { 
            resolution: resOptions[0] || '1080P', 
            ratio: '16:9' 
        };
        return defaultSettings;
    }, [selectedVideoModel, modelSettings]);
    
    // 更新某个模型的设置
    const updateModelSettings = (modelId: string, settings: { resolution: string; ratio: string }) => {
        setModelSettings({
            ...modelSettings,
            [modelId]: settings
        });
        
        // 触发自定义事件，通知所有节点更新
        window.dispatchEvent(new CustomEvent('modelSettingsUpdated', {
            detail: { modelId, settings }
        }));
    };
    
    // 当模型列表变化时，检查当前选中的模型是否还在列表中
    useEffect(() => {
        // 检查图片模型
        if (imageModels.length > 0 && !imageModels.find(m => m.id === selectedImageModel)) {
            setSelectedImageModel(imageModels[0].id);
        }
        
        // 检查视频模型
        if (videoModels.length > 0 && !videoModels.find(m => m.id === selectedVideoModel)) {
            setSelectedVideoModel(videoModels[0].id);
        }
    }, [imageModels.length, videoModels.length]);
    
    // 图片比例选项
    const imageRatios = ['1:1', '16:9', '9:16', '4:3', '3:4'];
    // 视频比例选项
    const videoRatios = ['16:9', '9:16', '1:1', '4:3', '3:4'];
    
    return (
        <div className={`fixed bottom-4 right-4 rounded-lg shadow-2xl border transition-all ${
            isDark ? 'bg-[#18181b] border-zinc-700' : 'bg-white border-zinc-200'
        } ${isExpanded ? 'w-80' : 'w-12'} ${
            isChatOpen ? 'z-20' : 'z-50'
        }`}>
            {/* 标题栏 */}
            <div 
                className={`flex items-center ${isExpanded ? 'justify-between' : 'justify-center'} p-3 cursor-pointer ${
                    isDark ? 'hover:bg-zinc-800/50' : 'hover:bg-zinc-50'
                }`}
                onClick={() => setIsExpanded(!isExpanded)}
            >
                <div className="flex items-center gap-2">
                    <Settings className={`w-4 h-4 ${isDark ? 'text-zinc-400' : 'text-zinc-600'}`} />
                    {isExpanded && (
                        <span className={`text-sm font-medium ${isDark ? 'text-zinc-300' : 'text-zinc-700'}`}>
                            {tUi("全局默认设置")}</span>
                    )}
                </div>
                {isExpanded && (
                    <button className={`p-1 rounded ${isDark ? 'hover:bg-zinc-700' : 'hover:bg-zinc-200'}`}>
                        {isExpanded ? (
                            <ChevronDown className="w-4 h-4" />
                        ) : (
                            <ChevronUp className="w-4 h-4" />
                        )}
                    </button>
                )}
            </div>
            
            {/* 设置内容 */}
            {isExpanded && (
                <div className={`p-4 pt-0 space-y-4 border-t ${isDark ? 'border-zinc-700' : 'border-zinc-200'}`}>
                    {/* 图片默认设置 */}
                    <div className="space-y-2">
                        <h3 className={`text-xs font-semibold ${isDark ? 'text-zinc-400' : 'text-zinc-600'}`}>
                            {tUi("图片生成默认值")}</h3>
                        
                        {/* 模型选择 */}
                        <div>
                            <label className={`text-[10px] ${isDark ? 'text-zinc-500' : 'text-zinc-600'}`}>
                                {tUi("模型")}</label>
                            <RoundedSelect isDark={isDark}
                                value={selectedImageModel}
                                onValueChange={(selectedValue) => {
                                    const newModelId = selectedValue;
                                    setSelectedImageModel(newModelId);
                                    
                                    // 模型切换时，触发事件通知节点更新
                                    // 获取新模型的设置（如果有保存的设置则使用，否则使用默认值）
                                    const newModelSettings = modelSettings[newModelId] || {
                                        resolution: getImageResolutionOptions(newModelId)[0] || '1K',
                                        ratio: '1:1'
                                    };
                                    
                                    window.dispatchEvent(new CustomEvent('modelSettingsUpdated', {
                                        detail: { modelId: newModelId, settings: newModelSettings }
                                    }));
                                }}
                                className={`w-full mt-1 px-2 py-1.5 text-xs rounded border ${
                                    isDark
                                        ? 'bg-zinc-800 border-zinc-700 text-zinc-300'
                                        : 'bg-white border-zinc-300 text-zinc-700'
                                }`}
                            >
                                {imageModels.map(model => (
                                    <option key={model.id} value={model.id}>
                                        {model.modelName}
                                    </option>
                                ))}
                            </RoundedSelect>
                        </div>
                        
                        {/* 分辨率选择 */}
                        <div>
                            <label className={`text-[10px] ${isDark ? 'text-zinc-500' : 'text-zinc-600'}`}>
                                {tUi("分辨率")}</label>
                            <RoundedSelect isDark={isDark}
                                value={currentImageSettings.resolution}
                                onValueChange={(selectedValue) => {
                                    updateModelSettings(selectedImageModel, {
                                        ...currentImageSettings,
                                        resolution: selectedValue
                                    });
                                }}
                                className={`w-full mt-1 px-2 py-1.5 text-xs rounded border ${
                                    isDark
                                        ? 'bg-zinc-800 border-zinc-700 text-zinc-300'
                                        : 'bg-white border-zinc-300 text-zinc-700'
                                }`}
                            >
                                {currentImageResolutionOptions.map(res => (
                                    <option key={res} value={res}>
                                        {res}
                                    </option>
                                ))}
                            </RoundedSelect>
                        </div>
                        
                        {/* 比例选择 */}
                        <div>
                            <label className={`text-[10px] ${isDark ? 'text-zinc-500' : 'text-zinc-600'}`}>
                                {tUi("比例")}</label>
                            <RoundedSelect isDark={isDark}
                                value={currentImageSettings.ratio}
                                onValueChange={(selectedValue) => {
                                    updateModelSettings(selectedImageModel, {
                                        ...currentImageSettings,
                                        ratio: selectedValue
                                    });
                                }}
                                className={`w-full mt-1 px-2 py-1.5 text-xs rounded border ${
                                    isDark
                                        ? 'bg-zinc-800 border-zinc-700 text-zinc-300'
                                        : 'bg-white border-zinc-300 text-zinc-700'
                                }`}
                            >
                                {imageRatios.map(ratio => (
                                    <option key={ratio} value={ratio}>
                                        {ratio}
                                    </option>
                                ))}
                            </RoundedSelect>
                        </div>
                    </div>
                    
                    {/* 视频默认设置 */}
                    <div className="space-y-2">
                        <h3 className={`text-xs font-semibold ${isDark ? 'text-zinc-400' : 'text-zinc-600'}`}>
                            {tUi("视频生成默认值")}</h3>
                        
                        {/* 模型选择 */}
                        <div>
                            <label className={`text-[10px] ${isDark ? 'text-zinc-500' : 'text-zinc-600'}`}>
                                {tUi("模型")}</label>
                            <RoundedSelect isDark={isDark}
                                value={selectedVideoModel}
                                onValueChange={(selectedValue) => {
                                    const newModelId = selectedValue;
                                    setSelectedVideoModel(newModelId);
                                    
                                    // 模型切换时，触发事件通知节点更新
                                    // 获取新模型的设置（如果有保存的设置则使用，否则使用默认值）
                                    const newModelSettings = modelSettings[newModelId] || {
                                        resolution: getVideoResolutionOptions(newModelId)[0] || '1080P',
                                        ratio: '16:9'
                                    };
                                    
                                    window.dispatchEvent(new CustomEvent('modelSettingsUpdated', {
                                        detail: { modelId: newModelId, settings: newModelSettings }
                                    }));
                                }}
                                className={`w-full mt-1 px-2 py-1.5 text-xs rounded border ${
                                    isDark
                                        ? 'bg-zinc-800 border-zinc-700 text-zinc-300'
                                        : 'bg-white border-zinc-300 text-zinc-700'
                                }`}
                            >
                                {videoModels.map(model => (
                                    <option key={model.id} value={model.id}>
                                        {model.modelName}
                                    </option>
                                ))}
                            </RoundedSelect>
                        </div>
                        
                        {/* 分辨率选择 */}
                        <div>
                            <label className={`text-[10px] ${isDark ? 'text-zinc-500' : 'text-zinc-600'}`}>
                                {tUi("分辨率")}</label>
                            <RoundedSelect isDark={isDark}
                                value={currentVideoSettings.resolution}
                                onValueChange={(selectedValue) => {
                                    updateModelSettings(selectedVideoModel, {
                                        ...currentVideoSettings,
                                        resolution: selectedValue
                                    });
                                }}
                                className={`w-full mt-1 px-2 py-1.5 text-xs rounded border ${
                                    isDark
                                        ? 'bg-zinc-800 border-zinc-700 text-zinc-300'
                                        : 'bg-white border-zinc-300 text-zinc-700'
                                }`}
                            >
                                {currentVideoResolutionOptions.map(res => (
                                    <option key={res} value={res}>
                                        {res}
                                    </option>
                                ))}
                            </RoundedSelect>
                        </div>
                        
                        {/* 比例选择 */}
                        <div>
                            <label className={`text-[10px] ${isDark ? 'text-zinc-500' : 'text-zinc-600'}`}>
                                {tUi("比例")}</label>
                            <RoundedSelect isDark={isDark}
                                value={currentVideoSettings.ratio}
                                onValueChange={(selectedValue) => {
                                    updateModelSettings(selectedVideoModel, {
                                        ...currentVideoSettings,
                                        ratio: selectedValue
                                    });
                                }}
                                className={`w-full mt-1 px-2 py-1.5 text-xs rounded border ${
                                    isDark
                                        ? 'bg-zinc-800 border-zinc-700 text-zinc-300'
                                        : 'bg-white border-zinc-300 text-zinc-700'
                                }`}
                            >
                                {videoRatios.map(ratio => (
                                    <option key={ratio} value={ratio}>
                                        {ratio}
                                    </option>
                                ))}
                            </RoundedSelect>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};
