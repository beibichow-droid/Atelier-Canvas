import React from 'react';
import { GenerationTimer } from './GenerationTimer';

interface GenerationTimerBadgeProps {
    isGenerating: boolean;
    isDark: boolean;
    nodeId?: string; // 【新增】节点ID，用于匹配下载完成事件
    modelId?: string; // 【新增】模型ID，用于判断是否是可灵 O1
}

export const GenerationTimerBadge: React.FC<GenerationTimerBadgeProps> = ({
    isGenerating,
    isDark,
    nodeId,
    modelId
}) => {
    // 始终挂载 GenerationTimer，由其内部粘性逻辑决定是否绘制（避免父级闪断直接卸表）
    return (
        <GenerationTimer
            isGenerating={isGenerating}
            className={`text-[9px] font-mono ${isDark ? 'text-white/80' : 'text-zinc-900'}`}
            nodeId={nodeId}
            modelId={modelId}
        />
    );
};
