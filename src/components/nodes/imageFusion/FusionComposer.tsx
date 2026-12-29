import { useEffect, useRef, useState } from 'react';
import { ArrowUpRight, Brush, Check, ChevronDown, Eraser, ImagePlus, Loader2, Maximize2, MousePointer2, Redo2, Type, Undo2 } from 'lucide-react';
import { canvasFloatToolbarBtnClass, canvasFloatToolbarClass, canvasFloatToolbarDividerClass } from '../../../utils/selectionFrameStyles';
import { FUSION_ANNOTATION_COLORS, type FusionTool } from './FusionAnnotationLayer';
import { canRunFusion, FUSION_MODES, FUSION_PROMPT_MAX, FUSION_TEXT, type FusionBoard, type FusionMode } from '../../../utils/imageFusionBoard';
import type { FusionBoardState } from './useFusionBoardState';

const TOOLS: { id: FusionTool; label: string; icon: typeof Brush }[] = [
    { id: 'move', label: '移动', icon: MousePointer2 },
    { id: 'brush', label: '画笔', icon: Brush },
    { id: 'arrow', label: '箭头', icon: ArrowUpRight },
    { id: 'text', label: '文字', icon: Type },
    { id: 'eraser', label: '橡皮擦', icon: Eraser },
];

type ToolbarProps = {
    state: FusionBoardState; tool: FusionTool; setTool: (tool: FusionTool) => void;
    color: string; setColor: (color: string) => void; busy: boolean; isDark: boolean;
    onImport: () => void; onFullscreen?: () => void;
};

/** 注释工具条：与画布原生浮层条同一套胶囊底和 40px 圆钮 */
export function FusionAnnotationToolbar({ state, tool, setTool, color, setColor, busy, isDark, onImport, onFullscreen }: ToolbarProps) {
    const btn = (on = false, extra = '') => canvasFloatToolbarBtnClass(isDark, on, extra);
    const divider = <span data-toolbar-divider="" className={canvasFloatToolbarDividerClass(isDark)} />;
    return <div data-canvas-float-toolbar="" className={`${canvasFloatToolbarClass(isDark)} fusion-toolbar`} role="toolbar" aria-label="图层编辑工具">
        <button type="button" className={btn(false, '!w-auto px-3 gap-1.5 text-[13px]')} data-tip="添加图片" disabled={busy} onClick={onImport}>
            <ImagePlus size={16} /><span>添加图片</span></button>
        {divider}
        {TOOLS.map(item => <button key={item.id} type="button" className={btn(tool === item.id)} data-toolbar-active={tool === item.id ? 'true' : 'false'}
            data-tip={item.label} aria-label={item.label} aria-pressed={tool === item.id} disabled={busy} onClick={() => setTool(item.id)}>
            <item.icon size={16} /></button>)}
        {tool !== 'move' && tool !== 'eraser' && <span className="fusion-colors">
            {FUSION_ANNOTATION_COLORS.map(value => <button key={value} type="button" aria-label={`颜色 ${value}`} aria-pressed={color === value}
                className={`fusion-color ${color === value ? 'active' : ''}`} style={{ background: value }} onClick={() => setColor(value)} />)}
        </span>}
        {divider}
        <button type="button" className={btn()} data-tip="撤销" aria-label={state.canUndo ? '撤销' : 'Nothing to undo'} disabled={!state.canUndo || busy} onClick={state.undo}><Undo2 size={16} /></button>
        <button type="button" className={btn()} data-tip="重做" aria-label={state.canRedo ? '重做' : 'Nothing to redo'} disabled={!state.canRedo || busy} onClick={state.redo}><Redo2 size={16} /></button>
        {onFullscreen && <>{divider}
            <button type="button" className={btn(false, '!w-auto px-3 gap-1.5 text-[13px]')} data-tip="全屏编辑" onClick={onFullscreen}>
                <Maximize2 size={15} /><span>全屏编辑</span></button></>}
    </div>;
}

type ComposerProps = {
    board: FusionBoard; busy: boolean; isDark: boolean;
    setPreference: FusionBoardState['setPreference'];
    onRun: () => void;
};

/** 提示词条：出口下拉 · 单行描述 · 执行按钮。模型在下游绘画节点里选 */
export function FusionComposer({ board, busy, isDark, setPreference, onRun }: ComposerProps) {
    const [modeOpen, setModeOpen] = useState(false);
    const mode = FUSION_MODES.find(item => item.id === board.mode) || FUSION_MODES[0];
    const gate = canRunFusion(board);
    const pick = (id: FusionMode) => { setPreference({ mode: id }); setModeOpen(false); };
    const modeRef = useRef<HTMLDivElement>(null);
    // 点菜单外任意处关闭（捕获阶段，画布拦下事件也能收到）
    useEffect(() => {
        if (!modeOpen) return;
        const close = (event: PointerEvent) => { if (!modeRef.current?.contains(event.target as Node)) setModeOpen(false); };
        window.addEventListener('pointerdown', close, true);
        return () => window.removeEventListener('pointerdown', close, true);
    }, [modeOpen]);

    return <div className={`fusion-prompt-surface ${isDark ? '' : 'light'}`}>
        <div ref={modeRef} className="fusion-mode" onPointerDown={event => event.stopPropagation()} onMouseDown={event => event.stopPropagation()}>
            <button type="button" className="fusion-mode-trigger" aria-haspopup="menu" aria-expanded={modeOpen} disabled={busy}
                onClick={() => setModeOpen(!modeOpen)}>{mode.label}<ChevronDown size={12} /></button>
            {modeOpen && <div className="fusion-mode-menu" role="menu">
                {FUSION_MODES.map(item => <button key={item.id} type="button" role="menuitemradio" aria-checked={item.id === board.mode} onClick={() => pick(item.id)}>
                    <span><strong>{item.label}</strong><small>{item.description}</small></span>{item.id === board.mode && <Check size={14} />}
                </button>)}
            </div>}
        </div>
        {board.mode === 'fusion'
            ? <input className="fusion-prompt" value={board.prompt || ''} placeholder={FUSION_TEXT.prompt} disabled={busy} title={board.prompt || undefined}
                maxLength={FUSION_PROMPT_MAX} onChange={event => setPreference({ prompt: event.target.value })}
                onKeyDown={event => { event.stopPropagation(); if (event.key === 'Enter' && !event.nativeEvent.isComposing) { event.preventDefault(); onRun(); } }} />
            : <span className="fusion-prompt-hint">把画板内容（含标注）压平为一张新图片，不调用模型</span>}
        <div className="fusion-actions">
            <button type="button" className="fusion-run" disabled={busy || !gate.ok} title={gate.ok ? undefined : gate.reason} onClick={onRun}>
                {busy ? <><Loader2 size={13} className="animate-spin" />处理中</> : mode.action}
            </button>
        </div>
    </div>;
}
