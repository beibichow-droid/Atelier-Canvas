import React, { useEffect, useMemo, useRef } from 'react';
import {
  AudioLines,
  Bot,
  Clapperboard,
  Eye,
  FileText,
  Text,
  Film,
  Layout,
  Music,
  Palette,
  Save,
  Scissors,
  Table,
  Upload,
  Video,
} from 'lucide-react';
import type { QuickConnectOption } from '../../config/quickConnectConfig';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


interface ConnectionDialProps {
  visible: boolean;
  nodeId: string;
  direction: 'output' | 'input';
  options: QuickConnectOption[];
  onSelect: (option: QuickConnectOption) => void;
  onClose: () => void;
  isDark?: boolean;
}

const NODE_TYPE_META: Record<
  string,
  { icon: React.ElementType; name: string; description: string }
> = {
  'text-node': { icon: Text, name: '文本', description: '脚本、广告词、品牌文案' },
  'input-image': { icon: Upload, name: '上传', description: '上传音视频与图片素材' },
  'gen-image': { icon: Palette, name: 'AI 绘画', description: '生成或编辑图片' },
  'gen-video': { icon: Film, name: 'AI 视频', description: '生成视频与动态画面' },
  'motion-control': { icon: Film, name: '动作迁移', description: '迁移动作与镜头运动' },
  'virtual-try-on': { icon: Film, name: '商品合图', description: '把服装、产品或多张参考图，合到人物画面上' },
  'video-relight': { icon: Film, name: '光照重置', description: '用参考图重置视频光照或风格' },
  'custom-agent': { icon: Bot, name: 'Agent', description: '添加智能处理节点' },
  preview: { icon: Eye, name: '预览与拼图', description: '查看上游生成结果，支持拼图' },
  'local-save': { icon: Save, name: '指定保存', description: '将结果保存到本地' },
  'video-input': { icon: Video, name: '视频', description: '导入视频素材' },
  'video-analyze': { icon: Scissors, name: '视频分析', description: '提取镜头与内容信息' },
  'shot-breakdown': { icon: Clapperboard, name: '逐帧拉片', description: '拆解风格、运镜与音频' },
  'script-parse': { icon: FileText, name: '脚本解析', description: '拆解剧本镜头、资产与提示词' },
  'storyboard-node': { icon: Layout, name: '分镜视表', description: '组织分镜与镜头结构' },
  'storyboard-chart-node': { icon: Layout, name: '分镜图表', description: '生成分镜图表' },
  'gen-music': { icon: Music, name: 'AI 音乐', description: '生成配乐与音乐' },
  'gen-speech': { icon: AudioLines, name: 'AI 语音', description: '旁白、TTS 与 Seed Audio 音频生成' },
  'table-editor-node': { icon: Table, name: '表格', description: '编辑结构化表格' },
  'inpaint-crop': { icon: Scissors, name: '局部重绘', description: '裁剪并重绘局部区域' },
};

export const ConnectionDial: React.FC<ConnectionDialProps> = ({
  visible,
  nodeId,
  direction,
  options,
  onSelect,
  onClose,
  isDark = true,
}) => {
    useUiLanguage();
  const menuRef = useRef<HTMLDivElement>(null);
  const resolvedOptions = useMemo(
    () => options.map((option) => ({
      option,
      meta: NODE_TYPE_META[option.type] ?? {
        icon: FileText,
        name: option.label,
        description: '添加并自动连接新节点',
      },
    })),
    [options],
  );

  useEffect(() => {
    if (!visible) return;
    const handlePointerDown = (event: PointerEvent) => {
      if (!menuRef.current?.contains(event.target as Node)) onClose();
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('pointerdown', handlePointerDown, true);
    window.addEventListener('keydown', handleKeyDown, true);
    return () => {
      window.removeEventListener('pointerdown', handlePointerDown, true);
      window.removeEventListener('keydown', handleKeyDown, true);
    };
  }, [visible, onClose]);

  if (!visible || resolvedOptions.length === 0) return null;

  return (
    <div
      ref={menuRef}
      data-connection-dial-node={nodeId}
      className={`qiaodoumayi-context-menu absolute top-1/2 z-[245] w-[260px] overflow-hidden rounded-2xl border p-1.5 shadow-2xl ${
        isDark
          ? 'border-white/10 bg-[#202020]/95 text-zinc-100'
          : 'border-zinc-200 bg-white/[0.96] text-zinc-900'
      }`}
      style={
        direction === 'input'
          ? { right: 'calc(100% + 50px)', transformOrigin: 'right center' }
          : { left: 'calc(100% + 50px)', transformOrigin: 'left center' }
      }
      role="menu"
      aria-label={direction === 'input' ? tUi("添加上游节点") : tUi("添加下游节点")}
      onMouseDown={(event) => event.stopPropagation()}
      onClick={(event) => event.stopPropagation()}
    >
      <div className="flex items-center justify-between px-2.5 pb-1.5 pt-1 text-[12px]">
        <span className={isDark ? 'text-zinc-400' : 'text-zinc-500'}>{tUi("添加上下文")}</span>
        <span className={`rounded-full px-1.5 py-0.5 text-[10px] ${isDark ? 'bg-white/5 text-zinc-500' : 'bg-zinc-100 text-zinc-500'}`}>
          {direction === 'input' ? tUi("上游") : tUi("下游")}
        </span>
      </div>

      <div className="max-h-[292px] space-y-0.5 overflow-y-auto">
        {resolvedOptions.map(({ option, meta }) => {
          const Icon = meta.icon;
          return (
            <button
              key={`${direction}-${option.type}`}
              type="button"
              role="menuitem"
              className={`group flex w-full items-center gap-2.5 rounded-xl px-2 py-2 text-left transition-colors duration-150 ${
                isDark ? 'hover:bg-white/10 focus-visible:bg-white/10' : 'hover:bg-zinc-100 focus-visible:bg-zinc-100'
              }`}
              onMouseDown={(event) => event.stopPropagation()}
              onClick={() => onSelect(option)}
            >
              <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${
                isDark ? 'bg-white/[0.055] text-zinc-300' : 'bg-zinc-100 text-zinc-600'
              }`}>
                <Icon size={17} strokeWidth={1.7} />
              </span>
              <span className="min-w-0">
                <span className="block truncate text-[13px] font-medium">{meta.name || option.label}</span>
                <span className={`block truncate pt-0.5 text-[11px] ${isDark ? 'text-zinc-500' : 'text-zinc-500'}`}>
                  {meta.description}
                </span>
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
};
