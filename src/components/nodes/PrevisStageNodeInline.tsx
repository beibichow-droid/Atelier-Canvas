import React from 'react';
import { Clapperboard } from 'lucide-react';
import type { CanvasNode } from '../../types';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';
import { PREVIS_STAGE_SETTING_KEY } from '../../features/previsStage/previsStagePersistence';

interface PrevisStageNodeInlineProps {
    node: CanvasNode;
    isDark: boolean;
    onOpenPrevisStage?: (nodeId: string) => void;
}

const previewOf = (node: CanvasNode) => {
    const doc = node.settings?.[PREVIS_STAGE_SETTING_KEY] as { previewUrl?: unknown } | undefined;
    return typeof doc?.previewUrl === 'string' ? doc.previewUrl : undefined;
};

/** 预演片场节点：有封面时显示最近一次镜头画面，空态与导演台节点同一套按钮样式。 */
export const PrevisStageNodeInline: React.FC<PrevisStageNodeInlineProps> = ({ node, isDark, onOpenPrevisStage }) => {
    useUiLanguage();
    const preview = previewOf(node);
    const open = (event: React.MouseEvent) => { event.stopPropagation(); onOpenPrevisStage?.(node.id); };
    const buttonClass = isDark
        ? 'px-4 py-2 rounded-lg text-xs font-medium transition-colors cursor-pointer border bg-black/40 backdrop-blur text-zinc-100 border-zinc-500 hover:bg-zinc-800/80'
        : 'px-4 py-2 rounded-lg text-xs font-medium transition-colors cursor-pointer bg-black hover:bg-[#1f1f1f] text-white';
    return (
        <div className={`relative flex h-full min-h-0 w-full flex-col items-center justify-center overflow-hidden rounded-2xl ${isDark ? 'bg-[#1f1f1f]' : 'bg-white'}`}
            onDoubleClick={open}>
            {preview ? <img src={preview} alt="" draggable={false} className="absolute inset-0 h-full w-full object-cover" /> : null}
            {preview ? <div className="absolute inset-0 bg-black/25" /> : <Clapperboard size={28} strokeWidth={1} className="mb-3 text-zinc-500" />}
            <button type="button" onClick={open} onMouseDown={e => e.stopPropagation()} className={`relative ${buttonClass}`}>
                {preview ? tUi('打开预演片场') : tUi('进入预演片场')}
            </button>
            {preview ? null : (
                <div className="mt-2 text-center text-[10px] text-zinc-500">
                    <div>{tUi('搭建场景，预演镜头')}</div>
                    <div>{tUi('对话布置人物、动线与机位，导出画面到画布')}</div>
                </div>
            )}
        </div>
    );
};
