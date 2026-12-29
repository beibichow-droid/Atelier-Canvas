import {
    ArrowUpRight,
    Circle,
    MapPin,
    Pencil,
    Redo2,
    Type,
    Undo2,
} from 'lucide-react';
import { SMART_EDIT_COLORS, type SmartEditTool } from './types';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


const TOOLS: Array<{ id: SmartEditTool; label: string; icon: typeof Pencil }> = [
    { id: 'mark', label: '标记', icon: MapPin },
    { id: 'brush', label: '画笔', icon: Pencil },
    { id: 'arrow', label: '箭头', icon: ArrowUpRight },
    { id: 'text', label: '文字', icon: Type },
    { id: 'circle', label: '圆形', icon: Circle },
];

export function SmartEditPrimaryToolbar(props: {
    tool: SmartEditTool;
    color: string;
    canUndo: boolean;
    canRedo: boolean;
    isDark?: boolean;
    embedded?: boolean;
    onToolChange: (tool: SmartEditTool) => void;
    onColorChange: (color: string) => void;
    onUndo: () => void;
    onRedo: () => void;
}) {
    useUiLanguage();
    const isDark = props.isDark !== false;
    const showPalette = props.tool !== 'mark';
    return (
        <div
            data-smart-edit-toolbar
            className={`relative flex items-center gap-1 ${props.embedded ? 'max-w-full flex-wrap justify-center rounded-xl px-1.5 py-1' : 'rounded-full px-2 py-1.5'} ${
                isDark ? 'bg-[#202022] text-white' : 'border border-black/10 bg-white text-zinc-800'
            }`}
        >
            {TOOLS.map((item) => {
                const Icon = item.icon;
                const active = props.tool === item.id;
                return (
                    <button
                        key={item.id}
                        type="button"
                        className={`flex items-center justify-center transition-colors ${props.embedded ? 'h-8 rounded-lg' : 'h-9 rounded-full'} ${
                            item.id === 'mark' ? 'min-w-[52px] px-3 text-[13px]' : props.embedded ? 'w-8' : 'w-9'
                        } ${
                            active
                                ? isDark
                                    ? 'bg-white/14 text-white'
                                    : 'bg-[#18181b] text-white'
                                : isDark
                                  ? 'text-white/70 hover:bg-white/8 hover:text-white'
                                  : 'text-zinc-500 hover:bg-zinc-200 hover:text-zinc-900'
                        }`}
                        aria-label={item.label}
                        title={item.label}
                        data-tool={item.id}
                        onClick={() => props.onToolChange(item.id)}
                    >
                        {item.id === 'mark' ? tUi("标记") : <Icon size={16} strokeWidth={1.75} />}
                    </button>
                );
            })}
            <span className={`mx-1 h-5 w-px ${isDark ? 'bg-white/10' : 'bg-black/10'}`} aria-hidden />
            <button
                type="button"
                className={`flex items-center justify-center ${props.embedded ? 'h-8 w-8 rounded-lg' : 'h-9 w-9 rounded-full'} ${
                    isDark
                        ? 'text-white/70 hover:bg-white/8 hover:text-white disabled:text-white/25'
                        : 'text-zinc-500 hover:bg-zinc-200 hover:text-zinc-900 disabled:text-zinc-300'
                }`}
                aria-label={tUi("撤销")}
                title={tUi("撤销 Ctrl+Z")}
                disabled={!props.canUndo}
                onClick={props.onUndo}
            >
                <Undo2 size={16} strokeWidth={1.75} />
            </button>
            <button
                type="button"
                className={`flex items-center justify-center ${props.embedded ? 'h-8 w-8 rounded-lg' : 'h-9 w-9 rounded-full'} ${
                    isDark
                        ? 'text-white/70 hover:bg-white/8 hover:text-white disabled:text-white/25'
                        : 'text-zinc-500 hover:bg-zinc-200 hover:text-zinc-900 disabled:text-zinc-300'
                }`}
                aria-label={tUi("重做")}
                title={tUi("重做 Ctrl+Shift+Z")}
                disabled={!props.canRedo}
                onClick={props.onRedo}
            >
                <Redo2 size={16} strokeWidth={1.75} />
            </button>
            {showPalette ? (
                <div
                    data-smart-edit-palette
                    className={`${props.embedded ? 'relative flex w-full justify-center' : 'absolute left-1/2 top-full z-10 mt-2 flex -translate-x-1/2'} items-center gap-1.5 rounded-full px-2 py-1.5 ${
                        isDark ? 'bg-[#202022]' : 'border border-black/10 bg-white'
                    }`}
                >
                    {SMART_EDIT_COLORS.map((swatch) => (
                        <button
                            key={swatch}
                            type="button"
                            className={`h-4 w-4 rounded-full border ${
                                props.color === swatch
                                    ? isDark
                                        ? 'border-white ring-2 ring-white/30'
                                        : 'border-zinc-900 ring-2 ring-zinc-900/20'
                                    : isDark
                                      ? 'border-white/20'
                                      : 'border-black/15'
                            }`}
                            style={{ backgroundColor: swatch }}
                            aria-label={swatch}
                            onClick={() => props.onColorChange(swatch)}
                        />
                    ))}
                </div>
            ) : null}
        </div>
    );
}
