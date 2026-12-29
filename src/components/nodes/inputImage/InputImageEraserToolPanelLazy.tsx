import React, { lazy, Suspense } from 'react';
import type { InputImageEraserToolbarApi } from './inputImageEraserToolbarApi';

const LazyInputImageEraserToolPanel = lazy(() =>
    import('./InputImageEraserToolPanel').then((m) => ({ default: m.InputImageEraserToolPanel })),
);

export type InputImageEraserToolPanelLazyProps = {
    api: InputImageEraserToolbarApi;
};

/** 橡皮擦侧栏：独立 chunk，仅在橡皮工具打开时挂载 */
export function InputImageEraserToolPanelLazy({ api }: InputImageEraserToolPanelLazyProps) {
    return (
        <Suspense fallback={null}>
            <LazyInputImageEraserToolPanel api={api} />
        </Suspense>
    );
}
