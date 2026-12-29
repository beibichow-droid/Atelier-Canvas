/**
 * DirectorNode - 导演模式节点
 * 用于设置专业的摄像机运镜指令，自动合成AI提示词
 */

import React, { useState, useCallback, useMemo } from 'react';
import type { LucideIcon } from 'lucide-react';
import { 
    Clapperboard, Camera, Focus, Move, ChevronDown, ChevronUp, X,
    ArrowUp, ArrowDown, ArrowLeft, ArrowRight, ArrowLeftRight,
    MoveHorizontal, RotateCw, ZoomIn, ChevronsUp, ChevronsDown,
    TrendingUp, TrendingDown, TriangleAlert, Eye, UserCheck,
    Navigation, Lock, Activity, RefreshCcw, Clock, Timer,
    Plane, Hand, Maximize, ArrowUpFromLine, Box, Cable, Sparkles
} from 'lucide-react';
import type { CanvasNode } from '../../types';
import {
    CAMERA_MOVEMENTS, MOVEMENT_DIRECTIONS, CAMERA_ANGLES, FOLLOW_MODES,
    SIGNATURE_STYLES, DEVICE_SIMULATIONS, CAMERA_MODELS, LENS_TYPES, FOCAL_LENGTHS,
    MOVEMENT_CONTROL_GROUPS, buildDirectorPrompt, buildDirectorLabel,
    isDirectorSettingsEmpty, DEFAULT_DIRECTOR_SETTINGS,
    type DirectorSettings, type CameraMovementKey, type MovementDirectionKey,
    type CameraAngleKey, type FollowModeKey, type SignatureStyleKey,
    type DeviceSimulationKey, type CameraModelKey, type LensTypeKey, type FocalLengthKey
} from '../../config/directorPromptMapping';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


// 图标映射
const ICON_MAP: Record<string, LucideIcon> = {
    ArrowUp, ArrowDown, ArrowLeft, ArrowRight, ArrowLeftRight,
    MoveHorizontal, RotateCw, ZoomIn, ChevronsUp, ChevronsDown,
    TrendingUp, TrendingDown, TriangleAlert, Eye, UserCheck,
    Navigation, Lock, Activity, RefreshCcw, Clock, Timer,
    Plane, Hand, Maximize, ArrowUpFromLine, Box, Cable,
    Focus
};

interface DirectorNodeProps {
    node: CanvasNode;
    isDark: boolean;
    updateNode: (id: string, updates: Partial<CanvasNode>) => void;
    viewZoom?: number;
}

// 运镜按钮组件
const MovementButton: React.FC<{
    item: { label: string; labelEn: string; icon: string; prompt: string };
    itemKey: string;
    isActive: boolean;
    onClick: () => void;
    isDark: boolean;
}> = ({ item, isActive, onClick, isDark }) => {
    useUiLanguage();
    const IconComponent = ICON_MAP[item.icon] || Move;
    
    return (
        <button
            onClick={onClick}
            className={`relative flex flex-col items-center justify-center gap-0.5 p-1.5 rounded-lg transition-all ${
                isActive
                    ? 'bg-blue-600 text-white shadow-lg shadow-blue-500/30'
                    : isDark
                        ? 'bg-zinc-800 hover:bg-zinc-700 text-zinc-300'
                        : 'bg-zinc-100 hover:bg-zinc-200 text-zinc-700'
            }`}
            title={`${item.label} (${item.labelEn})`}
        >
            {/* 呼吸灯效果 */}
            {isActive && (
                <div className="absolute inset-0 rounded-lg bg-blue-500 animate-pulse opacity-30" />
            )}
            <IconComponent size={16} className="relative z-10" />
            <span className="text-[9px] font-medium relative z-10 whitespace-nowrap">{tUi(item.label)}</span>
        </button>
    );
};

