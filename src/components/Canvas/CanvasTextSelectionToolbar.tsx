/**
 * 文本工具选中后顶部格式条：世界坐标锚点 + scale(1/zoom) 同帧直写（与上传节点顶部工具栏一致），相对选区顶边居中。
 */
import React, { useRef } from 'react';
import { NodeParamDropdown, type NodeDropdownActive } from '../UI/NodeParamDropdown';
import { useApplyCanvasLockedUiScale } from '../../hooks/useApplyCanvasLockedUiScale';
import { setActiveDropdown, useActiveDropdown } from '../../utils/nodeDropdownStore';
import {
    getFrameAboveToolbarWrapStyle,
    leftToolbarSurfaceClass,
} from '../../utils/selectionFrameStyles';
import type { CanvasTextBox, CanvasTextFontFamily } from '../../app/canvasDoodle';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


const FONT_SIZE_OPTIONS = [14, 16, 18, 20, 24, 28, 32, 40, 48, 56, 64, 72];

export interface CanvasTextSelectionToolbarProps {
    text: CanvasTextBox;
    isDark: boolean;
    activeDropdown?: NodeDropdownActive;
    setActiveDropdown?: React.Dispatch<React.SetStateAction<NodeDropdownActive>>;
    onPatch: (patch: Partial<CanvasTextBox>) => void;
}

export const CanvasTextSelectionToolbar: React.FC<CanvasTextSelectionToolbarProps> = ({
    text,
    isDark,
    activeDropdown: activeDropdownProp,
    setActiveDropdown: setActiveDropdownProp,
    onPatch,
}) => {
    useUiLanguage();
    const storeDropdown = useActiveDropdown();
    const activeDropdown = activeDropdownProp !== undefined ? activeDropdownProp : storeDropdown;
    const setToolbarDropdown = setActiveDropdownProp ?? setActiveDropdown;
    const zoomCompRef = useRef<HTMLDivElement | null>(null);
    useApplyCanvasLockedUiScale(zoomCompRef, '50% 100%', true);

    const fontSizeValue = FONT_SIZE_OPTIONS.reduce(
        (prev, curr) => (Math.abs(curr - text.fontSize) < Math.abs(prev - text.fontSize) ? curr : prev),
        FONT_SIZE_OPTIONS[0],
    );
    const fontFamilyValue = text.fontFamily ?? 'sans';
    const scopeId = `canvas-text-${text.id}`;
    const wrapStyle = getFrameAboveToolbarWrapStyle({
        x: text.x,
        y: text.y,
        width: text.width,
        height: text.height,
    });

    const toggleClass = (on: boolean) =>
        `w-8 h-8 rounded-md ${on ? (isDark ? 'bg-zinc-700' : 'bg-zinc-300') : ''}`;

    return (
        <div
            className="absolute z-[70] pointer-events-auto"
            style={wrapStyle}
            onMouseDown={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
        >
            {/* 缩放补偿层：勿在 React style 写 transform，由 useApplyCanvasLockedUiScale 直写 */}
            <div ref={zoomCompRef} style={{ transition: 'none', willChange: 'transform' }}>
                <div
                    className={`canvas-text-toolbar-fast-tooltip flex items-center gap-2 px-3 py-2 rounded-2xl border ${leftToolbarSurfaceClass(isDark)} ${
                        isDark ? 'text-zinc-100' : 'text-zinc-800'
                    }`}
                >
                    <NodeParamDropdown
                        scopeId={scopeId}
                        dropdownType="fontSize"
                        value={String(fontSizeValue)}
                        options={FONT_SIZE_OPTIONS.map((size) => ({
                            value: String(size),
                            label: String(size),
                        }))}
                        isDark={isDark}
                        activeDropdown={activeDropdown}
                        setActiveDropdown={setToolbarDropdown}
                        onSelect={(v) => onPatch({ fontSize: Number(v) })}
                        menuPlacement="below"
                        minMenuWidth={72}
                        maxMenuHeight={280}
                        className="w-[4.5rem]"
                    />
                    <NodeParamDropdown
                        scopeId={scopeId}
                        dropdownType="fontFamily"
                        value={fontFamilyValue}
                        options={[
                            { value: 'sans', label: '无衬线' },
                            { value: 'serif', label: '衬线' },
                            { value: 'mono', label: '等宽' },
                            { value: 'script', label: '手写' },
                        ]}
                        isDark={isDark}
                        activeDropdown={activeDropdown}
                        setActiveDropdown={setToolbarDropdown}
                        onSelect={(v) => onPatch({ fontFamily: v as CanvasTextFontFamily })}
                        menuPlacement="below"
                        minMenuWidth={88}
                        className="w-[5.5rem]"
                    />
                    <input
                        type="color"
                        value={text.color}
                        onChange={(e) => onPatch({ color: e.target.value })}
                        className="w-8 h-8 p-0 border-0 bg-transparent cursor-pointer"
                        data-tip={tUi("颜色")}
                    />
                    <button
                        type="button"
                        className={`${toggleClass(text.bold)} text-base font-bold`}
                        onClick={() => onPatch({ bold: !text.bold })}
                        data-tip={tUi("粗体")}
                    >
                        B
                    </button>
                    <button
                        type="button"
                        className={`${toggleClass(text.italic)} text-base italic`}
                        onClick={() => onPatch({ italic: !text.italic })}
                        data-tip={tUi("斜体")}
                    >
                        I
                    </button>
                    <button
                        type="button"
                        className={`${toggleClass(text.underline)} text-base underline`}
                        onClick={() => onPatch({ underline: !text.underline })}
                        data-tip={tUi("下划线")}
                    >
                        U
                    </button>
                    <button
                        type="button"
                        className={`${toggleClass(text.strike)} text-base line-through`}
                        onClick={() => onPatch({ strike: !text.strike })}
                        data-tip={tUi("删除线")}
                    >
                        S
                    </button>
                    <button
                        type="button"
                        className={`${toggleClass(text.align === 'left')} text-sm`}
                        onClick={() => onPatch({ align: 'left' })}
                        data-tip={tUi("左对齐")}
                    >
                        {tUi("左")}</button>
                    <button
                        type="button"
                        className={`${toggleClass(text.align === 'center')} text-sm`}
                        onClick={() => onPatch({ align: 'center' })}
                        data-tip={tUi("居中")}
                    >
                        {tUi("中")}</button>
                    <button
                        type="button"
                        className={`${toggleClass(text.align === 'right')} text-sm`}
                        onClick={() => onPatch({ align: 'right' })}
                        data-tip={tUi("右对齐")}
                    >
                        {tUi("右")}</button>
                </div>
            </div>
        </div>
    );
};
