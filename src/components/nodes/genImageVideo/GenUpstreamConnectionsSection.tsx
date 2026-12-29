import React from 'react';
import { FileText } from 'lucide-react';
import type { CanvasNode } from '../../../types';
import { tUi, useUiLanguage } from '../../../i18n/uiLanguage';


export type GenUpstreamConnectionsSectionProps = {
    isDark: boolean;
    connectedStoryboardNode: CanvasNode | null | undefined;
    storyboardJsonData: { shots?: unknown[] } | null;
    /** @deprecated 文字/Agent 已改走参考缩略条标签，保留 props 避免调用方大改 */
    connectedTextNodes?: CanvasNode[];
    /** @deprecated 同上 */
    connectedAgentNodes?: CanvasNode[];
    showUpstreamTextPreview?: boolean;
    onToggleUpstreamTextPreview?: () => void;
};

/**
 * 仅保留「分镜 JSON」顶栏提示。
 * 文字 / Agent 上游改为在 `GenConnectedImagesStrip` 缩略条内以节点标签样式展示。
 */
export function GenUpstreamConnectionsSection({
    isDark,
    connectedStoryboardNode,
    storyboardJsonData,
}: GenUpstreamConnectionsSectionProps) {
    useUiLanguage();
    if (connectedStoryboardNode && storyboardJsonData) {
        const shots = storyboardJsonData.shots || [];
        return (
            <div
                className={`mb-2 p-2 rounded border ${
                    isDark ? 'bg-transparent border-white/30' : 'bg-blue-50 border-blue-200'
                }`}
            >
                <div className="flex items-center gap-2">
                    <FileText size={12} className={isDark ? 'text-white' : 'text-blue-600'} />
                    <span className={`text-xs ${isDark ? 'text-white' : 'text-blue-700'}`}>
                        {tUi("已连接分镜节点，读取到 ")}{shots.length}{tUi(" 个镜头的JSON数据")}</span>
                </div>
            </div>
        );
    }

    return null;
}
