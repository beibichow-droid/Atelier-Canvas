import { ArrowUpRight, Brush, Circle, Hand, Redo2, Square, Trash2, Type, Undo2 } from 'lucide-react';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';
import { DOODLE_COLORS, DOODLE_SIZES, type DoodleTool } from './workspaceDoodle';

const TOOLS: Array<{ id: DoodleTool; label: string; icon: typeof Brush }> = [
    { id: 'text', label: '文字', icon: Type },
    { id: 'rect', label: '框选', icon: Square },
    { id: 'circle', label: '圈选', icon: Circle },
    { id: 'brush', label: '画笔', icon: Brush },
    { id: 'arrow', label: '箭头', icon: ArrowUpRight },
];

export type DoodleStyle = { color: string; size: number; opacity: number };

/** 涂鸦工具条（Flova 涂鸦编辑底部那一排）：工具 / 颜色 / 粗细 / 透明度 / 撤销重做 / 清空。 */
export function WorkspaceDoodleToolbar({ tool, onTool, style, onStyle, canUndo, canRedo, canClear, onUndo, onRedo, onClear }: {
    tool: DoodleTool; onTool: (tool: DoodleTool) => void;
    style: DoodleStyle; onStyle: (patch: Partial<DoodleStyle>) => void;
    canUndo: boolean; canRedo: boolean; canClear: boolean;
    onUndo: () => void; onRedo: () => void; onClear: () => void;
}) {
    useUiLanguage();
    return (
        <div className="pw-doodle-bar" role="toolbar" aria-label={tUi('涂鸦工具')}>
            {TOOLS.map(item => (
                <button key={item.id} type="button" className={`pw-doodle-bar__btn${tool === item.id ? ' is-active' : ''}`} aria-pressed={tool === item.id}
                    aria-label={tUi(item.label)} onClick={() => onTool(item.id)}><item.icon size={15} /></button>
            ))}
            <span className="pw-doodle-bar__sep" aria-hidden />
            {DOODLE_COLORS.map(color => (
                <button key={color} type="button" className={`pw-doodle-bar__color${style.color === color ? ' is-active' : ''}`} aria-pressed={style.color === color}
                    aria-label={tUi('颜色 {0}', color)} style={{ background: color }} onClick={() => onStyle({ color })} />
            ))}
            <span className="pw-doodle-bar__sep" aria-hidden />
            {DOODLE_SIZES.map(size => (
                <button key={size} type="button" className={`pw-doodle-bar__size${style.size === size ? ' is-active' : ''}`} aria-pressed={style.size === size}
                    aria-label={tUi('粗细 {0}', size)} onClick={() => onStyle({ size })}>
                    <span style={{ width: 3 + size * 2, height: 3 + size * 2, background: style.size === size ? style.color : undefined }} />
                </button>
            ))}
            <span className="pw-doodle-bar__sep" aria-hidden />
            <label className="pw-doodle-bar__opacity">
                <input type="range" min={20} max={100} step={5} value={Math.round(style.opacity * 100)} aria-label={tUi('不透明度')}
                    onChange={event => onStyle({ opacity: Number(event.target.value) / 100 })} />
                <span>{Math.round(style.opacity * 100)}%</span>
            </label>
            <span className="pw-doodle-bar__sep" aria-hidden />
            <button type="button" className="pw-doodle-bar__btn" aria-label={tUi('撤销 (Ctrl+Z)')} disabled={!canUndo} onClick={onUndo}><Undo2 size={15} /></button>
            <button type="button" className="pw-doodle-bar__btn" aria-label={tUi('重做 (Ctrl+Shift+Z)')} disabled={!canRedo} onClick={onRedo}><Redo2 size={15} /></button>
            <span className="pw-doodle-bar__sep" aria-hidden />
            <button type="button" className="pw-doodle-bar__btn" aria-label={tUi('清空标注')} disabled={!canClear} onClick={onClear}><Trash2 size={15} /></button>
        </div>
    );
}

export function DoodlePanTool({ active, onToggle }: { active: boolean; onToggle: () => void }) {
    useUiLanguage();
    return (
        <button type="button" className={`pw-doodle-side__btn${active ? ' is-active' : ''}`} aria-pressed={active} aria-label={tUi('拖动画面（按住空格）')} onClick={onToggle}>
            <Hand size={15} />
        </button>
    );
}
