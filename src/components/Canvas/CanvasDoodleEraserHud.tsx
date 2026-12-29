import { memo, useSyncExternalStore } from 'react';
import type { DoodleTransientStore } from '../../app/doodleTool/doodleTransientStore';

export const CanvasDoodleEraserHud = memo(function CanvasDoodleEraserHud({ store, enabled, zoom, eraserWidth, isDark }: {
    store: DoodleTransientStore; enabled: boolean; zoom: number; eraserWidth: number; isDark: boolean;
}) {
    const position = useSyncExternalStore(store.subscribeHud, store.getHud, store.getHud);
    if (!enabled || !position) return null;
    const diameter = Math.max(6, eraserWidth * (zoom > 0 ? zoom : 1));
    return <div data-doodle-eraser-hud className={`pointer-events-none fixed z-[250] rounded-full border-2 box-border ${
        isDark ? 'border-emerald-400/95 bg-emerald-400/[0.11]' : 'border-emerald-600/90 bg-emerald-500/10'
    }`} style={{ left: position.x - diameter / 2, top: position.y - diameter / 2, width: diameter, height: diameter }} aria-hidden />;
});
