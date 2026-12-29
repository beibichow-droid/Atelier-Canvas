import React from 'react';
import type { CanvasNode } from '../../types';
import { Video, Image as ImageIcon, Palette, FileSearch } from 'lucide-react';
import { getRememberedCanvasNodeMediaSrc } from '../../utils/canvasNodeMediaMemory';
import { CanvasMediaThumbShell } from './CanvasMediaThumbShell';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


const genIconClass = (isDark: boolean) => (isDark ? 'text-zinc-600' : 'text-zinc-400');

function renderTypeIcon(type: string, isDark: boolean): React.ReactNode {
    const cls = genIconClass(isDark);
    switch (type) {
        case 'gen-image':
            return <Palette size={44} strokeWidth={1.75} className={isDark ? 'text-[#8f8e87]' : 'text-[#83827d]'} />;
        case 'gen-video':
            return <Video size={44} className={cls} />;
        case 'preview':
        case 'input-image':
            return <ImageIcon className="w-8 h-8" />;
        case 'video-input':
            return <Video className="w-8 h-8" />;
        case 'video-analyze':
        case 'shot-breakdown':
            return <FileSearch className="w-8 h-8" />;
        case 'script-parse':
            return <FileSearch className="w-8 h-8" />;
        default:
            return <ImageIcon className="w-6 h-6" />;
    }
}

/** 仅显示图标占位，不显示类型文字（绘画/视频节点空态） */
const ICON_ONLY_TYPES = new Set(['gen-image', 'gen-video']);

const TYPE_LABEL: Record<string, string> = {
    preview: '预览窗口',
    'input-image': '图片输入',
    'text-node': '文字节点',
    'video-input': '视频输入',
    'video-analyze': '视频拆解',
    'shot-breakdown': '逐帧拉片',
    'script-parse': '脚本解析',
    'storyboard-node': '分镜表',
    'storyboard-chart-node': '分镜图表',
};

/**
 * 【点击闪修复】完整节点 lazy chunk 加载期间，若该媒体节点轻壳记忆了最近成功展示的缩略图
 * （canvasNodeMediaMemory，仅记录 load 成功的 URL），直接用轻壳同源 URL 兜底渲染，
 * 避免 Suspense 期间灰图标占位 + chunk 就绪后 `<img>` 重挂导致的「闪一下」。
 * 无记忆 URL 时退回原图标占位（不渲染「选择文件」等交互空态，避免误导）。
 */
const MEDIA_SHELL_FALLBACK_TYPES = new Set([
    'gen-image',
    'gen-video',
    'preview',
    'input-image',
    'video-input',
    'topaz-upscale',
    'jimeng-super-resolution',
    'fal-rembg',
    'motion-control',
    'virtual-try-on',
    'video-relight',
]);

export function NodeContentSuspenseFallback({
    node,
    isDark,
}: {
    node: CanvasNode;
    isDark: boolean;
}) {
    useUiLanguage();
    const remembered = getRememberedCanvasNodeMediaSrc(node.id);
    if (remembered.trim() && MEDIA_SHELL_FALLBACK_TYPES.has(node.type)) {
        return (
            <div className="h-full w-full">
                <CanvasMediaThumbShell
                    src={remembered}
                    isDark={isDark}
                    nodeType={node.type}
                    nodeId={node.id}
                    worldWidth={node.width}
                    worldHeight={node.height}
                />
            </div>
        );
    }

    /** 音频节点 chunk 加载期间直接渲染与 GenMusicNodeInline 空态一致的声波条，避免先闪图标占位 */
    if (node.type === 'gen-music' && !node.isGenerating) {
        return (
            <div className={`w-full h-full flex items-center justify-center rounded-2xl overflow-hidden ${isDark ? 'bg-[#1f1f1f]' : 'bg-white'}`}>
                <div className="flex items-end gap-0.5 h-6 opacity-30 pointer-events-none">
                    {[4, 7, 5, 9, 6, 8, 4, 7, 5].map((h, i) => (
                        <div key={i} className={`w-0.5 rounded-full ${isDark ? 'bg-white/50' : 'bg-zinc-500'}`} style={{ height: `${h * 3}px` }} />
                    ))}
                </div>
            </div>
        );
    }

    const icon = renderTypeIcon(node.type, isDark);
    const title = TYPE_LABEL[node.type] ?? node.type;
    const iconOnly = ICON_ONLY_TYPES.has(node.type);

    /** 占位层自身必须裁圆角：外层媒体容器为 overflow-visible，轻壳切换时不能依赖父层裁剪。 */
    const shellClass = iconOnly
        ? `w-full h-full flex flex-col items-center justify-center rounded-2xl overflow-hidden ${
              isDark ? 'bg-[#1f1f1f]' : 'bg-white'
          }`
        : `w-full h-full flex flex-col items-center justify-center gap-2 p-4 rounded-2xl overflow-hidden ${
              isDark ? 'bg-[#1f1f1f]/80 text-zinc-400' : 'bg-zinc-100 text-zinc-500'
          }`;

    return (
        <div className={shellClass}>
            <div className={iconOnly ? '' : 'opacity-40 animate-pulse'}>{icon}</div>
            {!iconOnly && <span className="text-xs font-medium truncate max-w-full">{title}</span>}
            {node.isGenerating && <span className="text-[10px] text-blue-500">{tUi("生成中...")}</span>}
        </div>
    );
}
