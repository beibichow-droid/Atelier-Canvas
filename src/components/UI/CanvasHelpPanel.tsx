import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Heart, X } from 'lucide-react';
import { SponsorThanksModal } from './SponsorThanksModal';
import xiaohongshuLogo from '../../assets/social-logos/xiaohongshu.svg';
import douyinLogo from '../../assets/social-logos/douyin.svg';
import bilibiliLogo from '../../assets/social-logos/bilibili.svg';
import afdianLogo from '../../assets/social-logos/afdian.svg';
import xLogo from '../../assets/social-logos/x.svg';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';
import {
    canvasModLabel,
    gestureKeyLabels,
    useCanvasInteractionBindings,
} from '../../app/canvasInteraction/canvasInteractionProfile';


const AUTHOR_HOME_LINKS = [
  { label: '小红书', href: 'https://xhslink.com/m/e0jgZ9LypR', logo: xiaohongshuLogo },
  { label: '抖音', href: 'https://v.douyin.com/x5s8oIPVBk4', logo: douyinLogo },
  { label: 'B站', href: 'https://space.bilibili.com/28347006?spm_id_from=333.1007.0.0', logo: bilibiliLogo },
  { label: 'X', href: 'https://x.com/XinLanZhen5591', logo: xLogo, invertOnLight: true },
  { label: '爱发电', href: 'https://afdian.com/a/ZhengXinLan', logo: afdianLogo },
] as const;

type HelpTab = 'global' | 'canvas' | 'file' | 'tools' | 'tutorial';

const HELP_TABS: { id: HelpTab; label: string }[] = [
  { id: 'global', label: '全局' },
  { id: 'canvas', label: '画布' },
  { id: 'file', label: '文件' },
  { id: 'tools', label: '工具' },
  { id: 'tutorial', label: '教程' },
];

/** 教程托管在独立仓库（GitHub Pages），不随应用打包 */
const TUTORIAL_BASE = 'https://zhengxinlan1995-code.github.io/Atelier-/';

interface TutorialEntry {
  id: string;
  title: string;
  path: string;
  minutes?: number;
}

/** 远程 index.json 读取失败时的兜底列表 */
const FALLBACK_TUTORIALS: TutorialEntry[] = [
  { id: '01-home-basics', title: '主页与基础设置', path: '01-home-basics/index.html', minutes: 1.5 },
  { id: '02-projects-oss', title: '项目库与 OSS 图床', path: '02-projects-oss/index.html', minutes: 2 },
  { id: '03-storage', title: '缓存与下载目录', path: '03-storage/index.html', minutes: 1.5 },
  { id: '04-platform-keys', title: '平台 Key 同步', path: '04-platform-keys/index.html', minutes: 2 },
  { id: '05-canvas-features', title: '画布功能设置', path: '05-canvas-features/index.html', minutes: 3 },
];

interface CanvasHelpPanelProps {
  isDark: boolean;
  /** 兼容旧宿主：居中弹层后不再用于底边抬高 */
  leftToolbarDock?: 'side' | 'bottom';
  isExpanded: boolean;
  onClose?: () => void;
}

interface HelpItem {
  label: string;
  keys: string;
  /** 补充用法；快捷键本身放在 keys */
  note?: string;
}

const isMacPlatform = typeof navigator !== 'undefined' && (
  navigator.platform.toLowerCase().includes('mac') ||
  navigator.userAgent.toLowerCase().includes('mac')
);

const mod = isMacPlatform ? '⌘' : 'Ctrl';
const shift = isMacPlatform ? '⇧' : 'Shift';

function chunkColumns<T>(items: T[], columnCount: number): T[][] {
  const perCol = Math.ceil(items.length / columnCount);
  return Array.from({ length: columnCount }, (_, index) => items.slice(index * perCol, (index + 1) * perCol));
}

