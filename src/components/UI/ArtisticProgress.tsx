import React from 'react';
import { X } from 'lucide-react';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


interface ArtisticProgressProps {
    visible: boolean;
    progress: number;
    status: string;
    type: 'import' | 'export';
    onCancel?: () => void;
    /** 与主界面主题一致；亮色下使用浅色面板与遮罩 */
    isDark?: boolean;
}

export const ArtisticProgress: React.FC<ArtisticProgressProps> = ({ 
    visible, 
    progress, 
    status, 
    type,
    onCancel,
    isDark = true,
}) => {
    useUiLanguage();
    if (!visible) return null;

    return (
        <div
            className={`fixed inset-0 z-[9999] flex items-center justify-center backdrop-blur-[2px] animate-in fade-in duration-300 select-none ${
                isDark ? 'bg-black/40' : 'bg-zinc-900/25'
            }`}
            style={{ pointerEvents: onCancel ? 'auto' : 'none' }}
        >
            <div
                className={`relative rounded-2xl p-8 shadow-2xl flex flex-col items-center min-w-[300px] backdrop-blur-xl ${
                    isDark
                        ? 'bg-[#09090b]/90 border border-white/10'
                        : 'bg-white/95 border border-zinc-200'
                }`}
            >
                {/* 装饰性光晕 */}
                <div
                    className={`absolute -top-10 left-1/2 -translate-x-1/2 w-20 h-20 blur-[50px] rounded-full pointer-events-none ${
                        isDark ? 'bg-blue-500/20' : 'bg-blue-400/30'
                    }`}
                />
                
                {/* 取消按钮 */}
                {onCancel && (
                    <button
                        onClick={onCancel}
                        className={
                            isDark
                                ? 'absolute top-3 right-3 p-1.5 rounded-lg bg-zinc-800/50 hover:bg-red-500/20 border border-zinc-700 hover:border-red-500/50 text-zinc-400 hover:text-red-400 transition-all duration-200 group'
                                : 'absolute top-3 right-3 p-1.5 rounded-lg bg-zinc-100 hover:bg-red-50 border border-zinc-200 hover:border-red-300 text-zinc-600 hover:text-red-600 transition-all duration-200 group'
                        }
                        title={tUi("取消操作")}
                    >
                        <X size={16} className="group-hover:rotate-90 transition-transform duration-200" />
                    </button>
                )}
                
                {/* 标题与百分比 */}
                <div className="flex flex-col items-center gap-1 mb-6 z-10">
                    <span className="font-mono text-[10px] tracking-[0.3em] uppercase text-zinc-500">
                        {type === 'import' ? 'DATA INGESTION' : 'SYSTEM ARCHIVING'}
                    </span>
                    <div
                        className={`text-4xl font-bold tracking-tighter font-sans ${
                            isDark ? 'text-zinc-200' : 'text-zinc-900'
                        }`}
                    >
                        {progress.toFixed(0)}
                        <span className={`text-sm ml-1 ${isDark ? 'text-zinc-500' : 'text-zinc-500'}`}>%</span>
                    </div>
                </div>

                {/* 进度条轨道 */}
                <div
                    className={`relative w-full h-[2px] rounded-full overflow-hidden mb-4 ${
                        isDark ? 'bg-zinc-800' : 'bg-zinc-200'
                    }`}
                >
                    <div 
                        className={
                            isDark
                                ? 'absolute top-0 left-0 h-full bg-white shadow-[0_0_10px_rgba(255,255,255,0.5)] transition-all duration-100 ease-linear'
                                : 'absolute top-0 left-0 h-full bg-blue-600 shadow-[0_0_8px_rgba(37,99,235,0.45)] transition-all duration-100 ease-linear'
                        }
                        style={{ width: `${progress}%` }}
                    />
                </div>

                {/* 状态文本 */}
                <span
                    className={`text-[10px] font-mono tracking-widest uppercase animate-pulse ${
                        isDark ? 'text-zinc-400' : 'text-zinc-600'
                    }`}
                >
                    {status}
                </span>
            </div>
        </div>
    );
};
