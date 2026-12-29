import React, { memo, useState } from 'react';
import { X, Camera, Aperture, Focus } from 'lucide-react';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


// ============================================
// 摄像机配置数据 (10款) - 与 dist/cinema 同步，提示词符合画布/生成逻辑
// ============================================
export const CAMERAS = [
    {
        id: 'arri-alexa-35',
        name: '阿莱 Alexa 35',
        image: 'arri-alexa-35-hW6-4chH.webp',
        prompt: 'shot on Arri Alexa 35, legendary color science, organic highlights'
    },
    {
        id: 'arricam-lt',
        name: 'Arricam LT',
        image: 'arricam-lt-DEzXr_FR.webp',
        prompt: 'shot on Arricam LT, 35mm movie film, authentic cinema texture'
    },
    {
        id: 'arriflex-435',
        name: '阿莱 435',
        image: 'arriflex-435-DqI5jc3N.webp',
        prompt: 'shot on Arriflex 435, high-speed cinematography, sharp grain'
    },
    {
        id: 'imax-keighley',
        name: 'IMAX Keighley',
        image: 'imax-keighley-Cu9FJnlP.webp',
        prompt: 'shot on IMAX Keighley camera, ultra-large format, extreme immersion'
    },
    {
        id: 'panavision-dxl2',
        name: '潘那维申 DXL2',
        image: 'panavision-dxl2-nu2CVKjg .webp',
        prompt: 'shot on Panavision Millennium DXL2, 8K large format, cinematic depth'
    },
    {
        id: 'red-v-raptor',
        name: 'RED 猛禽',
        image: 'red-v-raptor-DOT1sij6.webp',
        prompt: 'shot on Red V-Raptor, 8K raw texture, high dynamic range'
    },
    {
        id: 'sony-venice',
        name: '索尼 威尼斯',
        image: 'sony-venice-BgicSddP.webp',
        prompt: 'shot on Sony Venice, filmic skin tones, rich shadow detail'
    },
    {
        id: 'imax-film',
        name: 'IMAX 胶片机',
        image: 'IMAX Film Camera.webp',
        prompt: 'shot on 70mm IMAX film camera, massive scale, detailed grain'
    },
    {
        id: 'arriflex-16sr',
        name: '阿莱 16SR',
        image: 'Arriflex 16SR.webp',
        prompt: 'shot on 16mm Arriflex 16SR, vintage film grain, 16mm look'
    },
    {
        id: 'arri-alexa-65',
        name: '阿莱 Alexa 65',
        image: 'Alexa 65.webp',
        prompt: 'shot on Arri Alexa 65, crystal clear optics, high dynamic range, stunning highlights roll-off, professional color grading, 8K resolution'
    }
];