export const CANVAS_OPERATION_HINTS: HelpItem[] = [
  { label: '拖动画布', keys: '左键空白 / 中键' },
  { label: '缩放', keys: '滚轮 / 双指捏合' },
  { label: '创建节点', keys: '双击画布' },
  { label: '拖动节点', keys: '左键按住' },
  { label: '取消选中', keys: '点击空白' },
  { label: '框选', keys: `${mod}+拖动` },
  { label: '多选', keys: `${mod}+点击` },
  { label: '框选到对话', keys: `${mod}+框选` },
  { label: '连接', keys: '从「+」拖出' },
  { label: '批量连接', keys: `${shift}+多选 / 框选后「+」` },
  { label: '打组', keys: '框选后点打组' },
  { label: '折叠', keys: '框选后点折叠' },
  { label: '整理', keys: '框选后点整理' },
  { label: '节点对齐', keys: '`' },
  { label: '画布导航', keys: 'T' },
  { label: '涂鸦选择', keys: 'V' },
  { label: '涂鸦画笔', keys: 'B' },
  { label: '涂鸦橡皮', keys: 'E' },
  { label: '笔刷粗细', keys: '按住 + / −' },
  { label: '播放 / 暂停', keys: '空格' },
  { label: '快进 / 快退', keys: '← →' },
  { label: '大图翻页', keys: '← →' },
  { label: '关闭', keys: 'Esc' },
];

const HELP_ITEMS: Record<HelpTab, HelpItem[]> = {
  global: [
    { label: '撤销', keys: `${mod}+Z` },
    { label: '重做', keys: `${mod}+${shift}+Z` },
    { label: '复制', keys: `${mod}+C`, note: '有选中文字时复制文字，否则复制节点' },
    { label: '粘贴', keys: `${mod}+V`, note: '节点贴到鼠标位置；剪贴板是图片或视频时作为素材' },
    { label: '粘贴节点', keys: `${mod}+${shift}+V`, note: '剪贴板里是图片时，仍粘贴上次复制的节点' },
    { label: '删除', keys: isMacPlatform ? 'Delete' : 'Del', note: '删除选中节点、连线，或折叠的叠卡' },
    { label: '快速复制', keys: 'Alt+拖拽' },
    { label: '语音输入', keys: '长按 V', note: '先选中带提示词的节点；再按一次 V 结束' },
    { label: '开始生成', keys: `${mod}+Enter`, note: '在绘画、视频或改图的提示词里' },
    { label: '关闭', keys: 'Esc' },
  ],
  canvas: CANVAS_OPERATION_HINTS,
  file: [
    { label: '保存项目', keys: `${mod}+S`, note: '按当前项目名写入项目管理' },
    { label: '另存为', keys: '项目管理', note: '左侧「项目管理」里另存一份' },
    { label: '保存选区', keys: '框选后右键', note: '保存当前选取工作流' },
    { label: '导出项目', keys: '左侧工具栏' },
    { label: '导入工作流', keys: '左侧工具栏' },
    { label: '粘贴素材', keys: `${mod}+V`, note: '空白处新建上传节点；选中图片或视频节点则写入该节点' },
    { label: '素材', keys: '框选工具条', note: '把选中的图片、视频或音频存进素材库' },
    { label: '下载', keys: '节点顶栏 / 组工具条' },
  ],
  tools: [
    { label: '文本', keys: '左侧栏', note: '在画布上拖出一块区域后直接输入' },
    { label: '涂鸦', keys: '左侧栏', note: '空白处拖拽手绘。V 选择笔迹，B 画笔，E 橡皮；按住 + / − 改粗细' },
    { label: '上传', keys: '双击画布', note: `放入图片、视频或音频。选中节点后可用 ${mod}+V 替换内容` },
    { label: '绘画 / 视频', keys: '双击画布', note: `写提示词后 ${mod}+Enter 生成。从节点「+」拖线接入参考图` },
    { label: '音频', keys: '双击画布', note: '生成语音、音乐或音效' },
    { label: '连接', keys: '节点「+」', note: `拖到目标松手。${shift} 多选或框选后，从「+」一次连出多条` },
    { label: '图片工具', keys: '选中图片', note: '顶栏可改图、裁剪、调角度、高清放大；双击进入全屏' },
    { label: '剪辑时间线', keys: '更多工具', note: '空格播放。B 或 C 在播放头切开；I / Q 设入点，O / W 设出点' },
    { label: '节点对齐', keys: '`', note: '选中至少两个节点后，做对齐或等间距' },
    { label: '画布导航', keys: 'T', note: '小地图看全局位置，点击可跳转' },
    { label: '生成历史', keys: '左侧栏', note: '回看已经生成的图片和视频' },
    { label: '个人记忆', keys: '知序', note: '在头像菜单的知序里查看和编辑' },
    { label: '提示词 @', keys: '@', note: '在绘画或视频提示词里提及素材' },
  ],
  tutorial: [],
};

