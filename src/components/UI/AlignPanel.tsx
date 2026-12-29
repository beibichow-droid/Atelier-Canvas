// 画布节点对齐面板（轻量）- 快捷键 ` 切换

import React, { useEffect, useState } from 'react';
import {
  AlignStartVertical,
  AlignCenterVertical,
  AlignEndVertical,
  AlignStartHorizontal,
  AlignCenterHorizontal,
  AlignEndHorizontal,
  Space,
  X,
} from 'lucide-react';
import type { AlignMode } from '../../utils/canvasAlignment';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


interface AlignPanelProps {
  isDark: boolean;
  onAlign: (mode: AlignMode) => void;
  /** 受控可见性：由父组件（如侧边栏按钮或按 ` 键）控制 */
  visible?: boolean;
  onVisibleChange?: (visible: boolean) => void;
}

const BASIC_ALIGN: { mode: AlignMode; label: string; icon: React.ReactNode }[] = [
  { mode: 'align-left', label: '左对齐', icon: <AlignStartVertical className="w-3.5 h-3.5" /> },
  { mode: 'align-center-x', label: '水平居中', icon: <AlignCenterVertical className="w-3.5 h-3.5" /> },
  { mode: 'align-right', label: '右对齐', icon: <AlignEndVertical className="w-3.5 h-3.5" /> },
  { mode: 'align-top', label: '顶对齐', icon: <AlignStartHorizontal className="w-3.5 h-3.5" /> },
  { mode: 'align-center-y', label: '垂直居中', icon: <AlignCenterHorizontal className="w-3.5 h-3.5" /> },
  { mode: 'align-bottom', label: '底对齐', icon: <AlignEndHorizontal className="w-3.5 h-3.5" /> },
];

const DISTRIBUTE_ALIGN: { mode: AlignMode; label: string; icon: React.ReactNode }[] = [
  { mode: 'distribute-horizontal', label: '水平等间距', icon: <Space className="w-3.5 h-3.5" /> },
  { mode: 'distribute-vertical', label: '垂直等间距', icon: <Space className="w-3.5 h-3.5 rotate-90" /> },
  { mode: 'distribute-horizontal-top', label: '水平分布+顶对齐', icon: <AlignStartHorizontal className="w-3.5 h-3.5" /> },
  { mode: 'distribute-horizontal-center-y', label: '水平分布+垂直居中', icon: <AlignCenterHorizontal className="w-3.5 h-3.5" /> },
  { mode: 'distribute-horizontal-bottom', label: '水平分布+底对齐', icon: <AlignEndHorizontal className="w-3.5 h-3.5" /> },
  { mode: 'distribute-vertical-left', label: '垂直分布+左对齐', icon: <AlignStartVertical className="w-3.5 h-3.5" /> },
  { mode: 'distribute-vertical-center-x', label: '垂直分布+水平居中', icon: <AlignCenterVertical className="w-3.5 h-3.5" /> },
  { mode: 'distribute-vertical-right', label: '垂直分布+右对齐', icon: <AlignEndVertical className="w-3.5 h-3.5" /> },
];

export const AlignPanel: React.FC<AlignPanelProps> = ({ isDark, onAlign, visible: controlledVisible, onVisibleChange }) => {
    useUiLanguage();
  const [internalVisible, setInternalVisible] = useState(false);
  const isControlled = controlledVisible !== undefined && onVisibleChange !== undefined;
  const visible = isControlled ? controlledVisible : internalVisible;
  const setVisible = isControlled ? onVisibleChange : setInternalVisible;

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key !== '`' && e.key !== '~') return;
      const t = e.target as Node | null;
      if (t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement || t instanceof HTMLSelectElement) return;
      if (t instanceof HTMLElement && t.isContentEditable) return;
      e.preventDefault();
      if (isControlled && onVisibleChange) {
        onVisibleChange(!Boolean(controlledVisible));
      } else {
        setInternalVisible((prev) => !prev);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isControlled, onVisibleChange, controlledVisible]);

  if (!visible) return null;

  const panelCls = isDark
    ? 'bg-zinc-900/70 text-zinc-100 ring-1 ring-white/10'
    : 'bg-white/80 text-zinc-800 ring-1 ring-black/[0.06]';
  const headBorder = isDark ? 'border-white/10' : 'border-black/[0.06]';
  const segBg = isDark ? 'bg-white/[0.04]' : 'bg-black/[0.03]';
  const btnCls = isDark
    ? 'text-zinc-400 hover:bg-white/10 hover:text-white'
    : 'text-zinc-500 hover:bg-white hover:text-zinc-900 hover:shadow-sm';
  const labelCls = isDark ? 'text-zinc-500' : 'text-zinc-400';
  const closeCls = isDark
    ? 'text-zinc-500 hover:bg-white/10 hover:text-white'
    : 'text-zinc-400 hover:bg-black/5 hover:text-zinc-900';

  return (
    <div
      className={`fixed top-20 right-8 z-[9998] rounded-[20px] backdrop-blur-2xl w-[300px] ${panelCls}`}
    >
      {/* 标题栏 */}
      <div className={`flex items-center justify-between px-4 h-12 border-b ${headBorder}`}>
        <span className="text-sm font-semibold tracking-tight">{tUi("节点对齐")}</span>
        <button
          type="button"
          onClick={() => setVisible(false)}
          className={`flex items-center justify-center w-7 h-7 rounded-lg transition-colors ${closeCls}`}
          aria-label={tUi("关闭")}
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="p-3 space-y-4">
        {/* 基础对齐 — 分段式图标行 */}
        <div className="space-y-2">
          <div className={`text-[11px] font-medium ${labelCls}`}>{tUi("基础对齐")}</div>
          <div className={`grid grid-cols-6 gap-0.5 p-1 rounded-xl ${segBg}`}>
            {BASIC_ALIGN.map(({ mode, label, icon }) => (
              <button
                key={mode}
                type="button"
                onClick={() => onAlign(mode)}
                className={`flex items-center justify-center h-9 rounded-lg transition-all ${btnCls}`}
                title={label}
                aria-label={label}
              >
                {icon}
              </button>
            ))}
          </div>
        </div>

        {/* 分布 & 组合对齐 — 文字行列表 */}
        <div className="space-y-2">
          <div className={`text-[11px] font-medium ${labelCls}`}>{tUi("分布对齐")}</div>
          <div className="grid grid-cols-2 gap-1">
            {DISTRIBUTE_ALIGN.map(({ mode, label, icon }) => (
              <button
                key={mode}
                type="button"
                onClick={() => onAlign(mode)}
                className={`flex items-center gap-2 px-2.5 h-9 rounded-lg transition-all ${btnCls}`}
                title={label}
              >
                <span className="shrink-0">{icon}</span>
                <span className="text-[11px] truncate">{label}</span>
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className={`px-4 pb-3.5 text-[10px] ${labelCls}`}>
        {tUi("框选 ≥2 个节点后可对齐 · 按 ` 关闭")}
      </div>
    </div>
  );
};