// ============================================
// 镜头配置数据 (15款) - 与 dist/cinema 同步，含 Cooke SF 18x / Speed Panchro、Hawk Class X
// ============================================
export const LENSES = [
    {
        id: 'lensbaby',
        name: 'Lensbaby',
        image: 'Lensbaby.webp',
        prompt: 'Lensbaby lens, selective focus, dreamy blur, creative tilt-shift',
        characteristics: '移轴虚化、梦幻焦点'
    },
    {
        id: 'hawk-v-lite',
        name: 'Hawk V-Lite',
        image: 'Hawk V-Lite.webp',
        prompt: 'Hawk V-Lite anamorphic lens, blue streak flares, oval bokeh, cinematic widescreen',
        characteristics: '电影宽幅、椭圆光斑'
    },
    {
        id: 'hawk-class-x',
        name: 'Hawk Class X',
        image: 'hawk-class-x-CD3GvtF4.webp',
        prompt: 'Hawk Class X anamorphic lens, vintage anamorphic character, soft flares',
        characteristics: '经典变形、柔和炫光'
    },
    {
        id: 'laowa-macro',
        name: '老蛙 宏观',
        image: 'Laowa Macro.webp',
        prompt: 'Laowa Macro lens, extreme close-up detail, razor-sharp focus',
        characteristics: '极限微距、细节纹理'
    },
    {
        id: 'canon-k35',
        name: '佳能 K-35',
        image: 'canon-k35-BhokCUBz.webp',
        prompt: 'vintage Canon K-35 lens, soft flares, 70s cinematic glow, warm highlights',
        characteristics: '复古柔光、暖调光晕'
    },
    {
        id: 'jdc-xtal',
        name: 'JDC 变形镜头',
        image: 'JDC Xtal Xpress.webp',
        prompt: 'JDC Xtal Xpress anamorphic, vintage anamorphic texture, artistic flares',
        characteristics: '经典变形、艺术炫光'
    },
    {
        id: 'arri-signature',
        name: '阿莱 签名定焦',
        image: 'arri-signature-prime-ZwjUyRcz.webp',
        prompt: 'ARRI Signature Prime lens, natural bokeh, creamy fall-off, cinema-grade clarity',
        characteristics: '顶级通透、纯净质感'
    },
    {
        id: 'cooke-s4',
        name: '库克 S4',
        image: 'cooke-s4-BKM_5Nte.webp',
        prompt: '"Cooke Look", warm skin tones, smooth organic texture',
        characteristics: '温暖肤色、有机质感'
    },
    {
        id: 'cooke-sf-18x',
        name: '库克 SF 18x',
        image: 'cooke-sf-18x-BegGlnlc.webp',
        prompt: 'Cooke SF 18x zoom lens, cinematic zoom character, smooth focus breathing',
        characteristics: '电影变焦、呼吸感'
    },
    {
        id: 'cooke-speed-panchro',
        name: '库克 Speed Panchro',
        image: 'cooke-speed-panchro-jWogQ6i5.webp',
        prompt: 'Cooke Speed Panchro vintage lens, classic Hollywood look, soft bokeh',
        characteristics: '复古库克、经典好莱坞'
    },
    {
        id: 'petzval',
        name: '佩兹瓦尔',
        image: 'Petzval.webp',
        prompt: 'Petzval lens, swirly bokeh, sharp center focus',
        characteristics: '旋转焦外、中心锐利'
    },
    {
        id: 'helios',
        name: '八羽怪',
        image: 'helios-CWg35ubk.webp',
        prompt: 'Helios 44-2 lens, distinctive swirly bokeh, vintage character',
        characteristics: '俄产老镜、独特旋焦'
    },
    {
        id: 'zeiss-ultra',
        name: '蔡司 Ultra Prime',
        image: 'zeiss-ultra-prime-DdBHzrBr.webp',
        prompt: 'Zeiss Ultra Prime lens, high contrast, clinical sharpness',
        characteristics: '手术刀般的锐利清晰'
    },
    {
        id: 'panavision-c',
        name: '潘那维申 C系列',
        image: 'panavision-c-series-LLl1Xpct.webp',
        prompt: 'Panavision C-Series anamorphic, classic blue flares',
        characteristics: '好莱坞经典蓝炫光'
    },
    {
        id: 'panavision-primo',
        name: '潘那维申 Primo',
        image: 'panavision-primo-Cui4J6lP.webp',
        prompt: 'Panavision Primo lens, high color saturation, iconic sharpness',
        characteristics: '高饱和、标志性锐利'
    }
];

// ============================================
// 焦段配置数据 (7个)
// ============================================
export const FOCAL_LENGTHS = [
    {
        id: 'fl-8',
        value: 8,
        name: '超广角',
        prompt: 'ultra-wide angle, expansive perspective'
    },
    {
        id: 'fl-14',
        value: 14,
        name: '超广角',
        prompt: 'ultra-wide angle, expansive perspective'
    },
    {
        id: 'fl-24',
        value: 24,
        name: '叙事广角',
        prompt: 'wide angle, storytelling environment'
    },
    {
        id: 'fl-35',
        value: 35,
        name: '叙事广角',
        prompt: 'wide angle, storytelling environment'
    },
    {
        id: 'fl-50',
        value: 50,
        name: '标准镜头',
        prompt: 'standard lens, human eye perspective'
    },
    {
        id: 'fl-85',
        value: 85,
        name: '肖像长焦',
        prompt: 'telephoto, shallow depth of field, creamy bokeh'
    },
    {
        id: 'fl-135',
        value: 135,
        name: '肖像长焦',
        prompt: 'telephoto, shallow depth of field, creamy bokeh'
    }
];

// ============================================
// 光圈配置数据 (3个) - 与 dist/cinema 图片一致，提示词符合画布/生成逻辑
// ============================================
export const APERTURES = [
    {
        id: 'f1.4',
        value: 'f/1.4',
        image: 'f1_4-DoQLC9Jc.webp',
        name: '大光圈',
        prompt: 'f/1.4 aperture, extremely shallow depth of field, creamy bokeh, subject isolation, dreamy background blur'
    },
    {
        id: 'f4',
        value: 'f/4',
        image: 'f4-Or-YmP2I.webp',
        name: '中光圈',
        prompt: 'f/4 aperture, balanced depth of field, moderate bokeh, natural subject separation'
    },
    {
        id: 'f11',
        value: 'f/11',
        image: 'f-11.webp',
        name: '小光圈',
        prompt: 'f/11 aperture, deep depth of field, sharp foreground and background, landscape clarity'
    }
];

