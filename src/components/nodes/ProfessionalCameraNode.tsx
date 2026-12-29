/**
 * ProfessionalCameraNode - 专业摄影机节点
 * 独立节点版本的专业摄像机配置（原CinemaController功能）
 */

import React, { memo } from 'react';
import { Camera, Aperture, Focus } from 'lucide-react';
import type { CanvasNode } from '../../types';
import { 
    CAMERAS, 
    LENSES, 
    FOCAL_LENGTHS,
    APERTURES,
    buildCinemaPrompt,
    type CinemaConfig 
} from '../panels/CinemaController';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


interface ProfessionalCameraNodeProps {
    node: CanvasNode;
    isDark: boolean;
    updateNode: (nodeId: string, updates: Partial<CanvasNode>) => void;
}

// 构建简化显示文本 - 格式: [阿莱 65] + [签名定焦] + [85mm] + [f/1.4]
export const buildCameraDisplayText = (config: CinemaConfig): string => {
    const parts: string[] = [];
    
    const camera = CAMERAS.find(c => c.id === config.cameraId);
    const lens = LENSES.find(l => l.id === config.lensId);
    const focalLength = FOCAL_LENGTHS.find(f => f.id === config.focalLengthId);
    const aperture = APERTURES.find(a => a.id === config.apertureId);
    
    if (camera) parts.push(`[${camera.name}]`);
    if (lens) parts.push(`[${lens.name}]`);
    if (focalLength) parts.push(`[${focalLength.value}mm]`);
    if (aperture) parts.push(`[${aperture.value}]`);
    
    return parts.join(' + ');
};

