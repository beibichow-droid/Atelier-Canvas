import React from 'react';
import { tUi, useUiLanguage } from '../../../i18n/uiLanguage';


export type GenAngleFeedbackBarProps = {
    isDark: boolean;
    angleConfig: { isActive: boolean } | null | undefined;
};

export function GenAngleFeedbackBar({ isDark, angleConfig }: GenAngleFeedbackBarProps) {
    useUiLanguage();
    if (!angleConfig) return null;

    return (
        <div
            className={`px-2 pt-1 pb-1 flex items-center gap-1 text-[10px] rounded ${
                angleConfig.isActive
                    ? isDark
                        ? 'bg-zinc-800/40 text-zinc-300 border border-zinc-600/30'
                        : 'bg-blue-50 text-blue-600 border border-blue-200'
                    : isDark
                      ? 'bg-zinc-700/30 text-zinc-400 border border-zinc-600/30'
                      : 'bg-zinc-100 text-zinc-500 border border-zinc-300'
            }`}
        >
            <span>📸</span>
            <span>{tUi("3D角度:")}</span>
            {angleConfig.isActive ? (
                <span className="font-medium">{tUi("已启动")}</span>
            ) : (
                <span className="text-zinc-500">{tUi("已配置但未启用")}</span>
            )}
        </div>
    );
}