/** 教程页：读取远程列表，选中后用沙箱 iframe 播放 */
const TutorialView: React.FC<{ isDark: boolean }> = ({ isDark }) => {
  const [list, setList] = useState<TutorialEntry[]>(FALLBACK_TUTORIALS);
  const [current, setCurrent] = useState<TutorialEntry | null>(null);

  useEffect(() => {
    let alive = true;
    fetch(`${TUTORIAL_BASE}index.json`, { cache: 'no-cache' })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (alive && Array.isArray(data?.tutorials) && data.tutorials.length) setList(data.tutorials);
      })
      .catch(() => {});
    return () => { alive = false; };
  }, []);

  if (current) {
    return (
      <div className="flex flex-col gap-2">
        <button
          type="button"
          onClick={() => setCurrent(null)}
          className={`self-start text-[12px] ${isDark ? 'text-zinc-400 hover:text-zinc-200' : 'text-zinc-500 hover:text-zinc-800'}`}
        >
          ← {tUi('返回教程列表')}
        </button>
        <iframe
          title={current.title}
          src={`${TUTORIAL_BASE}${current.path}?t=${Date.now()}`}
          sandbox="allow-scripts allow-same-origin"
          allow="autoplay"
          className="aspect-video w-full rounded-xl border-0 bg-black"
        />
      </div>
    );
  }

  return (
    <div className="grid grid-cols-4 gap-2.5 py-1">
      {list.map((t, i) => (
        <button
          key={t.id}
          type="button"
          onClick={() => setCurrent(t)}
          className={`group relative flex h-9 min-w-0 items-center gap-2 overflow-hidden rounded-full border pl-1.5 pr-3 text-[12.5px] transition-all hover:-translate-y-px ${
            isDark
              ? 'border-white/[0.14] bg-gradient-to-b from-white/[0.12] to-white/[0.02] text-zinc-100 shadow-[0_4px_14px_rgba(0,0,0,0.35)] hover:border-white/25'
              : 'border-zinc-200 bg-gradient-to-b from-white to-zinc-100 text-zinc-800 shadow-[0_2px_8px_rgba(0,0,0,0.08)] hover:border-zinc-300'
          }`}
        >
          {/* 顶部高光 */}
          <span className={`relative grid h-6 w-6 place-items-center rounded-full text-[11px] font-semibold ${
            isDark ? 'bg-white/[0.12] text-white' : 'bg-zinc-900 text-white'
          }`}>{i + 1}</span>
          <span className="relative min-w-0 flex-1 truncate">{tUi(t.title)}</span>
          {t.minutes && (
            <span className={`relative text-[11px] ${isDark ? 'text-zinc-400' : 'text-zinc-400'}`}>{t.minutes} {tUi('分钟')}</span>
          )}
        </button>
      ))}
    </div>
  );
};

