import React, { lazy, Suspense, type ComponentProps } from 'react';
import type { ComfyMaskEditor } from '../../UI/ComfyMaskEditor';
import { InputImageEraserToolPanelLazy } from '../inputImage/InputImageEraserToolPanelLazy';

const LazyComfyMaskEditor = lazy(() =>
    import('../../UI/ComfyMaskEditor').then((m) => ({ default: m.ComfyMaskEditor })),
);

/** 涂抹编辑器：独立 chunk，仅在橡皮擦涂抹态挂载 */
export function ComfyMaskEditorLazy(props: ComponentProps<typeof ComfyMaskEditor>) {
    return (
        <Suspense fallback={null}>
            <LazyComfyMaskEditor {...props} />
        </Suspense>
    );
}

export { InputImageEraserToolPanelLazy };

/** 绘画节点橡皮擦侧栏 lazy 包装（与 InputImage 共用 chunk） */
export function GenMediaEraserToolPanelLazy(
    props: React.ComponentProps<typeof InputImageEraserToolPanelLazy>,
) {
    return <InputImageEraserToolPanelLazy {...props} />;
}