const ProfessionalCameraNodeComponent: React.FC<ProfessionalCameraNodeProps> = ({
    node,
    isDark,
    updateNode
}) => {
    useUiLanguage();
    // 获取当前配置
    const config: CinemaConfig = (node.settings?.cinemaConfig as CinemaConfig) || {
        cameraId: null,
        lensId: null,
        focalLengthId: null,
        apertureId: null
    };

    // 更新配置
    const handleConfigChange = (newConfig: CinemaConfig) => {
        updateNode(node.id, {
            settings: {
                ...node.settings,
                cinemaConfig: newConfig
            },
            content: buildCinemaPrompt(newConfig)
        });
    };

    const handleCameraSelect = (cameraId: string) => {
        handleConfigChange({
            ...config,
            cameraId: config.cameraId === cameraId ? null : cameraId
        });
    };

    const handleLensSelect = (lensId: string) => {
        handleConfigChange({
            ...config,
            lensId: config.lensId === lensId ? null : lensId
        });
    };

    const handleFocalLengthSelect = (focalLengthId: string) => {
        handleConfigChange({
            ...config,
            focalLengthId: config.focalLengthId === focalLengthId ? null : focalLengthId
        });
    };

    const handleApertureSelect = (apertureId: string) => {
        handleConfigChange({
            ...config,
            apertureId: config.apertureId === apertureId ? null : apertureId
        });
    };

    const selectedCamera = CAMERAS.find(c => c.id === config.cameraId);
    const selectedLens = LENSES.find(l => l.id === config.lensId);
    const selectedFocalLength = FOCAL_LENGTHS.find(f => f.id === config.focalLengthId);
    const selectedAperture = APERTURES.find(a => a.id === config.apertureId);
    const displayText = buildCameraDisplayText(config);
    const promptText = buildCinemaPrompt(config);

    return (
        <div className={`h-full flex flex-col ${isDark ? 'bg-[#1f1f1f]' : 'bg-white'}`}>
            {/* 内容区 - 滚动（隐藏垂直滚动条） */}
            <div className="flex-1 overflow-y-auto p-2 space-y-3 hide-scrollbar">
                {/* 摄像机选择 */}
                <div>
                    <div className={`text-[10px] mb-1.5 flex items-center gap-1 ${isDark ? 'text-zinc-500' : 'text-zinc-600'}`}>
                        <Camera size={10} className={isDark ? 'text-white/60' : 'text-blue-400'} />
                        <span className="font-medium">{tUi("摄像机")}</span>
                        <span className="text-[8px] opacity-60">({CAMERAS.length}{tUi("款)")}</span>
                    </div>
                    <div className="flex gap-1.5 overflow-x-auto pb-2 director-scrollbar">
                        {CAMERAS.map(camera => (
                            <div
                                key={camera.id}
                                onMouseDown={(e) => e.stopPropagation()}
                                onClick={() => handleCameraSelect(camera.id)}
                                className={`flex-shrink-0 w-16 cursor-pointer rounded-lg overflow-hidden border ${
                                    config.cameraId === camera.id
                                        ? isDark
                                            ? 'border-white/50 ring-1 ring-white/30'
                                            : 'border-blue-500 ring-1 ring-blue-500/30'
                                        : isDark 
                                            ? 'border-zinc-700/50 hover:border-zinc-600' 
                                            : 'border-zinc-300 hover:border-zinc-400'
                                }`}
                            >
                                <div className={`w-16 h-16 flex items-center justify-center overflow-hidden ${
                                    config.cameraId === camera.id && isDark ? 'bg-white/5' : isDark ? 'bg-zinc-800' : 'bg-zinc-100'
                                }`}>
                                    <img
                                        src={`/cinema/${camera.image}`}
                                        alt={tUi(camera.name)}
                                        className="w-full h-full object-cover"
                                        onError={(e) => {
                                            (e.target as HTMLImageElement).style.display = 'none';
                                        }}
                                    />
                                </div>
                                <div className={`p-1 text-center ${config.cameraId === camera.id && isDark ? 'bg-white/5' : isDark ? 'bg-zinc-800/80' : 'bg-zinc-100'}`}>
                                    <span className={`text-[9px] font-medium ${isDark ? 'text-white' : 'text-zinc-900'}`}>
                                        {tUi(camera.name)}
                                    </span>
                                </div>
                            </div>
                        ))}
                    </div>
                </div>

                {/* 镜头选择 */}
                <div>
                    <div className={`text-[10px] mb-1.5 flex items-center gap-1 ${isDark ? 'text-zinc-500' : 'text-zinc-600'}`}>
                        <Aperture size={10} className={isDark ? 'text-white/60' : 'text-purple-400'} />
                        <span className="font-medium">{tUi("镜头")}</span>
                        <span className="text-[8px] opacity-60">({LENSES.length}{tUi("款)")}</span>
                    </div>
                    <div className="flex gap-1.5 overflow-x-auto pb-2 director-scrollbar">
                        {LENSES.map(lens => (
                            <div
                                key={lens.id}
                                onMouseDown={(e) => e.stopPropagation()}
                                onClick={() => handleLensSelect(lens.id)}
                                className={`flex-shrink-0 w-14 cursor-pointer rounded-lg overflow-hidden border ${
                                    config.lensId === lens.id
                                        ? isDark
                                            ? 'border-white/50 ring-1 ring-white/30'
                                            : 'border-purple-500 ring-1 ring-purple-500/30'
                                        : isDark 
                                            ? 'border-zinc-700/50 hover:border-zinc-600' 
                                            : 'border-zinc-300 hover:border-zinc-400'
                                }`}
                            >
                                <div className={`w-14 h-14 flex items-center justify-center overflow-hidden ${
                                    config.lensId === lens.id && isDark ? 'bg-white/5' : isDark ? 'bg-zinc-800' : 'bg-zinc-100'
                                }`}>
                                    <img
                                        src={`/cinema/${lens.image}`}
                                        alt={lens.name}
                                        className="w-full h-full object-cover"
                                        onError={(e) => {
                                            (e.target as HTMLImageElement).style.display = 'none';
                                        }}
                                    />
                                </div>
                                <div className={`p-0.5 text-center ${config.lensId === lens.id && isDark ? 'bg-white/5' : isDark ? 'bg-zinc-800/80' : 'bg-zinc-100'}`}>
                                    <span className={`text-[8px] font-medium block leading-tight ${isDark ? 'text-white' : 'text-zinc-900'}`}>
                                        {lens.name}
                                    </span>
                                </div>
                            </div>
                        ))}
                    </div>
                </div>

                {/* 焦段选择 */}
                <div>
                    <div className={`text-[10px] mb-1.5 flex items-center gap-1 ${isDark ? 'text-zinc-500' : 'text-zinc-600'}`}>
                        <Focus size={10} className={isDark ? 'text-white/60' : 'text-green-400'} />
                        <span className="font-medium">{tUi("焦段")}</span>
                        <span className="text-[8px] opacity-60">({FOCAL_LENGTHS.length}{tUi("个)")}</span>
                    </div>
                    <div className="flex gap-1.5 flex-wrap">
                        {FOCAL_LENGTHS.map(fl => (
                            <div
                                key={fl.id}
                                onMouseDown={(e) => e.stopPropagation()}
                                onClick={() => handleFocalLengthSelect(fl.id)}
                                className={`w-12 h-12 cursor-pointer rounded-lg border flex flex-col items-center justify-center ${
                                    config.focalLengthId === fl.id
                                        ? isDark
                                            ? 'border-white/50 ring-1 ring-white/30 bg-white/5'
                                            : 'border-green-500 ring-1 ring-green-500/30 bg-green-500/10'
                                        : isDark 
                                            ? 'border-zinc-700/50 hover:border-zinc-600 bg-zinc-800/50' 
                                            : 'border-zinc-300 hover:border-zinc-400 bg-zinc-100'
                                }`}
                            >
                                <span className={`text-base font-bold ${
                                    config.focalLengthId === fl.id ? (isDark ? 'text-white/90' : 'text-green-400') : (isDark ? 'text-white' : 'text-zinc-900')
                                }`}>
                                    {fl.value}
                                </span>
                                <span className={`text-[8px] ${isDark ? 'text-zinc-500' : 'text-zinc-600'}`}>mm</span>
                            </div>
                        ))}
                    </div>
                </div>

                {/* 光圈选择 */}
                <div>
                    <div className={`text-[10px] mb-1.5 flex items-center gap-1 ${isDark ? 'text-zinc-500' : 'text-zinc-600'}`}>
                        <Aperture size={10} className={isDark ? 'text-white/60' : 'text-orange-400'} />
                        <span className="font-medium">{tUi("光圈")}</span>
                        <span className="text-[8px] opacity-60">({APERTURES.length}{tUi("个)")}</span>
                    </div>
                    <div className="flex gap-1.5 overflow-x-auto pb-2 director-scrollbar">
                        {APERTURES.map(aperture => (
                            <div
                                key={aperture.id}
                                onMouseDown={(e) => e.stopPropagation()}
                                onClick={() => handleApertureSelect(aperture.id)}
                                className={`flex-shrink-0 w-16 cursor-pointer rounded-lg overflow-hidden border ${
                                    config.apertureId === aperture.id
                                        ? isDark
                                            ? 'border-white/50 ring-1 ring-white/30'
                                            : 'border-orange-500 ring-1 ring-orange-500/30'
                                        : isDark 
                                            ? 'border-zinc-700/50 hover:border-zinc-600' 
                                            : 'border-zinc-300 hover:border-zinc-400'
                                }`}
                            >
                                <div className={`w-16 h-16 flex items-center justify-center overflow-hidden ${
                                    config.apertureId === aperture.id && isDark ? 'bg-white/5' : isDark ? 'bg-zinc-800' : 'bg-zinc-100'
                                }`}>
                                    <img
                                        src={`/cinema/${aperture.image}`}
                                        alt={aperture.value}
                                        className="w-full h-full object-cover"
                                        onError={(e) => {
                                            (e.target as HTMLImageElement).style.display = 'none';
                                        }}
                                    />
                                </div>
                                <div className={`p-1 text-center ${config.apertureId === aperture.id && isDark ? 'bg-white/5' : isDark ? 'bg-zinc-800/80' : 'bg-zinc-100'}`}>
                                    <span className={`text-[9px] font-medium ${isDark ? 'text-white' : 'text-zinc-900'}`}>
                                        {aperture.value}
                                    </span>
                                </div>
                            </div>
                        ))}
                    </div>
                </div>
            </div>

            {/* 底部提示词预览 - 已隐藏，用户可以在AI视频节点中看到效果 */}
            {/* {promptText && (
                <div className={`px-2 py-1.5 border-t ${
                    isDark ? 'border-zinc-800 bg-zinc-800/50' : 'border-zinc-200 bg-zinc-50'
                }`}>
                    <div className={`text-[9px] mb-0.5 ${isDark ? 'text-zinc-500' : 'text-zinc-600'}`}>
                        生成的摄影机提示词:
                    </div>
                    <div className="text-[10px] text-blue-400 font-mono leading-relaxed break-all">
                        {promptText}
                    </div>
                </div>
            )} */}
        </div>
    );
};

export const ProfessionalCameraNode = memo(ProfessionalCameraNodeComponent);
export default ProfessionalCameraNode;
