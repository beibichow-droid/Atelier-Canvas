import { lazy, Suspense } from 'react';

const LazySmartEditHost = lazy(() =>
    import('./SmartEditHost').then((module) => ({ default: module.SmartEditHost })),
);

export function SmartEditLazy() {
    return (
        <Suspense fallback={null}>
            <LazySmartEditHost />
        </Suspense>
    );
}
