import React, { lazy, Suspense } from 'react';
import type { InputImageTopToolbarApi } from './inputImageTopToolbarApi';

const LazyInputImageTopToolbar = lazy(() =>
    import('./InputImageTopToolbar').then((m) => ({ default: m.InputImageTopToolbar })),
);

export type InputImageTopToolbarLazyProps = {
    api: InputImageTopToolbarApi;
};

/** 图片输入节点顶部胶囊工具栏：独立 chunk，有媒体内容时挂载 */
export function InputImageTopToolbarLazy({ api }: InputImageTopToolbarLazyProps) {
    return (
        <Suspense fallback={null}>
            <LazyInputImageTopToolbar api={api} />
        </Suspense>
    );
}
