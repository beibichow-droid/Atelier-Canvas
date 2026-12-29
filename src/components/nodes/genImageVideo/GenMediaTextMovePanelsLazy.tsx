import React, { lazy, Suspense, type ComponentProps } from 'react';

const LazyTextEditPanel = lazy(() =>
    import('../TextEditPanel').then((m) => ({ default: m.TextEditPanel })),
);

const LazyMoveObjectPanel = lazy(() =>
    import('../MoveObjectPanel').then((m) => ({ default: m.MoveObjectPanel })),
);

/** 文字编辑侧栏：独立 chunk，仅打开时挂载 */
export function TextEditPanelLazy(props: ComponentProps<typeof LazyTextEditPanel>) {
    return (
        <Suspense fallback={null}>
            <LazyTextEditPanel {...props} />
        </Suspense>
    );
}

/** 移动对象侧栏：独立 chunk，仅打开时挂载 */
export function MoveObjectPanelLazy(props: ComponentProps<typeof LazyMoveObjectPanel>) {
    return (
        <Suspense fallback={null}>
            <LazyMoveObjectPanel {...props} />
        </Suspense>
    );
}
