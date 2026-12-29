import type { ReactNode } from 'react';
import type { DoodleTransientStore } from '../doodleTool/doodleTransientStore';
import { CanvasDoodleEraserHud } from '../../components/Canvas/CanvasDoodleEraserHud';
import { DoodleBottomToolbar, type DoodleSubTool } from '../../components/Canvas/DoodleFloatingToolbars';
import { CanvasToolbarDock, doodleToolbarBottomOffset } from './CanvasToolbarDock';
import { SmartEditLazy } from '../../features/smartEdit';

export type CanvasViewportDoodleChrome = {
    visible: boolean;
    isDark: boolean;
    subTool: DoodleSubTool;
    onSubToolChange: (tool: DoodleSubTool) => void;
    brushColor: string;
    onBrushColorChange: (hex: string) => void;
    brushWidth: number;
    onBrushWidthChange: (width: number) => void;
    eraserWidth: number;
    onEraserWidthChange: (width: number) => void;
    store: DoodleTransientStore;
    zoom: number;
};

/** Viewport chrome: annotation setters keep their names; the dock uses on* aliases. */
export function toCanvasViewportDoodleChrome(params: {
    visible: boolean;
    isDark: boolean;
    subTool: DoodleSubTool;
    setSubTool: (tool: DoodleSubTool) => void;
    brushColor: string;
    setBrushColor: (hex: string) => void;
    brushWidth: number;
    setBrushWidth: (width: number) => void;
    eraserWidth: number;
    setEraserWidth: (width: number) => void;
    store: DoodleTransientStore;
    zoom: number;
}): CanvasViewportDoodleChrome {
    return {
        visible: params.visible,
        isDark: params.isDark,
        subTool: params.subTool,
        onSubToolChange: params.setSubTool,
        brushColor: params.brushColor,
        onBrushColorChange: params.setBrushColor,
        brushWidth: params.brushWidth,
        onBrushWidthChange: params.setBrushWidth,
        eraserWidth: params.eraserWidth,
        onEraserWidthChange: params.setEraserWidth,
        store: params.store,
        zoom: params.zoom,
    };
}

/** Viewport-fixed tool chrome: docked left/bottom bar, doodle capsule, eraser HUD. Not in canvas-world. */
export function CanvasViewportToolChrome({
    dock,
    leftInsetPx,
    collapsed,
    toolbar,
    doodle,
}: {
    dock: 'side' | 'bottom';
    leftInsetPx: number;
    collapsed: boolean;
    toolbar: ReactNode;
    doodle: CanvasViewportDoodleChrome;
}) {
    return (
        <>
            <CanvasToolbarDock dock={dock} leftInsetPx={leftInsetPx}>
                {toolbar}
            </CanvasToolbarDock>
            <DoodleBottomToolbar
                visible={doodle.visible}
                isDark={doodle.isDark}
                compact={false}
                bottomOffset={doodleToolbarBottomOffset(dock, collapsed)}
                subTool={doodle.subTool}
                onSubToolChange={doodle.onSubToolChange}
                brushColor={doodle.brushColor}
                onBrushColorChange={doodle.onBrushColorChange}
                brushWidth={doodle.brushWidth}
                onBrushWidthChange={doodle.onBrushWidthChange}
                eraserWidth={doodle.eraserWidth}
                onEraserWidthChange={doodle.onEraserWidthChange}
            />
            <CanvasDoodleEraserHud
                store={doodle.store}
                enabled={doodle.visible && doodle.subTool === 'eraser'}
                zoom={doodle.zoom}
                eraserWidth={doodle.eraserWidth}
                isDark={doodle.isDark}
            />
            <SmartEditLazy />
        </>
    );
}
