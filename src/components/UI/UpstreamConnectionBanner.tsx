import React from 'react';
import { Eye, EyeOff, Text } from 'lucide-react';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


export interface UpstreamConnectionBannerProps {
    isDark: boolean;
    textNodeCount?: number;
    agentNodeCount?: number;
    showPreview: boolean;
    onTogglePreview: () => void;
    showEye?: boolean;
    icon?: 'file' | 'emoji';
    className?: string;
}

export function UpstreamConnectionBanner({
    isDark,
    textNodeCount = 0,
    agentNodeCount = 0,
    showPreview,
    onTogglePreview,
    showEye = true,
    icon = 'file',
    className = '',
}: UpstreamConnectionBannerProps) {
    useUiLanguage();
    if (textNodeCount <= 0 && agentNodeCount <= 0) return null;

    return (
        <div
            className={`relative z-20 mb-2 flex items-center gap-1.5 rounded border px-2 py-1 text-[10px] ${
                isDark ? 'border-white/30 bg-transparent' : 'border-blue-200 bg-blue-50'
            } ${className}`}
        >
            {icon === 'emoji' ? (
                <span className={isDark ? 'text-white' : 'text-blue-500'}>📝</span>
            ) : (
                <Text size={12} className={isDark ? 'text-white' : 'text-blue-600'} />
            )}
            <span className={isDark ? 'text-white' : 'text-blue-700'}>
                {tUi("上游已连接:")}{textNodeCount > 0 && <span>{tUi(" 文字节点(")}{textNodeCount}{tUi("个)")}</span>}
                {textNodeCount > 0 && agentNodeCount > 0 && <span> + </span>}
                {agentNodeCount > 0 && <span>{tUi(" Agent节点(")}{agentNodeCount}{tUi("个)")}</span>}
            </span>
            {showEye ? (
                <button
                    type="button"
                    className={`ml-auto flex shrink-0 items-center justify-center rounded p-0.5 transition-colors ${
                        showPreview
                            ? isDark
                                ? 'bg-white/15 text-white'
                                : 'bg-blue-200 text-blue-800'
                            : isDark
                              ? 'text-zinc-400 hover:bg-white/10 hover:text-white'
                              : 'text-blue-500 hover:bg-blue-100 hover:text-blue-700'
                    }`}
                    title={showPreview ? tUi("隐藏上游文字") : tUi("查看上游文字")}
                    onPointerDown={(e) => {
                        e.stopPropagation();
                        e.preventDefault();
                    }}
                    onClick={(e) => {
                        e.stopPropagation();
                        onTogglePreview();
                    }}
                >
                    {showPreview ? <EyeOff size={12} /> : <Eye size={12} />}
                </button>
            ) : null}
        </div>
    );
}
