import { useMemo } from 'react';
import { useCanvasChrome } from '../canvasDisplay/canvasChromeStore';
import { WorkspaceBrowserHostComponent } from '../workspaceBrowser/WorkspaceBrowserHost';
import { workspaceBrowserBridge } from '../workspaceBrowser/workspaceBrowserBridge';
import { createStudioHomeBrowserBridge } from './studioHomeBrowserBridge';
import { readStudioHomeBrowserAddress } from './studioHomeBrowserState';

/** Reuse the canvas browser controls; tabs and bookmarks remain owned by this conversation. */
export function StudioHomeBrowser({ initialUrl, scope, requestId = 0, occluded = false }: { initialUrl: string; scope: string; requestId?: number; occluded?: boolean }) {
    const { isDark } = useCanvasChrome();
    const legacyUrl = useMemo(() => {
        try { if (JSON.parse(localStorage.getItem(`workspace-browser-session:home-browser:${scope}`) || '{}').tabs?.some((tab: { url?: string }) => tab.url)) return ''; } catch { /* Use the former single-tab address once. */ }
        return readStudioHomeBrowserAddress(scope);
    }, [scope]);
    const bridge = useMemo(() => {
        const shared = workspaceBrowserBridge.scoped(`home-browser:${scope}`);
        const home = createStudioHomeBrowserBridge(scope);
        return home ? { ...shared, ...home } : { ...shared, native: false };
    }, [scope]);
    return <WorkspaceBrowserHostComponent key={scope} isDark={isDark} scope={`home-browser:${scope}`} initialUrl={initialUrl || legacyUrl} requestId={requestId} embedded hidden={occluded} bridge={bridge} />;
}