// 相机/镜头卡片组件
const CinemaCard: React.FC<{
    item: { label: string; labelEn: string; prompt: string; image?: string };
    isActive: boolean;
    onClick: () => void;
    isDark: boolean;
}> = ({ item, isActive, onClick, isDark }) => {
    useUiLanguage();
    return (
        <button
            onClick={onClick}
            className={`flex flex-col items-center gap-1 p-2 rounded-lg transition-all min-w-[70px] ${
                isActive
                    ? 'bg-blue-600 text-white ring-2 ring-blue-400 ring-offset-1 ring-offset-transparent'
                    : isDark
                        ? 'bg-zinc-800 hover:bg-zinc-700 text-zinc-300'
                        : 'bg-zinc-100 hover:bg-zinc-200 text-zinc-700'
            }`}
        >
            {/* 图片占位符 */}
            <div className={`w-12 h-8 rounded flex items-center justify-center text-lg ${
                isActive ? 'bg-blue-500' : isDark ? 'bg-zinc-700' : 'bg-zinc-200'
            }`}>
                <Camera size={16} />
            </div>
            <span className="text-[10px] font-medium whitespace-nowrap">{tUi(item.label)}</span>
        </button>
    );
};

// 焦段选择器组件
const FocalLengthSelector: React.FC<{
    selected: FocalLengthKey | null;
    onSelect: (key: FocalLengthKey | null) => void;
    isDark: boolean;
}> = ({ selected, onSelect, isDark }) => {
    useUiLanguage();
    const items = Object.entries(FOCAL_LENGTHS) as [FocalLengthKey, typeof FOCAL_LENGTHS[FocalLengthKey]][];
    
    return (
        <div className="flex gap-1 overflow-x-auto pb-1 scrollbar-thin">
            {items.map(([key, item]) => (
                <button
                    key={key}
                    onClick={() => onSelect(selected === key ? null : key)}
                    className={`px-2 py-1 rounded text-[10px] font-medium whitespace-nowrap transition-all ${
                        selected === key
                            ? 'bg-blue-600 text-white'
                            : isDark
                                ? 'bg-zinc-800 hover:bg-zinc-700 text-zinc-300'
                                : 'bg-zinc-100 hover:bg-zinc-200 text-zinc-700'
                    }`}
                >
                    {item.labelEn}
                </button>
            ))}
        </div>
    );
};

