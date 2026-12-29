import React, { lazy, Suspense, type ComponentProps } from 'react';
import type { GridSplitModal } from '../../modals/GridSplitModal';
import type { FreeSplitModal } from '../../modals/FreeSplitModal';

const LazyGridSplitModal = lazy(() =>
    import('../../modals/GridSplitModal').then((m) => ({ default: m.GridSplitModal })),
);
const LazyFreeSplitModal = lazy(() =>
    import('../../modals/FreeSplitModal').then((m) => ({ default: m.FreeSplitModal })),
);

/** 宫格切分弹窗：独立 chunk，仅打开时挂载 */
export function GridSplitModalLazy(props: ComponentProps<typeof GridSplitModal>) {
    return (
        <Suspense fallback={null}>
            <LazyGridSplitModal {...props} />
        </Suspense>
    );
}

/** 自由裁切弹窗：独立 chunk，仅打开时挂载 */
export function FreeSplitModalLazy(props: ComponentProps<typeof FreeSplitModal>) {
    return (
        <Suspense fallback={null}>
            <LazyFreeSplitModal {...props} />
        </Suspense>
    );
}
