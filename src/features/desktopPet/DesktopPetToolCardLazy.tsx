import React, { Component, Suspense, type ErrorInfo, type ReactNode } from 'react';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


const LazyCard = React.lazy(() =>
    import('./DesktopPetToolCard').then((m) => ({ default: m.DesktopPetToolCard })),
);

class PetCardBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
    state: { error: Error | null } = { error: null };

    static getDerivedStateFromError(error: Error) {
        return { error };
    }

    componentDidCatch(error: Error, info: ErrorInfo) {
        console.warn('[DesktopPetToolCard]', error, info.componentStack);
    }

    render() {
        if (this.state.error) {
            return (
                <p className="text-[11px] text-amber-500">
                    {tUi("桌宠设置暂不可用，请刷新页面后再试。")}</p>
            );
        }
        return this.props.children;
    }
}

export function DesktopPetToolCardLazy({ isDark }: { isDark: boolean }) {
    useUiLanguage();
    return (
        <PetCardBoundary>
            <Suspense fallback={null}>
                <LazyCard isDark={isDark} />
            </Suspense>
        </PetCardBoundary>
    );
}
