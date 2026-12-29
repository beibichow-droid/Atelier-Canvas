import {
    memo,
    useState,
    useSyncExternalStore,
    type Dispatch,
    type SetStateAction,
} from 'react';
import {
    getCanvasTextFontFamily,
    type CanvasTextBox,
} from '../../app/canvasDoodle';
import { CanvasTextSelectionToolbar } from './CanvasTextSelectionToolbar';

import type { TextToolRuntime } from '../../app/textTool/textToolRuntime';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


export interface CanvasTextLayerProps {
    allTextBoxes: CanvasTextBox[];
    visibleTextBoxes: CanvasTextBox[];
    selectedTextId: string | null;
    editingTextId: string | null;
    isDark: boolean;
    textTool: TextToolRuntime;
    setTextBoxes: Dispatch<SetStateAction<CanvasTextBox[]>>;
    setSelectedTextId: Dispatch<SetStateAction<string | null>>;
    setEditingTextId: Dispatch<SetStateAction<string | null>>;
}

export function getCanvasTextDecoration(text: CanvasTextBox): string {
    return `${text.underline ? 'underline' : ''} ${text.strike ? 'line-through' : ''}`.trim() || 'none';
}

export function shouldShowCanvasTextBorder(options: {
    isEditing: boolean;
    isSelected: boolean;
    isHovered: boolean;
    isDragging: boolean;
}): boolean {
    return options.isEditing || options.isSelected || options.isHovered || options.isDragging;
}

function CanvasTextLayerComponent({
    allTextBoxes,
    visibleTextBoxes,
    selectedTextId,
    editingTextId,
    isDark,
    textTool,
    setTextBoxes,
    setSelectedTextId,
    setEditingTextId,
}: CanvasTextLayerProps) {
    useUiLanguage();
    // Hover is visual-only and must not make the App root execute again.
    const [hoveredTextId, setHoveredTextId] = useState<string | null>(null);
    const draggingTextId = useSyncExternalStore(textTool.store.subscribe, textTool.store.getDraggingId, textTool.store.getDraggingId);
    const selectedText = allTextBoxes.find((item) => item.id === selectedTextId);

    return (
        <>
            {selectedText && !editingTextId && (
                <CanvasTextSelectionToolbar
                    text={selectedText}
                    isDark={isDark}
                    onPatch={(patch) => {
                        setTextBoxes((previous) =>
                            previous.map((item) =>
                                item.id === selectedTextId ? { ...item, ...patch } : item,
                            ),
                        );
                    }}
                />
            )}

            {visibleTextBoxes.map((item) => {
                const isEditing = editingTextId === item.id;
                const isSelected = selectedTextId === item.id;
                const showBorder = shouldShowCanvasTextBorder({
                    isEditing,
                    isSelected,
                    isHovered: hoveredTextId === item.id,
                    isDragging: draggingTextId === item.id,
                });
                const textDecoration = getCanvasTextDecoration(item);
                const sharedTextStyle = {
                    fontSize: `${item.fontSize}px`,
                    fontFamily: getCanvasTextFontFamily(item.fontFamily),
                    color: item.color,
                    fontWeight: item.bold ? 700 : 400,
                    fontStyle: item.italic ? 'italic' : 'normal',
                    textDecoration,
                    textAlign: item.align,
                } as const;

                return (
                    <div
                        key={item.id}
                        data-canvas-text-box-id={item.id}
                        className={`absolute z-[9] rounded-sm ${showBorder ? 'border' : 'border border-transparent'} ${
                            isDark
                                ? showBorder ? 'border-white/70 bg-white/10' : 'bg-transparent'
                                : showBorder ? 'border-black/60 bg-black/5' : 'bg-transparent'
                        }`}
                        style={{
                            left: item.x,
                            top: item.y,
                            width: item.width,
                            height: item.height,
                        }}
                        onMouseEnter={() => setHoveredTextId(item.id)}
                        onMouseLeave={() => setHoveredTextId((previous) => previous === item.id ? null : previous)}
                        onMouseDown={(event) => {
                            if (event.button !== 0) return;
                            event.stopPropagation();
                            if (editingTextId === item.id) return;
                            event.preventDefault();
                            textTool.beginDrag(item, event.currentTarget, { x: event.clientX, y: event.clientY });
                        }}
                        onClick={(event) => {
                            event.stopPropagation();
                            setSelectedTextId(item.id);
                        }}
                        onDoubleClick={(event) => {
                            event.stopPropagation();
                            setSelectedTextId(item.id);
                            setEditingTextId(item.id);
                        }}
                    >
                        {isEditing ? (
                            <textarea
                                data-canvas-text-id={item.id}
                                value={item.text}
                                onChange={(event) => {
                                    const value = event.target.value;
                                    setTextBoxes((previous) =>
                                        previous.map((box) =>
                                            box.id === item.id ? { ...box, text: value } : box,
                                        ),
                                    );
                                }}
                                onBlur={() => setEditingTextId(previous => previous === item.id ? null : previous)}
                                className={`canvas-text-input-cursor canvas-text-editor-minimal w-full h-full resize-none bg-transparent border-0 shadow-none px-2 py-1.5 text-[14px] leading-[1.15] outline-none ${isDark ? 'text-zinc-100 placeholder-zinc-400' : 'text-zinc-900 placeholder-zinc-500'}`}
                                placeholder={tUi("输入文本...")}
                                style={sharedTextStyle}
                            />
                        ) : (
                            <div
                                className={`w-full h-full px-2 py-1.5 leading-[1.15] whitespace-pre-wrap break-words overflow-hidden select-text ${isDark ? 'text-zinc-100' : 'text-zinc-900'}`}
                                style={sharedTextStyle}
                            >
                                {item.text || ''}
                            </div>
                        )}
                    </div>
                );
            })}
        </>
    );
}

export const CanvasTextLayer = memo(CanvasTextLayerComponent);
