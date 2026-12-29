/**
 * 图片信息悬浮窗组件
 * 显示图片的详细信息（尺寸、宽高比、文件大小等）
 */

import React, { useState, useEffect } from 'react';
import { Image as ImageIcon, Info } from 'lucide-react';
import { getImageMetadata } from '../../utils/thumbnailGenerator';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


interface ImageInfoPopoverProps {
    imageUrl: string;
    isDark: boolean;
    source?: string; // 图片来源（如"用户上传"、"AI生成"等）
}

export const ImageInfoPopover: React.FC<ImageInfoPopoverProps> = ({
    imageUrl,
    isDark,
    source = '未知来源'
}) => {
    useUiLanguage();
    const [isVisible, setIsVisible] = useState(false);
    const [metadata, setMetadata] = useState<{
        width: number;
        height: number;
        aspectRatio: string;
        size?: string;
    } | null>(null);
    const [isLoading, setIsLoading] = useState(false);

    // 当悬浮窗显示时加载元数据
    useEffect(() => {
        if (isVisible && !metadata && imageUrl) {
            setIsLoading(true);
            getImageMetadata(imageUrl)
                .then(setMetadata)
                .catch(err => {
                    console.error('Failed to load image metadata:', err);
                })
                .finally(() => setIsLoading(false));
        }
    }, [isVisible, metadata, imageUrl]);

    return (
        <div 
            className="relative inline-block"
            onMouseEnter={() => setIsVisible(true)}
            onMouseLeave={() => setIsVisible(false)}
        >
            {/* 触发按钮 */}
            <button
                className={`p-1.5 rounded-lg transition-colors ${
                    isDark
                        ? 'bg-black/40 hover:bg-black/60 text-white/70 hover:text-white'
                        : 'bg-white/40 hover:bg-white/60 text-black/70 hover:text-black'
                }`}
                onClick={(e) => {
                    e.stopPropagation();
                    setIsVisible(!isVisible);
                }}
            >
                <Info size={14} />
            </button>

            {/* 悬浮信息窗 */}
            {isVisible && (
                <div
                    className={`absolute top-full left-0 mt-2 w-64 p-3 rounded-lg shadow-2xl border z-50 ${
                        isDark
                            ? 'bg-zinc-900 border-zinc-700 text-zinc-200'
                            : 'bg-white border-zinc-300 text-zinc-800'
                    }`}
                    onClick={(e) => e.stopPropagation()}
                    onMouseDown={(e) => e.stopPropagation()}
                >
                    {/* 标题 */}
                    <div className="flex items-center gap-2 mb-3 pb-2 border-b border-zinc-700">
                        <ImageIcon size={16} className="text-blue-500" />
                        <span className="font-medium text-sm">{tUi("图片信息")}</span>
                    </div>

                    {/* 缩略图预览 */}
                    <div className={`mb-3 rounded overflow-hidden ${
                        isDark ? 'bg-zinc-800' : 'bg-zinc-100'
                    }`}>
                        <img
                            src={imageUrl}
                            alt={tUi("预览")}
                            className="w-full h-32 object-contain"
                        />
                    </div>

                    {/* 元数据信息 */}
                    {isLoading ? (
                        <div className="text-xs text-center py-2 text-zinc-500">
                            {tUi("加载中...")}</div>
                    ) : metadata ? (
                        <div className="space-y-2 text-xs">
                            <div className="flex justify-between">
                                <span className={isDark ? 'text-zinc-400' : 'text-zinc-600'}>
                                    {tUi("渲染大小:")}</span>
                                <span className="font-mono">
                                    {metadata.width} × {metadata.height} px
                                </span>
                            </div>
                            <div className="flex justify-between">
                                <span className={isDark ? 'text-zinc-400' : 'text-zinc-600'}>
                                    {tUi("宽高比:")}</span>
                                <span className="font-mono">
                                    {calculateSimpleRatio(metadata.width, metadata.height)}
                                </span>
                            </div>
                            {metadata.size && (
                                <div className="flex justify-between">
                                    <span className={isDark ? 'text-zinc-400' : 'text-zinc-600'}>
                                        {tUi("文件大小:")}</span>
                                    <span className="font-mono">{metadata.size}</span>
                                </div>
                            )}
                            <div className="flex justify-between">
                                <span className={isDark ? 'text-zinc-400' : 'text-zinc-600'}>
                                    {tUi("来源:")}</span>
                                <span>{source}</span>
                            </div>
                        </div>
                    ) : (
                        <div className="text-xs text-center py-2 text-red-500">
                            {tUi("无法加载图片信息")}</div>
                    )}
                </div>
            )}
        </div>
    );
};

/**
 * 计算简化的宽高比
 */
function calculateSimpleRatio(width: number, height: number): string {
    const gcd = (a: number, b: number): number => (b === 0 ? a : gcd(b, a % b));
    const divisor = gcd(width, height);
    const ratioW = width / divisor;
    const ratioH = height / divisor;
    
    // 如果比例太复杂，显示小数形式
    if (ratioW > 100 || ratioH > 100) {
        return (width / height).toFixed(2) + ':1';
    }
    
    return `${ratioW}:${ratioH}`;
}

export default ImageInfoPopover;
