import { lazy, Suspense, type ComponentProps } from 'react';
const Panel = lazy(() => import('./JimengCutoutPanel'));
export function JimengCutoutLazy(props: ComponentProps<typeof Panel>) {
    return <Suspense fallback={null}><Panel {...props} /></Suspense>;
}
