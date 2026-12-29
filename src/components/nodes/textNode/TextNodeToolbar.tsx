import React, { useEffect, useRef, useState } from 'react';
import { Bold, Copy, Italic, List as ListIcon, ListOrdered, Maximize2, Minimize2, Minus, Pilcrow } from 'lucide-react';
import { canvasCapsuleToolbarClass, canvasFloatToolbarDividerClass } from '../../../utils/selectionFrameStyles';
import { CanvasPinTrigger } from '../../Canvas/pin/CanvasPinTrigger';
import type { TextToolbarAction, TextToolbarState } from './textNodeRichText';
import { tUi, useUiLanguage } from '../../../i18n/uiLanguage';


/** qiaodomayi t4e：色板圆点用较亮 swatch，写入节点的是 appliedValue */
const TEXT_NODE_BACKGROUND_COLORS = [
    { label: '默认', value: '', swatch: '' },
    { label: '深红', value: '#372626', swatch: '#964243' },
    { label: '棕色', value: '#33281D', swatch: '#834915' },
    { label: '橄榄', value: '#363323', swatch: '#8F8030' },
    { label: '绿色', value: '#253027', swatch: '#3D7344' },
    { label: '青色', value: '#233033', swatch: '#337282' },
    { label: '蓝色', value: '#222933', swatch: '#2B5284' },
    { label: '紫色', value: '#312434', swatch: '#763886' },
];

interface TextNodeToolbarProps {
    isDark: boolean;
    isFullscreen: boolean;
    backgroundColor: string;
    activeState: TextToolbarState;
    onAction: (action: TextToolbarAction) => void;
    onBackgroundColorChange: (color: string) => void;
    /** 点击背景色入口圆钮时（打开/切换色板前） */
    onBackgroundColorButtonClick?: () => void;
    onCopy: () => void;
    onToggleFullscreen: () => void;
    nodeId?: string;
    colorPins?: readonly string[];
}

/** qiaodomayi 标题工具使用的是 H1/H2/H3 线框图标，而不是普通字符标签。 */
const TextToolbarHeadingIcon: React.FC<{ level: 1 | 2 | 3 }> = ({ level }) => {
    useUiLanguage();
    const levelPath =
        level === 1
            ? 'M19 18v-8l-2 2'
            : level === 2
                ? 'M17 12a2 2 0 1 1 4 0c0 .591 -.417 1.318 -.816 1.858l-3.184 4.143l4 0'
                : 'M19 14a2 2 0 1 0 -2 -2M17 16a2 2 0 1 0 2 -2';

    return (
        <svg
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
        >
            <path d={levelPath} />
            <path d="M4 6v12M12 6v12M11 18h2M3 18h2M4 12h8M3 6h2M11 6h2" />
        </svg>
    );
};

