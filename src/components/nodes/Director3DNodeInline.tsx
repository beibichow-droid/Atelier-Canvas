import React from 'react';
import type { CanvasNode } from '../../types';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


interface Director3DNodeInlineProps {
    node: CanvasNode;
    isDark: boolean;
    onOpenDirector3D?: (nodeId: string) => void;
}

/** 空态配色、尺寸与说明文案布局与图片输入节点一致 */
const directorOpenButtonClass = (isDark: boolean) =>
    isDark
        ? 'px-4 py-2 rounded-lg text-xs font-medium transition-colors cursor-pointer border bg-transparent text-zinc-100 border-zinc-500 hover:bg-zinc-800/60'
        : 'px-4 py-2 rounded-lg text-xs font-medium transition-colors cursor-pointer bg-black hover:bg-[#1f1f1f] text-white';

export const Director3DNodeInline: React.FC<Director3DNodeInlineProps> = ({ node, isDark, onOpenDirector3D }) => { useUiLanguage(); return ((
    <div
        className={`flex h-full min-h-0 w-full flex-col items-center justify-center overflow-hidden rounded-2xl ${
            isDark ? 'bg-[#1f1f1f]' : 'bg-white'
        }`}
    >
        <button
            type="button"
            onClick={(e) => {
                e.stopPropagation();
                onOpenDirector3D?.(node.id);
            }}
            onMouseDown={(e) => e.stopPropagation()}
            className={directorOpenButtonClass(isDark)}
        >
            {tUi("打开")}</button>
        <div className={`mt-2 text-center text-[10px] ${isDark ? 'text-zinc-500' : 'text-zinc-500'}`}>
            <div>{node.settings?.smartBuild ? tUi("一句话搭建 3D 场景") : tUi("点击进入全屏 3D 导演台")}</div>
            <div>{node.settings?.smartBuild ? tUi("打开后可继续编辑、取景与截图") : tUi("支持角色摆位与多机位取景")}</div>
        </div>
    </div>
)); };