export const CanvasHelpPanel: React.FC<CanvasHelpPanelProps> = ({
  isDark,
  isExpanded,
  onClose,
}) => {
    useUiLanguage();
  const [activeTab, setActiveTab] = useState<HelpTab>('canvas');
  const [sponsorOpen, setSponsorOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);

  const handleClose = useCallback(() => {
    const root = rootRef.current;
    const active = document.activeElement;
    if (root && active instanceof HTMLElement && root.contains(active)) {
      active.blur();
    }
    onClose?.();
  }, [onClose]);

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    if (isExpanded) {
      root.removeAttribute('inert');
      dialogRef.current?.focus({ preventScroll: true });
      return;
    }
    const active = document.activeElement;
    if (active instanceof HTMLElement && root.contains(active)) {
      active.blur();
    }
    root.setAttribute('inert', '');
  }, [isExpanded]);

  useEffect(() => {
    if (!isExpanded || !onClose) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      handleClose();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [handleClose, isExpanded, onClose]);

  const interaction = useCanvasInteractionBindings();
  const items = useMemo(() => {
    const source = HELP_ITEMS[activeTab];
    if (activeTab !== 'canvas') return source;
    const keys = gestureKeyLabels(interaction, canvasModLabel());
    return source.flatMap((item) => {
      const nextKeys = keys[item.label];
      if (nextKeys === undefined) return [item];
      if (!nextKeys) return [];
      return [{ ...item, keys: nextKeys }];
    });
  }, [activeTab, interaction]);
  const columns = useMemo(() => {
    const columnCount = activeTab === 'tools'
      ? 2
      : items.length <= 3 ? 1 : items.length <= 6 ? 2 : 3;
    return chunkColumns(items, columnCount);
  }, [activeTab, items]);

  const handleLinkClick = (e: React.MouseEvent<HTMLAnchorElement>, url: string) => {
    e.preventDefault();
    e.stopPropagation();
    void (async () => {
      try {
        const parsed = new URL(url);
        if (parsed.protocol !== 'https:' || parsed.username || parsed.password) return;
        const { openUrl } = await import('@tauri-apps/plugin-opener');
        await openUrl(parsed.href);
      } catch {
        window.open(url, '_blank', 'noopener,noreferrer');
      }
    })();
  };

  return createPortal(
    <>
      <div
        ref={rootRef}
        className="fixed inset-0 z-[300] flex items-center justify-center px-4 pointer-events-none"
        {...(isExpanded ? {} : { 'aria-hidden': true })}
      >
        {isExpanded && (
          <div
            className={`absolute inset-0 pointer-events-auto ${isDark ? 'bg-black/30' : 'bg-zinc-900/15'}`}
            onClick={handleClose}
          />
        )}

        <div
          className={`transition-all duration-300 ${
            isExpanded ? 'translate-y-0 pointer-events-auto opacity-100' : 'translate-y-full pointer-events-none opacity-0'
          }`}
        >
          <div
            className={`flex max-h-[calc(100dvh-2rem)] w-[min(960px,calc(100vw-2rem))] flex-col overflow-hidden rounded-[22px] border shadow-[0_24px_80px_rgba(0,0,0,0.45)] outline-none ${
              isDark
                ? 'bg-[#1a1a1a] border-white/[0.08]'
                : 'bg-white border-zinc-200'
            }`}
            ref={dialogRef}
            role="dialog"
            aria-modal="true"
            aria-label={tUi("帮助")}
            tabIndex={-1}
          >
            <div className="relative flex min-h-12 shrink-0 items-center justify-center px-12">
              <div className="flex flex-wrap items-center justify-center gap-x-5 gap-y-2 py-2 sm:gap-x-8">
                {HELP_TABS.map((tab) => {
                  const active = tab.id === activeTab;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setActiveTab(tab.id)}
                      className={`relative pb-2 text-[13px] transition-colors ${
                        active
                          ? isDark ? 'text-zinc-100' : 'text-zinc-900'
                          : isDark ? 'text-zinc-500 hover:text-zinc-300' : 'text-zinc-400 hover:text-zinc-700'
                      }`}
                    >
                      {tUi(tab.label)}
                      {active && (
                        <span className={`absolute bottom-0 left-1/2 h-0.5 w-5 -translate-x-1/2 rounded-full ${
                          isDark ? 'bg-white' : 'bg-zinc-900'
                        }`} />
                      )}
                    </button>
                  );
                })}
              </div>
              {onClose && (
                <button
                  type="button"
                  onClick={handleClose}
                  className={`absolute right-4 grid h-8 w-8 place-items-center rounded-md transition-colors ${
                    isDark
                      ? 'text-zinc-500 hover:bg-white/[0.06] hover:text-zinc-200'
                      : 'text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700'
                  }`}
                  title={tUi("关闭")}
                  aria-label={tUi("关闭")}
                >
                  <X size={16} />
                </button>
              )}
            </div>

            {activeTab === 'tutorial' ? (
              <div className="min-h-0 max-h-[600px] overflow-y-auto px-5 py-4 sm:px-7 sm:py-5">
                <TutorialView isDark={isDark} />
              </div>
            ) : (
            <div
              className={`grid min-h-0 max-h-[560px] grid-cols-1 overflow-y-auto px-5 py-4 sm:px-7 sm:py-5 ${columns.length === 1 ? 'mx-auto w-full max-w-sm' : columns.length === 2 ? 'md:grid-cols-2' : 'md:grid-cols-3'}`}
            >
              {columns.map((column, columnIndex) => (
                <div
                  key={columnIndex}
                  className={`min-w-0 space-y-1 md:px-4 md:first:pl-0 md:last:pr-0 ${
                    columnIndex > 0
                      ? isDark ? 'md:border-l border-white/[0.06]' : 'md:border-l border-zinc-200'
                      : ''
                  }`}
                >
                  {column.map((item) => (
                    <div key={item.label} className="flex min-h-[36px] flex-col justify-center py-1">
                      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                        <span className={`min-w-0 max-w-full break-words text-[13px] leading-5 ${isDark ? 'text-zinc-300' : 'text-zinc-700'}`}>
                          {tUi(item.label)}
                        </span>
                        <span className={`ml-auto min-w-0 max-w-full break-words text-right text-[13px] leading-5 ${isDark ? 'text-zinc-500' : 'text-zinc-400'}`}>
                          {tUi(item.keys)}
                        </span>
                      </div>
                      {item.note && (
                        <p className={`mt-0.5 text-[11px] leading-4 ${isDark ? 'text-zinc-500' : 'text-zinc-400'}`}>
                          {tUi(item.note)}
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              ))}
            </div>
            )}

            <div className={`flex shrink-0 flex-col gap-2 px-5 py-3 ${
              isDark ? 'border-t border-white/[0.06]' : 'border-t border-zinc-200'
            }`}>
              <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-2">
                <span className={`text-[11px] ${isDark ? 'text-zinc-500' : 'text-zinc-500'}`}>{tUi("作者主页")}</span>
                {AUTHOR_HOME_LINKS.map((link) => (
                  <a
                    key={link.href}
                    href={link.href}
                    onClick={(e) => handleLinkClick(e, link.href)}
                    className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap text-[11px] hover:opacity-80 transition-opacity ${
                      isDark ? 'text-zinc-300' : 'text-zinc-700'
                    }`}
                    title={tUi("点击打开主页")}
                  >
                    <img
                      src={link.logo}
                      alt=""
                      aria-hidden
                      className={`h-3.5 w-3.5 shrink-0 object-contain ${
                        'invertOnLight' in link && link.invertOnLight && !isDark ? 'invert' : ''
                      }`}
                    />
                    {tUi(link.label)}
                  </a>
                ))}
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    e.preventDefault();
                    setSponsorOpen(true);
                  }}
                  className={`
                    sponsor-heart-btn sketch-heart-btn
                    relative flex h-6 w-6 shrink-0 items-center justify-center
                    rounded-full outline-none transition-transform
                    hover:scale-105 focus-visible:ring-2 focus-visible:ring-pink-400/70
                    ${isDark ? 'sketch-heart-btn-dark' : ''}
                  `}
                  aria-label={tUi("打开赞助者感谢墙")}
                >
                  <Heart className="h-3 w-3" fill="white" stroke="none" strokeWidth={0} />
                </button>
              </div>
              <div className={`flex flex-wrap justify-center gap-x-4 gap-y-1 text-center text-[12px] font-bold leading-5 ${isDark ? 'text-white' : 'text-zinc-900'}`}>
                <span className="min-w-0 break-words">
                  {tUi("@桥豆麻衣酱 | 全平台同名 · 禁商用 · 画布免费")}</span>
                <span className="min-w-0 break-words">
                  {tUi("画布是免费的，切勿购买")}</span>
              </div>
            </div>
          </div>
        </div>
      </div>
      <SponsorThanksModal open={sponsorOpen} onClose={() => setSponsorOpen(false)} />
    </>,
    document.body,
  );
};