// ============================================
// 类型定义
// ============================================
export interface CinemaConfig {
    cameraId: string | null;
    lensId: string | null;
    focalLengthId: string | null;
    apertureId: string | null;
}

interface CinemaControllerProps {
    isOpen: boolean;
    onClose: () => void;
    isDark: boolean;
    cinemaConfig: CinemaConfig;
    onConfigChange: (config: CinemaConfig) => void;
}

// ============================================
// 构建电影风格提示词
// ============================================
export const buildCinemaPrompt = (config: CinemaConfig): string => {
    const parts: string[] = [];
    
    const camera = CAMERAS.find(c => c.id === config.cameraId);
    const lens = LENSES.find(l => l.id === config.lensId);
    const focalLength = FOCAL_LENGTHS.find(f => f.id === config.focalLengthId);
    const aperture = APERTURES.find(a => a.id === config.apertureId);
    
    if (camera) {
        parts.push(camera.prompt);
    }
    
    if (lens) {
        parts.push(lens.prompt);
    }
    
    if (focalLength) {
        parts.push(`${focalLength.value}mm, ${focalLength.prompt}`);
    }
    
    if (aperture) {
        parts.push(aperture.prompt);
    }
    
    return parts.join(', ');
};

// ============================================
// 组件实现
// ============================================
const CinemaControllerComponent: React.FC<CinemaControllerProps> = ({
    isOpen,
    onClose,
    isDark,
    cinemaConfig,
    onConfigChange
}) => {
    useUiLanguage();
    if (!isOpen) return null;

    const selectedCamera = CAMERAS.find(c => c.id === cinemaConfig.cameraId);
    const selectedLens = LENSES.find(l => l.id === cinemaConfig.lensId);
    const selectedFocalLength = FOCAL_LENGTHS.find(f => f.id === cinemaConfig.focalLengthId);
    const selectedAperture = APERTURES.find(a => a.id === cinemaConfig.apertureId);

    const handleCameraSelect = (cameraId: string) => {
        onConfigChange({
            ...cinemaConfig,
            cameraId: cinemaConfig.cameraId === cameraId ? null : cameraId
        });
    };

    const handleLensSelect = (lensId: string) => {
        onConfigChange({
            ...cinemaConfig,
            lensId: cinemaConfig.lensId === lensId ? null : lensId
        });
    };

    const handleFocalLengthSelect = (focalLengthId: string) => {
        onConfigChange({
            ...cinemaConfig,
            focalLengthId: cinemaConfig.focalLengthId === focalLengthId ? null : focalLengthId
        });
    };

    const handleApertureSelect = (apertureId: string) => {
        onConfigChange({
            ...cinemaConfig,
            apertureId: cinemaConfig.apertureId === apertureId ? null : apertureId
        });
    };

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center">
            {/* 背景遮罩 */}
            <div 
                className="absolute inset-0 bg-black/60 backdrop-blur-sm"
                onClick={onClose}
            />
            
            {/* 面板 */}
            <div className="relative w-[800px] max-h-[85vh] bg-zinc-900/95 backdrop-blur-xl rounded-2xl border border-zinc-700/50 shadow-2xl overflow-hidden flex flex-col">
                {/* 头部 */}
                <div className="flex items-center justify-between p-4 border-b border-zinc-700/50">
                    <div className="flex items-center gap-3">
                        <Camera size={20} className="text-blue-400" />
                        <span className="text-white font-medium text-lg">{tUi("专业摄像机配置")}</span>
                    </div>
                    <button
                        onClick={onClose}
                        className="p-1.5 rounded-lg hover:bg-zinc-700/50 text-zinc-400 hover:text-white transition-colors"
                    >
                        <X size={18} />
                    </button>
                </div>

                {/* 当前选择预览 */}
                <div className="px-4 py-3 bg-zinc-800/50 border-b border-zinc-700/30">
                    <div className="flex items-center gap-4 text-sm">
                        <span className="text-zinc-500">{tUi("当前配置:")}</span>
                        <div className="flex items-center gap-3">
                            {/* 摄像机 */}
                            <div className="flex items-center gap-1.5">
                                <Camera size={14} className="text-blue-400" />
                                <span className={selectedCamera ? 'text-white' : 'text-zinc-500'}>
                                    {selectedCamera?.name || tUi("未选择")}
                                </span>
                            </div>
                            <span className="text-zinc-600">+</span>
                            {/* 镜头 */}
                            <div className="flex items-center gap-1.5">
                                <Aperture size={14} className="text-purple-400" />
                                <span className={selectedLens ? 'text-white' : 'text-zinc-500'}>
                                    {selectedLens?.name || tUi("未选择")}
                                </span>
                            </div>
                            <span className="text-zinc-600">+</span>
                            {/* 焦段 */}
                            <div className="flex items-center gap-1.5">
                                <Focus size={14} className="text-green-400" />
                                <span className={selectedFocalLength ? 'text-white' : 'text-zinc-500'}>
                                    {selectedFocalLength ? `${selectedFocalLength.value}mm` : tUi("未选择")}
                                </span>
                            </div>
                            <span className="text-zinc-600">+</span>
                            {/* 光圈 */}
                            <div className="flex items-center gap-1.5">
                                <Aperture size={14} className="text-orange-400" />
                                <span className={selectedAperture ? 'text-white' : 'text-zinc-500'}>
                                    {selectedAperture?.value || tUi("未选择")}
                                </span>
                            </div>
                        </div>
                    </div>
                </div>

                {/* 滚动内容区 */}
                <div className="flex-1 overflow-y-auto p-4 space-y-6">
                    {/* 摄像机区 */}
                    <div>
                        <div className="flex items-center gap-2 mb-3">
                            <Camera size={16} className="text-blue-400" />
                            <span className="text-white font-medium">{tUi("摄像机")}</span>
                            <span className="text-zinc-500 text-xs">({CAMERAS.length}{tUi("款)")}</span>
                        </div>
                        <div className="flex gap-3 overflow-x-auto pb-2 scrollbar-thin scrollbar-thumb-zinc-700 scrollbar-track-transparent">
                            {CAMERAS.map(camera => (
                                <div
                                    key={camera.id}
                                    onClick={() => handleCameraSelect(camera.id)}
                                    className={`flex-shrink-0 w-32 cursor-pointer rounded-xl overflow-hidden border-2 transition-all duration-200 ${
                                        cinemaConfig.cameraId === camera.id
                                            ? 'border-blue-500 ring-2 ring-blue-500/30 scale-105'
                                            : 'border-zinc-700/50 hover:border-zinc-600'
                                    }`}
                                >
                                    <div className="w-32 h-32 bg-zinc-800 flex items-center justify-center overflow-hidden">
                                        <img
                                            src={`/cinema/${camera.image}`}
                                            alt={tUi(camera.name)}
                                            className="w-full h-full object-cover"
                                            onError={(e) => {
                                                (e.target as HTMLImageElement).style.display = 'none';
                                            }}
                                        />
                                    </div>
                                    <div className="p-2 bg-zinc-800/80 text-center">
                                        <span className="text-white text-sm font-medium">{tUi(camera.name)}</span>
                                    </div>
                                </div>
                            ))}
                        </div>
                    </div>

                    {/* 镜头区 */}
                    <div>
                        <div className="flex items-center gap-2 mb-3">
                            <Aperture size={16} className="text-purple-400" />
                            <span className="text-white font-medium">{tUi("镜头")}</span>
                            <span className="text-zinc-500 text-xs">({LENSES.length}{tUi("款)")}</span>
                        </div>
                        <div className="flex gap-3 overflow-x-auto pb-2 scrollbar-thin scrollbar-thumb-zinc-700 scrollbar-track-transparent">
                            {LENSES.map(lens => (
                                <div
                                    key={lens.id}
                                    onClick={() => handleLensSelect(lens.id)}
                                    className={`flex-shrink-0 w-28 cursor-pointer rounded-xl overflow-hidden border-2 transition-all duration-200 ${
                                        cinemaConfig.lensId === lens.id
                                            ? 'border-purple-500 ring-2 ring-purple-500/30 scale-105'
                                            : 'border-zinc-700/50 hover:border-zinc-600'
                                    }`}
                                >
                                    <div className="w-28 h-28 bg-zinc-800 flex items-center justify-center overflow-hidden">
                                        <img
                                            src={`/cinema/${lens.image}`}
                                            alt={lens.name}
                                            className="w-full h-full object-cover"
                                            onError={(e) => {
                                                (e.target as HTMLImageElement).style.display = 'none';
                                            }}
                                        />
                                    </div>
                                    <div className="p-2 bg-zinc-800/80 text-center">
                                        <span className="text-white text-xs font-medium block">{lens.name}</span>
                                        <span className="text-zinc-400 text-[10px] block mt-0.5">{tUi(lens.characteristics)}</span>
                                    </div>
                                </div>
                            ))}
                        </div>
                    </div>

                    {/* 焦段区 */}
                    <div>
                        <div className="flex items-center gap-2 mb-3">
                            <Focus size={16} className="text-green-400" />
                            <span className="text-white font-medium">{tUi("焦段")}</span>
                            <span className="text-zinc-500 text-xs">({FOCAL_LENGTHS.length}{tUi("个)")}</span>
                        </div>
                        <div className="flex gap-3 overflow-x-auto pb-2 scrollbar-thin scrollbar-thumb-zinc-700 scrollbar-track-transparent">
                            {FOCAL_LENGTHS.map(fl => (
                                <div
                                    key={fl.id}
                                    onClick={() => handleFocalLengthSelect(fl.id)}
                                    className={`flex-shrink-0 w-20 h-20 cursor-pointer rounded-xl border-2 transition-all duration-200 flex flex-col items-center justify-center ${
                                        cinemaConfig.focalLengthId === fl.id
                                            ? 'border-green-500 ring-2 ring-green-500/30 bg-green-500/10 scale-105'
                                            : 'border-zinc-700/50 hover:border-zinc-600 bg-zinc-800/50'
                                    }`}
                                >
                                    <span className={`text-2xl font-bold ${
                                        cinemaConfig.focalLengthId === fl.id ? 'text-green-400' : 'text-white'
                                    }`}>
                                        {fl.value}
                                    </span>
                                    <span className="text-zinc-500 text-xs">mm</span>
                                    <span className="text-zinc-400 text-[10px] mt-1">{tUi(fl.name)}</span>
                                </div>
                            ))}
                        </div>
                    </div>

                    {/* 光圈区 */}
                    <div>
                        <div className="flex items-center gap-2 mb-3">
                            <Aperture size={16} className="text-orange-400" />
                            <span className="text-white font-medium">{tUi("光圈")}</span>
                            <span className="text-zinc-500 text-xs">({APERTURES.length}{tUi("个)")}</span>
                        </div>
                        <div className="flex gap-3 overflow-x-auto pb-2 scrollbar-thin scrollbar-thumb-zinc-700 scrollbar-track-transparent">
                            {APERTURES.map(aperture => (
                                <div
                                    key={aperture.id}
                                    onClick={() => handleApertureSelect(aperture.id)}
                                    className={`flex-shrink-0 w-32 cursor-pointer rounded-xl overflow-hidden border-2 transition-all duration-200 ${
                                        cinemaConfig.apertureId === aperture.id
                                            ? 'border-orange-500 ring-2 ring-orange-500/30 scale-105'
                                            : 'border-zinc-700/50 hover:border-zinc-600'
                                    }`}
                                >
                                    <div className="w-32 h-32 bg-zinc-800 flex items-center justify-center overflow-hidden">
                                        <img
                                            src={`/cinema/${aperture.image}`}
                                            alt={aperture.value}
                                            className="w-full h-full object-cover"
                                            onError={(e) => {
                                                (e.target as HTMLImageElement).style.display = 'none';
                                            }}
                                        />
                                    </div>
                                    <div className="p-2 bg-zinc-800/80 text-center">
                                        <span className="text-white text-sm font-medium block">{aperture.value}</span>
                                        <span className="text-zinc-400 text-[10px] block mt-0.5">{tUi(aperture.name)}</span>
                                    </div>
                                </div>
                            ))}
                        </div>
                    </div>

                    {/* 生成的提示词预览 */}
                    {(cinemaConfig.cameraId || cinemaConfig.lensId || cinemaConfig.focalLengthId || cinemaConfig.apertureId) && (
                        <div className="mt-4 p-3 bg-zinc-800/50 rounded-xl border border-zinc-700/30">
                            <div className="text-zinc-400 text-xs mb-2">{tUi("生成的提示词补充:")}</div>
                            <div className="text-blue-300 text-sm font-mono">
                                {buildCinemaPrompt(cinemaConfig)}
                            </div>
                        </div>
                    )}
                </div>

                {/* 底部操作栏 */}
                <div className="p-4 border-t border-zinc-700/50 flex justify-between items-center">
                    <button
                        onClick={() => onConfigChange({ cameraId: null, lensId: null, focalLengthId: null, apertureId: null })}
                        className="px-4 py-2 text-sm text-zinc-400 hover:text-white transition-colors"
                    >
                        {tUi("清空选择")}</button>
                    <button
                        onClick={onClose}
                        className="px-6 py-2 bg-blue-600 hover:bg-blue-500 text-white text-sm font-medium rounded-lg transition-colors"
                    >
                        {tUi("确认应用")}</button>
                </div>
            </div>
        </div>
    );
};

export const CinemaController = memo(CinemaControllerComponent);

export default CinemaController;
