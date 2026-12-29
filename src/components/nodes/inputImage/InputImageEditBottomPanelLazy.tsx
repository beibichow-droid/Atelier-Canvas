import React, { lazy, Suspense } from 'react';
import type { InputImageEditToolbarApi } from './inputImageEditToolbarApi';

const LazyInputImageEditBottomPanel = lazy(() =>
    import('./InputImageEditBottomPanel').then((m) => ({ default: m.InputImageEditBottomPanel })),
);

export type InputImageEditBottomPanelLazyProps = {
    api: InputImageEditToolbarApi;
    embedded?: boolean;
};

/** 画布内改图底栏：独立 chunk，仅在改图工具打开时挂载 */
export function InputImageEditBottomPanelLazy({ api, embedded }: InputImageEditBottomPanelLazyProps) {
    return (
        <Suspense fallback={null}>
            <LazyInputImageEditBottomPanel api={api} embedded={embedded} />
        </Suspense>
    );
}
