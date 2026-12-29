import { lazy, Suspense, type ComponentProps } from 'react';
const Panel = lazy(() => import('./JimengRecreatePanel'));
export function JimengRecreateLazy(props: ComponentProps<typeof Panel>) {
    return <Suspense fallback={null}><Panel {...props} /></Suspense>;
}
