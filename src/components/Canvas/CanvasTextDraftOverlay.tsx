import { memo, useSyncExternalStore } from 'react';
import type { ViewState } from '../../types';
import type { TextToolStore } from '../../app/textTool/textToolStore';
import { textDraftRect } from '../../app/textTool/textToolGeometry';

/** Only this leaf subscribes to drawing geometry, never App or the node layer. */
export const CanvasTextDraftOverlay = memo(function CanvasTextDraftOverlay({ store, view, isDark }: { store: TextToolStore; view: ViewState; isDark: boolean }) {
    const draft = useSyncExternalStore(store.subscribe, store.getDraft, store.getDraft);
    if (!draft) return null;
    const rect = textDraftRect(draft);
    return <div data-canvas-text-draft className={`absolute pointer-events-none z-[60] rounded-sm border ${isDark ? 'border-white/70 bg-white/10' : 'border-black/70 bg-black/10'}`}
        style={{ left: rect.x * view.zoom + view.x, top: rect.y * view.zoom + view.y,
            width: Math.max(1, rect.width * view.zoom), height: Math.max(1, rect.height * view.zoom) }} />;
});