// 导演面板组件
const DirectorPanel: React.FC<{
    settings: DirectorSettings;
    onSettingsChange: (settings: DirectorSettings) => void;
    isDark: boolean;
    onClose: () => void;
}> = ({ settings, onSettingsChange, isDark, onClose }) => {
    useUiLanguage();
    const [activeTab, setActiveTab] = useState<'cinema' | 'movement'>('movement');
    
    // 切换运镜选项（可叠加）
    const toggleMovement = useCallback(<K extends keyof DirectorSettings>(
        field: K,
        key: DirectorSettings[K] extends (infer T)[] ? T : never
    ) => {
        const current = settings[field] as string[];
        const newValue = current.includes(key as string)
            ? current.filter(k => k !== key)
            : [...current, key as string];
        onSettingsChange({ ...settings, [field]: newValue });
    }, [settings, onSettingsChange]);
    
    // 设置单选项（相机/镜头/焦段）
    const setSingleOption = useCallback(<K extends keyof DirectorSettings>(
        field: K,
        value: DirectorSettings[K]
    ) => {
        const newValue = settings[field] === value ? null : value;
        onSettingsChange({ ...settings, [field]: newValue });
    }, [settings, onSettingsChange]);

    // 清空所有设置
    const clearAll = useCallback(() => {
        onSettingsChange(DEFAULT_DIRECTOR_SETTINGS);
    }, [onSettingsChange]);

    return (
        <div 
            className={`absolute top-full left-0 mt-2 w-[400px] rounded-2xl shadow-2xl border z-50 overflow-hidden ${
                isDark 
                    ? 'bg-[#1f1f1f]/95 border-zinc-700 '
                    : 'bg-white/95 border-zinc-200'
            }`}
            onMouseDown={e => e.stopPropagation()}
            onClick={e => e.stopPropagation()}
        >
            {/* 标题栏 */}
            <div className={`flex items-center justify-between px-3 py-2 border-b ${
                isDark ? 'border-zinc-800' : 'border-zinc-100'
            }`}>
                <div className="flex items-center gap-2">
                    <Clapperboard size={16} className="text-blue-500" />
                    <span className={`text-sm font-semibold ${isDark ? 'text-white' : 'text-zinc-800'}`}>
                        {tUi("导演模式")}</span>
                </div>
                <div className="flex items-center gap-2">
                    <button
                        onClick={clearAll}
                        className={`text-[10px] px-2 py-0.5 rounded ${
                            isDark ? 'text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800' : 'text-zinc-500 hover:text-zinc-700 hover:bg-zinc-100'
                        }`}
                    >
                        {tUi("清空")}</button>
                    <button
                        onClick={onClose}
                        className={`p-1 rounded ${isDark ? 'hover:bg-zinc-800' : 'hover:bg-zinc-100'}`}
                    >
                        <X size={14} className={isDark ? 'text-zinc-400' : 'text-zinc-500'} />
                    </button>
                </div>
            </div>
            
            {/* Tab 切换 */}
            <div className={`flex border-b ${isDark ? 'border-zinc-800' : 'border-zinc-100'}`}>
                <button
                    onClick={() => setActiveTab('movement')}
                    className={`flex-1 py-2 text-xs font-medium transition-colors ${
                        activeTab === 'movement'
                            ? 'text-blue-500 border-b-2 border-blue-500'
                            : isDark ? 'text-zinc-400 hover:text-zinc-200' : 'text-zinc-500 hover:text-zinc-700'
                    }`}
                >
                    <Move size={12} className="inline mr-1" />
                    {tUi("运镜系统")}</button>
                <button
                    onClick={() => setActiveTab('cinema')}
                    className={`flex-1 py-2 text-xs font-medium transition-colors ${
                        activeTab === 'cinema'
                            ? 'text-blue-500 border-b-2 border-blue-500'
                            : isDark ? 'text-zinc-400 hover:text-zinc-200' : 'text-zinc-500 hover:text-zinc-700'
                    }`}
                >
                    <Camera size={12} className="inline mr-1" />
                    {tUi("专业摄像机")}</button>
            </div>

            {/* 内容区域 */}
            <div className="p-3 max-h-[400px] overflow-y-auto scrollbar-thin">
                {activeTab === 'movement' ? (
                    <div className="space-y-3">
                        {/* 第一排：机位运动 */}
                        <div>
                            <div className={`text-[10px] font-medium mb-1.5 ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
                                {tUi("机位运动")}</div>
                            <div className="grid grid-cols-6 gap-1.5">
                                {(Object.entries(CAMERA_MOVEMENTS) as [CameraMovementKey, typeof CAMERA_MOVEMENTS[CameraMovementKey]][]).map(([key, item]) => (
                                    <MovementButton
                                        key={key}
                                        item={item}
                                        itemKey={key}
                                        isActive={settings.movements.includes(key)}
                                        onClick={() => toggleMovement('movements', key)}
                                        isDark={isDark}
                                    />
                                ))}
                            </div>
                        </div>

                        {/* 第二排：运动方向 */}
                        <div>
                            <div className={`text-[10px] font-medium mb-1.5 ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
                                {tUi("运动方向")}</div>
                            <div className="grid grid-cols-6 gap-1.5">
                                {(Object.entries(MOVEMENT_DIRECTIONS) as [MovementDirectionKey, typeof MOVEMENT_DIRECTIONS[MovementDirectionKey]][]).map(([key, item]) => (
                                    <MovementButton
                                        key={key}
                                        item={item}
                                        itemKey={key}
                                        isActive={settings.directions.includes(key)}
                                        onClick={() => toggleMovement('directions', key)}
                                        isDark={isDark}
                                    />
                                ))}
                            </div>
                        </div>

                        {/* 第三排：机位角度 */}
                        <div>
                            <div className={`text-[10px] font-medium mb-1.5 ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
                                {tUi("机位角度")}</div>
                            <div className="grid grid-cols-4 gap-1.5">
                                {(Object.entries(CAMERA_ANGLES) as [CameraAngleKey, typeof CAMERA_ANGLES[CameraAngleKey]][]).map(([key, item]) => (
                                    <MovementButton
                                        key={key}
                                        item={item}
                                        itemKey={key}
                                        isActive={settings.angles.includes(key)}
                                        onClick={() => toggleMovement('angles', key)}
                                        isDark={isDark}
                                    />
                                ))}
                            </div>
                        </div>

                        {/* 第四排：跟随模式 */}
                        <div>
                            <div className={`text-[10px] font-medium mb-1.5 ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
                                {tUi("跟随模式")}</div>
                            <div className="grid grid-cols-4 gap-1.5">
                                {(Object.entries(FOLLOW_MODES) as [FollowModeKey, typeof FOLLOW_MODES[FollowModeKey]][]).map(([key, item]) => (
                                    <MovementButton
                                        key={key}
                                        item={item}
                                        itemKey={key}
                                        isActive={settings.followModes.includes(key)}
                                        onClick={() => toggleMovement('followModes', key)}
                                        isDark={isDark}
                                    />
                                ))}
                            </div>
                        </div>

                        {/* 第五排：经典风格 */}
                        <div>
                            <div className={`text-[10px] font-medium mb-1.5 ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
                                {tUi("经典风格")}</div>
                            <div className="grid grid-cols-4 gap-1.5">
                                {(Object.entries(SIGNATURE_STYLES) as [SignatureStyleKey, typeof SIGNATURE_STYLES[SignatureStyleKey]][]).map(([key, item]) => (
                                    <MovementButton
                                        key={key}
                                        item={item}
                                        itemKey={key}
                                        isActive={settings.styles.includes(key)}
                                        onClick={() => toggleMovement('styles', key)}
                                        isDark={isDark}
                                    />
                                ))}
                            </div>
                        </div>

                        {/* 第六排：模拟设备 */}
                        <div>
                            <div className={`text-[10px] font-medium mb-1.5 ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
                                {tUi("模拟设备")}</div>
                            <div className="grid grid-cols-6 gap-1.5">
                                {(Object.entries(DEVICE_SIMULATIONS) as [DeviceSimulationKey, typeof DEVICE_SIMULATIONS[DeviceSimulationKey]][]).map(([key, item]) => (
                                    <MovementButton
                                        key={key}
                                        item={item}
                                        itemKey={key}
                                        isActive={settings.devices.includes(key)}
                                        onClick={() => toggleMovement('devices', key)}
                                        isDark={isDark}
                                    />
                                ))}
                            </div>
                        </div>
                    </div>
                ) : (
                    <div className="space-y-4">
                        {/* 相机型号 */}
                        <div>
                            <div className={`text-[10px] font-medium mb-1.5 ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
                                {tUi("相机型号")}</div>
                            <div className="flex gap-2 overflow-x-auto pb-2 scrollbar-thin">
                                {(Object.entries(CAMERA_MODELS) as [CameraModelKey, typeof CAMERA_MODELS[CameraModelKey]][]).map(([key, item]) => (
                                    <CinemaCard
                                        key={key}
                                        item={item}
                                        isActive={settings.camera === key}
                                        onClick={() => setSingleOption('camera', key)}
                                        isDark={isDark}
                                    />
                                ))}
                            </div>
                        </div>

                        {/* 镜头类型 */}
                        <div>
                            <div className={`text-[10px] font-medium mb-1.5 ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
                                {tUi("镜头类型")}</div>
                            <div className="flex gap-2 overflow-x-auto pb-2 scrollbar-thin">
                                {(Object.entries(LENS_TYPES) as [LensTypeKey, typeof LENS_TYPES[LensTypeKey]][]).map(([key, item]) => (
                                    <CinemaCard
                                        key={key}
                                        item={item}
                                        isActive={settings.lens === key}
                                        onClick={() => setSingleOption('lens', key)}
                                        isDark={isDark}
                                    />
                                ))}
                            </div>
                        </div>

                        {/* 焦段范围 */}
                        <div>
                            <div className={`text-[10px] font-medium mb-1.5 ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
                                {tUi("焦段范围")}</div>
                            <FocalLengthSelector
                                selected={settings.focalLength}
                                onSelect={(key) => setSingleOption('focalLength', key)}
                                isDark={isDark}
                            />
                        </div>
                    </div>
                )}
            </div>

            {/* 预览区域 */}
            <div className={`px-3 py-2 border-t ${isDark ? 'border-zinc-800 bg-zinc-950/50' : 'border-zinc-100 bg-zinc-50'}`}>
                <div className={`text-[10px] ${isDark ? 'text-zinc-500' : 'text-zinc-400'}`}>
                    {tUi("生成的提示词预览：")}</div>
                <div className={`text-[10px] mt-1 p-2 rounded max-h-16 overflow-y-auto ${
                    isDark ? 'bg-zinc-800 text-zinc-300' : 'bg-white text-zinc-600'
                }`}>
                    {buildDirectorPrompt(settings) || tUi("（选择运镜选项后显示）")}
                </div>
            </div>
        </div>
    );
};

// 主节点组件
export const DirectorNode: React.FC<DirectorNodeProps> = ({
    node,
    isDark,
    updateNode,
}) => {
    useUiLanguage();
    const [isPanelOpen, setIsPanelOpen] = useState(false);

    // 获取当前设置
    const settings: DirectorSettings = useMemo(() => {
        return (node.settings?.directorSettings as DirectorSettings) || DEFAULT_DIRECTOR_SETTINGS;
    }, [node.settings?.directorSettings]);

    // 更新设置
    const handleSettingsChange = useCallback((newSettings: DirectorSettings) => {
        const prompt = buildDirectorPrompt(newSettings);
        updateNode(node.id, {
            settings: {
                ...node.settings,
                directorSettings: newSettings,
                directorPrompt: prompt
            },
            prompt: prompt
        });
    }, [node.id, node.settings, updateNode]);

    // 显示标签
    const displayLabel = useMemo(() => buildDirectorLabel(settings), [settings]);
    const isEmpty = useMemo(() => isDirectorSettingsEmpty(settings), [settings]);

    // 计算已选择的项目数量
    const selectedCount = useMemo(() => {
        let count = 0;
        if (settings.camera) count++;
        if (settings.lens) count++;
        if (settings.focalLength) count++;
        count += settings.movements.length;
        count += settings.directions.length;
        count += settings.angles.length;
        count += settings.followModes.length;
        count += settings.styles.length;
        count += settings.devices.length;
        return count;
    }, [settings]);

    return (
        <div className="flex flex-col h-full pointer-events-auto relative">
            {/* 标题栏 */}
            <div className={`flex items-center justify-between px-3 py-2 border-b text-xs font-semibold ${
                isDark ? 'border-zinc-800 text-zinc-200' : 'border-zinc-200 text-zinc-700'
            }`}>
                <div className="flex items-center gap-1.5">
                    <Clapperboard size={13} className="text-blue-500" />
                    <span>{tUi("导演模式")}</span>
                </div>
                {selectedCount > 0 && (
                    <span className="px-1.5 py-0.5 rounded-full bg-blue-500 text-white text-[9px]">
                        {selectedCount}
                    </span>
                )}
            </div>

            {/* 内容区域 */}
            <div className="flex-1 flex flex-col p-3 gap-2">
                {/* 状态摘要显示 */}
                <div 
                    className={`flex-1 rounded-lg p-3 flex flex-col items-center justify-center cursor-pointer transition-all ${
                        isDark 
                            ? 'bg-[#1f1f1f] hover:bg-zinc-800 border border-zinc-800' 
                            : 'bg-zinc-100 hover:bg-zinc-50 border border-zinc-200'
                    }`}
                    onClick={() => setIsPanelOpen(!isPanelOpen)}
                    onMouseDown={e => e.stopPropagation()}
                >
                    {isEmpty ? (
                        <>
                            <Sparkles size={24} className={`mb-2 ${isDark ? 'text-zinc-600' : 'text-zinc-400'}`} />
                            <span className={`text-xs ${isDark ? 'text-zinc-500' : 'text-zinc-400'}`}>
                                {tUi("点击设置运镜指令")}</span>
                        </>
                    ) : (
                        <>
                            <div className={`text-center text-[11px] font-medium leading-relaxed ${
                                isDark ? 'text-zinc-200' : 'text-zinc-700'
                            }`}>
                                {tUi(displayLabel)}
                            </div>
                            <div className={`mt-2 text-[9px] ${isDark ? 'text-zinc-500' : 'text-zinc-400'}`}>
                                {tUi("点击编辑")}</div>
                        </>
                    )}
                </div>

                {/* 展开/收起按钮 */}
                <button
                    onClick={() => setIsPanelOpen(!isPanelOpen)}
                    onMouseDown={e => e.stopPropagation()}
                    className={`flex items-center justify-center gap-1 py-1.5 rounded-lg text-xs transition-colors ${
                        isPanelOpen
                            ? 'bg-blue-600 text-white'
                            : isDark
                                ? 'bg-zinc-800 hover:bg-zinc-700 text-zinc-300'
                                : 'bg-zinc-200 hover:bg-zinc-300 text-zinc-700'
                    }`}
                >
                    {isPanelOpen ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                    {isPanelOpen ? tUi("收起面板") : tUi("展开设置")}
                </button>
            </div>

            {/* 弹出面板 */}
            {isPanelOpen && (
                <DirectorPanel
                    settings={settings}
                    onSettingsChange={handleSettingsChange}
                    isDark={isDark}
                    onClose={() => setIsPanelOpen(false)}
                />
            )}
        </div>
    );
};

export default DirectorNode;
