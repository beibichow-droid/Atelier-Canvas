import { lazy, Suspense, type ComponentProps } from 'react';
const Panel = lazy(() => import('./JimengInterpolationPanel'));
export function JimengInterpolationLazy(props: ComponentProps<typeof Panel>) {
    return <Suspense fallback={null}><Panel {...props} /></Suspense>;
}
