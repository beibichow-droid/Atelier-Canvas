import React, { lazy, Suspense } from 'react';
import type { GenMediaTopToolbarProps } from './GenMediaTopToolbar';

const LazyGenMediaTopToolbar = lazy(() =>
    import('./GenMediaTopToolbar').then((m) => ({ default: m.GenMediaTopToolbar })),
);

/** 绘画/视频节点顶部胶囊工具栏：独立 chunk，有媒体内容时挂载 */
export function GenMediaTopToolbarLazy(props: GenMediaTopToolbarProps) {
    return (
        <Suspense fallback={null}>
            <LazyGenMediaTopToolbar {...props} />
        </Suspense>
    );
}
