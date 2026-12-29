import React, { lazy, Suspense, type ComponentProps } from 'react';
import type { ExpandModal } from '../../modals/ExpandModal';

const LazyExpandModal = lazy(() =>
    import('../../modals/ExpandModal').then((m) => ({ default: m.ExpandModal })),
);

/** 智能扩图弹窗：独立重 chunk，仅打开时挂载 */
export function ExpandModalLazy(props: ComponentProps<typeof ExpandModal>) {
    return (
        <Suspense fallback={null}>
            <LazyExpandModal {...props} />
        </Suspense>
    );
}