export const TextNodeToolbar: React.FC<TextNodeToolbarProps> = ({
    isDark,
    isFullscreen,
    backgroundColor,
    activeState,
    onAction,
    onBackgroundColorChange,
    onBackgroundColorButtonClick,
    onCopy,
    onToggleFullscreen,
    nodeId,
    colorPins,
}) => {
    useUiLanguage();
    const [showBackgroundPalette, setShowBackgroundPalette] = useState(false);
    const paletteGroupRef = useRef<HTMLDivElement | null>(null);
    // 点击色板外部时收起，避免色板常驻
    useEffect(() => {
        if (!showBackgroundPalette) return;
        const onDown = (e: MouseEvent) => {
            if (!paletteGroupRef.current?.contains(e.target as Node)) setShowBackgroundPalette(false);
        };
        document.addEventListener('mousedown', onDown, true);
        return () => document.removeEventListener('mousedown', onDown, true);
    }, [showBackgroundPalette]);
    /** hover/active：对齐侧边 .sketch-toolbar-item 凹面径向玻璃圆 */
    // qiaodomayi 的浮动文字工具栏：48px 外壳 + 40px 等大的按钮点击区。
    // 全屏时使用 Word 风格：方形小按钮、圆角矩形高亮、扁平工具条
    const buttonClass = isFullscreen
        ? `text-node-word-toolbar-btn h-8 w-8 rounded-md inline-flex items-center justify-center text-xs transition-colors ${
              isDark ? 'text-zinc-300 hover:bg-white/10 hover:text-white' : 'text-zinc-700 hover:bg-zinc-200/80'
          }`
        : 'text-node-rich-toolbar-btn h-10 w-10 p-2 inline-flex items-center justify-center text-xs';
    const activeClass = isFullscreen
        ? isDark ? ' !bg-white/15 !text-white ring-1 ring-white/20' : ' !bg-sky-100 !text-sky-700 ring-1 ring-sky-300'
        : ' text-node-rich-toolbar-btn--active';
    const actionButtonClass = (active: boolean) =>
        `${buttonClass}${active ? activeClass : ''}`;
    const dividerClass = isFullscreen
        ? `mx-1 h-5 w-px ${isDark ? 'bg-white/15' : 'bg-zinc-300'}`
        : canvasFloatToolbarDividerClass(isDark);
    const groupClass = 'flex items-center gap-[2px]';

    return (
        <div
            data-canvas-pin-toolbar=""
            data-canvas-float-toolbar=""
            className={isFullscreen
                ? `text-node-rich-toolbar text-node-word-toolbar input-node-fast-tooltip pointer-events-auto relative flex max-w-full flex-wrap items-center justify-center gap-1 px-1 py-0.5 !overflow-visible ${
                      isDark ? 'input-node-fast-tooltip--dark' : 'input-node-fast-tooltip--light'
                  }`
                : `text-node-rich-toolbar input-node-fast-tooltip pointer-events-auto relative flex h-12 items-center gap-1 p-1 !overflow-visible ${canvasCapsuleToolbarClass(isDark)} ${
                      isDark ? 'text-node-rich-toolbar--dark input-node-fast-tooltip--dark' : 'text-node-rich-toolbar--light input-node-fast-tooltip--light'
                  }`}
            onMouseDown={(e) => {
                e.preventDefault();
                e.stopPropagation();
            }}
        >
            <div ref={paletteGroupRef} className={`${groupClass} relative`}>
                <button
                    type="button"
                    className={buttonClass}
                    title={tUi("背景颜色")}
                    onMouseDown={(e) => {
                        // 与其它格式按钮一致：必须用 mousedown。
                        // 外层 onMouseDownCapture 会 restore 选中并触发重渲染，
                        // 若等 click，DOM 可能已替换导致点击丢失。
                        e.preventDefault();
                        e.stopPropagation();
                        onBackgroundColorButtonClick?.();
                        setShowBackgroundPalette((prev) => !prev);
                    }}
                >
                    <span
                        className={`h-5 w-5 rounded-full border ${
                            isDark ? 'border-white/30' : 'border-zinc-300'
                        }`}
                        style={{ backgroundColor: backgroundColor || (isDark ? '#ffffff' : '#f4f4f5') }}
                    />
                </button>
                {showBackgroundPalette ? (
                    <div
                        className="text-node-color-palette absolute left-1/2 top-full z-[10000] mt-2 -translate-x-1/2"
                        onMouseDown={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                        }}
                    >
                        {TEXT_NODE_BACKGROUND_COLORS.map((item) => (
                            <button
                                key={item.label}
                                type="button"
                                title={tUi(item.label)}
                                className={`relative h-6 w-6 rounded-full border border-white/20 transition-transform hover:scale-110 ${
                                    backgroundColor === item.value ? 'ring-2 ring-white/70' : ''
                                }`}
                                style={{
                                    backgroundColor: item.swatch || (isDark ? '#f4f4f5' : '#ffffff'),
                                }}
                                onMouseDown={(e) => {
                                    e.preventDefault();
                                    e.stopPropagation();
                                    onBackgroundColorChange(item.value);
                                    setShowBackgroundPalette(false);
                                }}
                            >
                                {!item.value ? (
                                    <span className={`pointer-events-none absolute inset-0 m-auto h-[1.5px] w-4 rotate-45 ${isDark ? 'bg-white/50' : 'bg-black/40'}`} />
                                ) : null}
                            </button>
                        ))}
                    </div>
                ) : null}
            </div>
            {isFullscreen ? (
                <>
            <span data-toolbar-divider="" className={dividerClass} />
            <div className={groupClass}>
            {(['heading1', 'heading2', 'heading3'] as const).map((action, index) => (
                <button
                    key={action}
                    type="button"
                    className={actionButtonClass(activeState.block === action)}
                    title={tUi("标题 {0}", index + 1)}
                    onMouseDown={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        onAction(action);
                    }}
                >
                    <TextToolbarHeadingIcon level={(index + 1) as 1 | 2 | 3} />
                </button>
            ))}
            <button
                type="button"
                className={actionButtonClass(activeState.block === 'paragraph')}
                title={tUi("正文")}
                onMouseDown={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    onAction('paragraph');
                }}
            >
                <Pilcrow size={18} />
            </button>
            </div>
            <span data-toolbar-divider="" className={dividerClass} />
            <div className={groupClass}>
            <button
                type="button"
                className={actionButtonClass(activeState.bold)}
                title={tUi("粗体")}
                onMouseDown={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    onAction('bold');
                }}
            >
                <Bold size={isFullscreen ? 16 : 18} />
            </button>
            <button
                type="button"
                className={actionButtonClass(activeState.italic)}
                title={tUi("斜体")}
                onMouseDown={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    onAction('italic');
                }}
            >
                <Italic size={isFullscreen ? 16 : 18} />
            </button>
            <button
                type="button"
                className={actionButtonClass(activeState.bulletList)}
                title={tUi("无序列表")}
                onMouseDown={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    onAction('bulletList');
                }}
            >
                <ListIcon size={18} />
            </button>
            <button
                type="button"
                className={actionButtonClass(activeState.numberedList)}
                title={tUi("有序列表")}
                onMouseDown={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    onAction('numberedList');
                }}
            >
                <ListOrdered size={18} />
            </button>
            <button
                type="button"
                className={buttonClass}
                title={tUi("分割线")}
                onMouseDown={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    onAction('divider');
                }}
            >
                <Minus size={18} />
            </button>
            </div>
                </>
            ) : null}
            <span data-toolbar-divider="" className={dividerClass} />
            <div className={groupClass}>
            {nodeId ? (
                <CanvasPinTrigger
                    nodeIds={[nodeId]}
                    pins={colorPins}
                    isDark={isDark}
                    size="compact"
                    className={isFullscreen ? buttonClass : 'text-node-rich-toolbar-btn h-10 w-10 inline-flex items-center justify-center'}
                />
            ) : null}
            <button type="button" className={buttonClass} title={tUi("复制全部")}
                onMouseDown={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    onCopy();
                }}
                onClick={(e) => {
                    if (e.detail === 0) onCopy();
                }}
            >
                <Copy size={18} />
            </button>
            <button
                type="button"
                className={buttonClass}
                title={isFullscreen ? tUi("退出全屏") : tUi("全屏")}
                onMouseDown={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    onToggleFullscreen();
                }}
                onClick={(e) => {
                    if (e.detail === 0) onToggleFullscreen();
                }}
            >
                {isFullscreen ? <Minimize2 size={18} /> : <Maximize2 size={18} />}
            </button>
            </div>
        </div>
    );
};
