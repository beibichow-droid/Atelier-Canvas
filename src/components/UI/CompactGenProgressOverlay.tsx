import React from 'react';

export interface CompactGenProgressOverlayProps {
    /** 0–100 */
    progress: number;
    isDark?: boolean;
    /** 预览区已有图/视频时叠层略透明（与 AI 绘画/视频精简节点一致） */
    hasUnderlyingContent?: boolean;
    className?: string;
}

/**
 * AI 绘画/视频精简节点与分镜表共用的生成进度叠层（横向渐变填充 + 顶栏细条）
 */
export const CompactGenProgressOverlay: React.FC<CompactGenProgressOverlayProps> = ({
    progress,
    isDark = true,
    hasUnderlyingContent = false,
    className = '',
}) => {
    const w = `${Math.min(100, Math.max(0, progress))}%`;
    return (
        <div
            className={`absolute inset-0 z-[60] overflow-hidden pointer-events-none ${className}`}
            aria-hidden
        >
            <div
                className={`absolute inset-0 z-0 ${
                    hasUnderlyingContent
                        ? isDark
                            ? 'bg-zinc-900/85'
                            : 'bg-black/35'
                        : isDark
                          ? 'bg-zinc-800'
                          : 'bg-black/35'
                }`}
            />
            <div
                className="absolute inset-y-0 left-0 z-[1] transition-[width] duration-300 ease-out"
                style={{
                    width: w,
                    background: isDark
                        ? 'linear-gradient(90deg, rgba(161,161,170,0.95) 0%, rgba(113,113,122,0.98) 70%, rgba(82,82,91,1) 100%)'
                        : 'linear-gradient(90deg, rgba(224,242,254,0.95) 0%, rgba(187,223,255,0.98) 70%, rgba(128,191,255,1) 100%)',
                }}
            />
            <div className="absolute top-0 left-0 right-0 z-[2] h-1.5 overflow-hidden bg-transparent pointer-events-none">
                <div
                    className="h-full transition-[width] duration-300 ease-out"
                    style={{
                        width: w,
                        background: isDark
                            ? 'linear-gradient(90deg, rgba(161,161,170,0.98) 0%, rgba(113,113,122,1) 70%, rgba(82,82,91,1) 100%)'
                            : 'linear-gradient(90deg, rgba(224,242,254,1) 0%, rgba(187,223,255,1) 70%, rgba(128,191,255,1) 100%)',
                    }}
                />
            </div>
        </div>
    );
};
