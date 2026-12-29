import { lazy, Suspense, type ComponentProps } from 'react';
const Panel = lazy(() => import('./JimengPromotionPanel'));
export function JimengPromotionLazy(props: ComponentProps<typeof Panel>) {
    return <Suspense fallback={null}><Panel {...props} /></Suspense>;
}
